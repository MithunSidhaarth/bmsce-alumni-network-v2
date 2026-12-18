import { clockTime, dayDate } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import TearOffRsvp from "../TearOffRsvp";
import SecondZone from "@/components/v2/SecondZone";
import EventCommunity from "@/components/v2/EventCommunity";
import Icon from "@/components/v2/Icon";
import CheckInPanel from "./CheckInPanel";
import EventCover from "./EventCover";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";
import { onboardingPath } from "@/lib/onboarding";
import { safeUrl } from "@/lib/url";
import {
  checkinWindow,
  cleanCode,
  EXTRAS2_COLUMNS,
  EXTRAS_COLUMNS,
  type EventExtras2,
  parseStatus,
  PHOTO_COLUMNS,
  readPeople,
  readProgramme,
  type Attendee,
  type EventExtras,
  type EventPhoto,
} from "@/lib/eventCheckin";
import { EventPeople, Programme } from "./Invitation";
import type { EventRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, title, description, event_date, location, country, state, cover_image_url, rsvp_url, created_by, created_at";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkin?: string; src?: string; c?: string }>;
};

async function getEvent(id: string) {
  // Malformed ids would make Postgres throw on the uuid cast — treat as 404.
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle<EventRow>();
  return data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const ev = await getEvent((await params).id);
  return {
    title: ev ? `${ev.title}: BMSCE Alumni Network` : "Event: BMSCE Alumni Network",
    description: ev?.description?.slice(0, 160) ?? undefined,
  };
}

