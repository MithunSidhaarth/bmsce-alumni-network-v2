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
import { checkinWindow, parseStatus, type Attendee, type EventExtras } from "@/lib/eventCheckin";
import type { EventRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, title, description, event_date, location, country, state, cover_image_url, rsvp_url, created_by, created_at";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkin?: string; src?: string }>;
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
  const { checkin, src } = await searchParams;
  const event = await getEvent(id);
  if (!event) notFound();

  const { supabase, user, me } = await getMe();
  const canCheckIn = Boolean(me && me.onboarded && !me.suspended_at && !me.banned_at);
  const canSeeWall = Boolean(me && me.onboarded && !me.banned_at);

  // Check-in columns arrive with migration 0052. Read separately so the page
  // keeps working on a database that does not have them yet.
  const { data: extrasRow, error: extrasError } = await supabase
    .from("events")
    .select("slug, featured, checkin_opens_at, checkin_closes_at")
    .eq("id", id)
    .maybeSingle<EventExtras>();
  const extras = extrasError ? null : extrasRow;
  const grand = Boolean(extras && (extras.featured || extras.slug));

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
  if (grand) {
    const [{ data: rawStatus }, wall] = await Promise.all([
      supabase.rpc("event_checkin_status", { p_event: id }),
      canSeeWall
        ? supabase.rpc("event_attendance", { p_event: id, p_limit: 500 })
        : Promise.resolve({ data: null }),
    ]);
    const parsed = parseStatus(rawStatus);
    if (parsed) {
      status = { opensAt: parsed.opensAt, closesAt: parsed.closesAt };
      checkinCount = parsed.count;
      mineAt = parsed.mine;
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
  const cover = safeUrl(event.cover_image_url);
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
  const checkinPath = `${here}?checkin=1${cleanSrc ? `&src=${cleanSrc}` : ""}`;
  const loginHref = `/login?next=${encodeURIComponent(checkinPath)}`;
  const paras = paragraphs(event.description);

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
              <dt className="label-mono text-ink/60">When</dt>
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
              <dt className="label-mono text-ink/60">Where</dt>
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
        <p className="hand text-[1.6rem] text-ink/60">More details soon. Save the date.</p>
      )}
    </div>
  );

  return (
    <>
      <Nav />
      <main>
        {grand && status ? (
          <>
            {/* ---- The grand version: Alumni Day and other featured events ---- */}
            <section id="top" className="board text-white">
              <div className="mx-auto max-w-6xl px-5 pb-20 pt-8 md:px-10 md:pb-28 md:pt-12">
                <Link
                  href="/events"
                  className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white/75 hover:text-white"
                >
                  <Icon name="back" className="h-4 w-4" /> All events
                </Link>

                <div className="mt-6 grid items-start gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:gap-14">
                  <div>
                    <p className="flex flex-wrap items-center gap-3">
                      <span className="stamp bg-white text-red">{isPast ? "It happened" : "On campus"}</span>
                      <span className="label-mono text-white/70">B.M.S. College of Engineering</span>
                    </p>
                    <h1 className="mt-6 font-display text-[clamp(2.9rem,11vw,6.5rem)] font-extrabold leading-[0.9] tracking-tight [overflow-wrap:anywhere]">
                      {event.title}
                    </h1>
                    <p className="hand mt-4 text-[clamp(1.6rem,5vw,2.2rem)] text-sky">welcome home, batchmates</p>

                    <ul className="mt-7 flex flex-col gap-3 text-white/90 sm:flex-row sm:flex-wrap sm:gap-x-6">
                      {validDate && (
                        <li className="flex items-center gap-2.5">
                          <Icon name="calendar" className="h-5 w-5 text-sky" />
                          <span className="font-semibold">{dayDate(event.event_date)}</span>
                        </li>
                      )}
                      {validDate && (
                        <li className="flex items-center gap-2.5">
                          <Icon name="clock" className="h-5 w-5 text-sky" />
                          <span>{clockTime(event.event_date)}</span>
                        </li>
                      )}
                      {place && (
                        <li className="flex items-center gap-2.5">
                          <Icon name="map" className="h-5 w-5 text-sky" />
                          {mapHref ? (
                            <a href={mapHref} target="_blank" rel="noopener noreferrer" className="underline decoration-white/40 underline-offset-4 hover:decoration-white">
                              {place}
                            </a>
                          ) : (
                            <span>{place}</span>
                          )}
                        </li>
                      )}
                    </ul>

                    {paras[0] && (
                      <p className="mt-7 max-w-2xl whitespace-pre-line text-[1.0625rem] leading-relaxed text-white/80 md:text-lg">
                        {paras[0]}
                      </p>
                    )}
                  </div>

                  {cover && (
                    <div className="hidden px-4 pt-4 lg:block">
                      <EventCover title={event.title} eventDate={event.event_date} cover={cover} kicker="Alumni Day" />
                    </div>
                  )}
                </div>

                <div className="mt-12 border-t border-white/15 pt-10 md:mt-16">
                  <CheckInPanel
                    eventId={event.id}
                    opensAt={status.opensAt}
                    closesAt={status.closesAt}
                    initialCount={checkinCount}
                    initialMine={mineAt}
                    initialAttendees={attendees}
                    serverNow={Date.now()}
                    signedIn={!!user}
                    canCheckIn={canCheckIn}
                    canSeeWall={canSeeWall}
                    loginHref={loginHref}
                    onboardingHref={onboardingPath(null, checkinPath)}
                    highlight={checkin === "1"}
                    source={cleanSrc}
                  />
                </div>
              </div>
            </section>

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
                  <span className={`stamp ${isPast ? "text-ink/60" : "text-red"}`}>{isPast ? "Past event" : "You're invited"}</span>
                  {shortDate && <span className="label-mono text-ink/60">{shortDate}</span>}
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