function paragraphs(text: string | null) {
  return (text ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export default async function EventPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { checkin, src, c } = await searchParams;
  const venueCode = cleanCode(c);
  const event = await getEvent(id);
  if (!event) notFound();

  const { supabase, user, me } = await getMe();
  const canCheckIn = Boolean(me && me.onboarded && !me.suspended_at && !me.banned_at);
  const canSeeWall = Boolean(me && me.onboarded && !me.banned_at);

  // Check-in columns arrive with migration 0052. Read separately so the page
  // keeps working on a database that does not have them yet.
  const { data: extrasRow, error: extrasError } = await supabase
    .from("events")
    .select(EXTRAS_COLUMNS)
    .eq("id", id)
    .maybeSingle<EventExtras>();
  const extras = extrasError ? null : extrasRow;
  // Migration 0059's columns; null before it is applied.
  const { data: extras2Row, error: extras2Error } = await supabase
    .from("events")
    .select(EXTRAS2_COLUMNS)
    .eq("id", id)
    .maybeSingle<EventExtras2>();
  const extras2 = extras2Error ? null : extras2Row;
  // The formal presentation: featured events and check-in events.
  const grand = Boolean(extras && (extras.featured || extras.checkin_enabled));
  const checkinOn = Boolean(extras?.checkin_enabled);

  let canRsvp = false;
  let going = false;
  if (user) {
    const { data: mine } = await supabase
      .from("event_rsvps")
      .select("event_id")
      .eq("event_id", id)
      .eq("profile_id", user.id)
      .maybeSingle();
    canRsvp = me?.verification_status === "verified" && !me?.suspended_at;
    going = !!mine;
  }
  const { data: countsJson } = await supabase.rpc("event_going_counts");
  const goingCount = (countsJson as Record<string, number> | null)?.[id] ?? 0;

  // Check-in state, for featured events.
  let status = grand ? checkinWindow(event.event_date, extras) : null;
  let checkinCount = 0;
  let mineAt: string | null = null;
  let attendees: Attendee[] = [];
  let photos: EventPhoto[] = [];
  let requiresCode = Boolean(extras2?.checkin_requires_code);
  let myPosted = 0;
  let myYear: number | null = null;
  if (checkinOn && user) {
    const [{ count: postedCount }, { data: mineRow }] = await Promise.all([
      supabase
        .from("gallery_photos")
        .select("id", { count: "exact", head: true })
        .eq("event_id", id)
        .eq("source", "member")
        .eq("uploaded_by", user.id),
      supabase.from("profiles").select("graduation_year").eq("id", user.id).maybeSingle<{ graduation_year: number | null }>(),
    ]);
    myPosted = postedCount ?? 0;
    myYear = mineRow?.graduation_year ?? null;
  }
  if (checkinOn) {
    const [{ data: rawStatus }, wall, pics] = await Promise.all([
      supabase.rpc("event_checkin_status", { p_event: id }),
      canSeeWall
        ? supabase.rpc("event_attendance", { p_event: id, p_limit: 500 })
        : Promise.resolve({ data: null }),
      canSeeWall
        ? supabase
            .from("gallery_photos")
            .select(PHOTO_COLUMNS)
            .eq("event_id", id)
            .eq("source", "member")
            .eq("hidden", false)
            .order("uploaded_at", { ascending: false })
            .limit(60)
        : Promise.resolve({ data: null }),
    ]);
    if (Array.isArray(pics.data)) photos = pics.data as EventPhoto[];
    const parsed = parseStatus(rawStatus);
    if (parsed) {
      status = { opensAt: parsed.opensAt, closesAt: parsed.closesAt };
      checkinCount = parsed.count;
      mineAt = parsed.mine;
      requiresCode = requiresCode || parsed.requiresCode;
    }
    if (Array.isArray(wall.data)) attendees = wall.data as Attendee[];
  }

  const date = new Date(event.event_date);
  const validDate = !isNaN(date.getTime());
  const isPast =
    validDate &&
    (status ? new Date(status.closesAt).getTime() : date.getTime()) < Date.now();
  const place = [event.location, event.state, event.country].filter(Boolean).join(", ");
  const external = safeUrl(event.rsvp_url);
  // An absolute https URL, or a file served by this site ("/events/…"). Our
  // own domain is turned into a path, so previews load their own copy.
  const rawCover = (event.cover_image_url ?? "").trim();
  const cover = /^\/[^/\\]/.test(rawCover)
    ? rawCover
    : safeUrl(rawCover)?.replace(/^https:\/\/(www\.)?bmscealumni\.org(?=\/)/, "") ?? null;
  const mapHref = place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : null;
  const shortDate = validDate
    ? date.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" })
    : "";

  // Google Calendar "add event" link (2h default duration).
  const fmt = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const calendar = validDate
    ? `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
        event.title
      )}&dates=${fmt(date)}/${fmt(new Date(date.getTime() + 2 * 3600 * 1000))}&location=${encodeURIComponent(
        place
      )}&details=${encodeURIComponent(event.description ?? "")}`
    : null;

  const here = `/events/${event.id}`;
  const cleanSrc = (src ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || null;
  const checkinPath = `${here}?checkin=1${cleanSrc ? `&src=${cleanSrc}` : ""}${venueCode ? `&c=${venueCode}` : ""}`;
  const loginHref = `/login?next=${encodeURIComponent(checkinPath)}`;
  const paras = paragraphs(event.description);
  const programme = readProgramme(extras?.programme);
  const people = readPeople(extras?.people);
  const subtitle = extras?.subtitle?.trim() || null;
  const register = safeUrl(extras?.register_url ?? null);
  const contact = extras?.contact_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extras.contact_email) ? extras.contact_email : null;

  // ---- The ticket: when, where, calendar, RSVP ---------------------------------
  const ticket = (
    <aside className="sheet relative h-fit overflow-hidden pt-7 text-ink">
      <span className="pin" aria-hidden="true" />
      <dl className="flex flex-col gap-6 px-6">
        {validDate && (
          <div className="flex gap-4">
            <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ivory-dim text-blue">
              <Icon name="calendar" className="h-5 w-5" />
            </span>
            <div>
              <dt className="label-mono text-ink/70">When</dt>
              <dd className="mt-1 font-display text-lg leading-snug">{dayDate(event.event_date)}</dd>
              <dd className="text-sm text-ink/75">
                {clockTime(event.event_date)}
                <SecondZone iso={event.event_date} />
              </dd>
            </div>
          </div>
        )}
        {place && (
          <div className="flex gap-4">
            <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ivory-dim text-red">
              <Icon name="map" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <dt className="label-mono text-ink/70">Where</dt>
              <dd className="mt-1 font-display text-lg leading-snug [overflow-wrap:anywhere]">{place}</dd>
              {mapHref && (
                <dd>
                  <a
                    href={mapHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue underline underline-offset-4 hover:no-underline"
                  >
                    Open in Google Maps <Icon name="arrow" className="h-3.5 w-3.5" />
                  </a>
                </dd>
              )}
            </div>
          </div>
        )}
      </dl>

      {(!isPast || external) && (
        <div className="mt-6 flex flex-wrap gap-2 border-t border-dashed border-ink/20 px-6 pt-5">
          {!isPast && (
            <a href={`${here}/calendar`} className="btn btn-ghost btn-sm">
              <Icon name="calendar" className="h-4 w-4" /> Add to calendar
            </a>
          )}
          {!isPast && calendar && (
            <a href={calendar} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
              Google Calendar
            </a>
          )}
          {external && (
            <a href={external} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
              Event details <Icon name="link" className="h-4 w-4" />
            </a>
          )}
        </div>
      )}

      <div className="mt-6 pb-1">
        {isPast ? (
          <p className="border-t border-dashed border-ink/20 px-6 py-5 text-sm text-ink/70">This event has ended.</p>
        ) : (
          <TearOffRsvp
            eventId={event.id}
            initialGoing={going}
            count={goingCount}
            canRsvp={canRsvp}
            signedIn={!!user}
            label={shortDate || "Count me in"}
            loginNext={here}
          />
        )}
      </div>
    </aside>
  );

  const about = (
    <div className="min-w-0">
      {paras.length > 0 ? (
        <div className="article-body flex flex-col gap-5 text-[1.0625rem] leading-relaxed text-ink/80 md:text-lg">
          {paras.map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
      ) : (
        <p className="hand text-[1.6rem] text-ink/75">More details soon. Save the date.</p>
      )}
    </div>
  );

  return (
    <>
      <Nav />
      <main>
        {grand && status ? (
          <>
            {/* ---- The formal version: featured and check-in events ---- */}
            <section id="top" className="board text-white">
              <div className="mx-auto max-w-6xl px-5 pb-16 pt-8 md:px-10 md:pb-24 md:pt-12">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <Link
                    href="/events"
                    className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white/85 hover:text-white"
                  >
                    <Icon name="back" className="h-4 w-4" /> All events
                  </Link>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/logo-white.png" alt="BMSCE Alumni Network" width={503} height={177} className="h-9 w-auto md:h-11" />
                </div>

                {cover && (
                  // The event's own cover, as a print taped to the board.
                  <figure className="keep-day relative mx-auto mt-8 max-w-5xl rotate-[-0.6deg] rounded-md bg-white p-2 shadow-[var(--shadow-lift)] sm:p-3 md:mt-12">
                    <span className="tape tape-left" aria-hidden="true" />
                    <span className="tape tape-right tape-lime" aria-hidden="true" />
                    <div className="aspect-[16/10] overflow-hidden rounded-sm bg-brand-ink sm:aspect-[16/9]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={cover}
                        alt={`${event.title}: cover picture`}
                        width={1600}
                        height={900}
                        fetchPriority="high"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  </figure>
                )}

                <div className="mt-10 grid items-end gap-10 md:mt-16 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-14">
                  <header>
                    <p className="label-mono text-white/80">B.M.S. College of Engineering · Alumni Association</p>
                    {subtitle && (
                      <p className="mt-6 font-serif text-[clamp(1.15rem,3.2vw,1.6rem)] italic text-[#9fd3f5] [font-variation-settings:'opsz'_144]">
                        {subtitle}
                      </p>
                    )}
                    <h1 className={`${subtitle ? "mt-2" : "mt-6"} font-display text-[clamp(2.8rem,10vw,6.25rem)] font-extrabold leading-[0.92] tracking-tight [overflow-wrap:anywhere]`}>
                      {event.title}
                    </h1>
                    <p className="serif-accent mt-4 text-[clamp(1.5rem,4.5vw,2.25rem)] text-white">Welcome home.</p>
                  </header>

                  {/* The facts, set like the foot of a printed invitation. */}
                  <dl className="grid gap-5 border-t border-white/25 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                    {validDate && (
                      <div>
                        <dt className="label-mono text-white/75">Date</dt>
                        <dd className="mt-1 font-display text-xl leading-snug">{dayDate(event.event_date)}</dd>
                      </div>
                    )}
                    {validDate && (
                      <div>
                        <dt className="label-mono text-white/75">Time</dt>
                        <dd className="mt-1 font-display text-xl leading-snug">
                          {clockTime(event.event_date)}
                          <SecondZone iso={event.event_date} />
                        </dd>
                      </div>
                    )}
                    {place && (
                      <div>
                        <dt className="label-mono text-white/75">Venue</dt>
                        <dd className="mt-1 font-display text-xl leading-snug [overflow-wrap:anywhere]">{place}</dd>
                        {mapHref && (
                          <dd>
                            <a href={mapHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-white underline decoration-white/60 underline-offset-4 hover:decoration-white">
                              Directions <Icon name="arrow" className="h-3.5 w-3.5" />
                            </a>
                          </dd>
                        )}
                      </div>
                    )}
                  </dl>
                </div>

                <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  {register && !isPast && (
                    <a href={register} target="_blank" rel="noopener noreferrer" className="btn btn-paper min-h-12 px-6">
                      Register <Icon name="arrow" className="h-4 w-4" />
                    </a>
                  )}
                  {!isPast && validDate && (
                    <a href={`${here}/calendar`} className="btn min-h-12 border-white/60 bg-transparent px-6 text-white hover:bg-white/10">
                      <Icon name="calendar" className="h-4 w-4" /> Add to calendar
                    </a>
                  )}
                  {contact && (
                    <a href={`mailto:${contact}`} className="btn min-h-12 border-white/60 bg-transparent px-6 text-white hover:bg-white/10">
                      <Icon name="mail" className="h-4 w-4" /> {contact}
                    </a>
                  )}
                </div>

                {checkinOn && (
                  <div className="mt-12 border-t border-white/20 pt-10 md:mt-16">
                    <CheckInPanel
                      eventId={event.id}
                      opensAt={status.opensAt}
                      closesAt={status.closesAt}
                      initialCount={checkinCount}
                      initialMine={mineAt}
                      initialAttendees={attendees}
                      initialPhotos={photos}
                      userId={me && canSeeWall ? me.id : null}
                      serverNow={Date.now()}
                      signedIn={!!user}
                      canCheckIn={canCheckIn}
                      canSeeWall={canSeeWall}
                      loginHref={loginHref}
                      onboardingHref={onboardingPath(null, checkinPath)}
                      highlight={checkin === "1"}
                      block={user && me?.suspended_at ? "suspended" : user && !me?.onboarded ? "onboarding" : null}
                      code={venueCode}
                      requiresCode={requiresCode}
                      photosNeedApproval={Boolean(extras2?.photos_need_approval)}
                      initialPosted={myPosted}
                      myYear={myYear}
                    />
                  </div>
                )}
              </div>
            </section>

            {(people.length > 0 || programme.length > 0) && (
              <section className="border-b border-gold/40 bg-ivory">
                <div className="mx-auto max-w-6xl px-5 py-16 md:px-10 md:py-24">
                  {people.length > 0 && <EventPeople people={people} />}
                  {programme.length > 0 && (
                    <div className={people.length > 0 ? "mt-16 md:mt-20" : ""}>
                      <Programme items={programme} />
                    </div>
                  )}
                </div>
              </section>
            )}

            <section className="bg-ivory">
              <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 py-16 md:grid-cols-[minmax(0,1fr)_340px] md:px-10 md:py-24">
                <div>
                  <p className="label-mono text-accent">About the day</p>
                  <div className="mt-5">{about}</div>
                </div>
                {ticket}
              </div>
            </section>
          </>
        ) : (
          <section id="top">
            {/* ---- Every other event: an invitation on paper ---- */}
            <div className="mx-auto max-w-5xl px-5 pb-20 pt-8 md:px-10 md:pb-28 md:pt-14">
              <Link
                href="/events"
                className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-ink/70 hover:text-ink"
              >
                <Icon name="back" className="h-4 w-4" /> All events
              </Link>

              <div className="mt-6 px-1 sm:px-3">
                <EventCover
                  title={event.title}
                  eventDate={event.event_date}
                  cover={cover}
                  kicker={isPast ? "Past event" : "BMSCE Alumni Network presents"}
                />
              </div>

              <header className="mt-12 md:mt-16">
                <p className="flex flex-wrap items-center gap-3">
                  <span className={`stamp ${isPast ? "text-ink/75" : "text-red"}`}>{isPast ? "Past event" : "You're invited"}</span>
                  {shortDate && <span className="label-mono text-ink/75">{shortDate}</span>}
                </p>
                <h1 className="mt-5 max-w-4xl font-display text-[clamp(2.4rem,7vw,4.5rem)] font-extrabold leading-[0.95] tracking-tight text-ink [overflow-wrap:anywhere]">
                  {event.title}
                </h1>
                {place && <p className="mt-4 text-lg text-ink/70">{place}</p>}
              </header>

              <div className="mt-10 grid grid-cols-1 gap-12 md:mt-14 md:grid-cols-[minmax(0,1fr)_340px]">
                {about}
                {ticket}
              </div>
            </div>
          </section>
        )}
        <EventCommunity eventId={event.id} />
      </main>
      <Footer />
    </>
  );
}
