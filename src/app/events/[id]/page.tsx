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
import ShareButton from "@/components/ShareButton";
import MoreEvents from "./MoreEvents";
import CheckInPanel from "./CheckInPanel";
import EventCover from "./EventCover";
import { createClient } from "@/lib/supabase/server";
import { getMe } from "@/lib/me";
import { onboardingPath } from "@/lib/onboarding";
import { safeUrl } from "@/lib/url";
import {
  checkinWindow,
  cleanCode,
  coverSrc,
  eventEndMs,
  eventPhase,
  isOnlineLocation,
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
        ? supabase.rpc("event_attendance", { p_event: id, p_limit: 1000 })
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
  const endsAt = extras2?.ends_at ?? null;
  const closesAt = status?.closesAt ?? extras?.checkin_closes_at ?? null;
  const phase = eventPhase(event.event_date, endsAt, closesAt);
  const isPast = validDate && phase === "past";
  const isLive = validDate && phase === "live";
  const online = isOnlineLocation(event.location);
  const place = [event.location, event.state, event.country].filter(Boolean).join(", ");
  const external = safeUrl(extras?.register_url ?? null) ?? safeUrl(event.rsvp_url);
  const cover = coverSrc(event.cover_image_url);
  const mapHref = place && !online ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : null;
  const shortDate = validDate
    ? date.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long" })
    : "";
  const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  // "5:00 pm – 11:30 pm IST", or "until 20 Dec, 1:00 am IST" across midnight.
  const end = endsAt ? new Date(endsAt) : null;
  const timeLine = !validDate
    ? ""
    : end && !isNaN(end.getTime())
      ? istDay(end) === istDay(date)
        ? `${clockTime(event.event_date).replace(" IST", "")} to ${clockTime(endsAt!)}`
        : `${clockTime(event.event_date)}, until ${end.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}, ${clockTime(endsAt!)}`
      : clockTime(event.event_date);

  // Google Calendar: until the end time (or when attendance closes, or 2 h).
  const endMs = endsAt || closesAt ? eventEndMs(event.event_date, endsAt, closesAt) : date.getTime() + 2 * 3600 * 1000;
  const fmt = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const calendar = validDate
    ? `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
        event.title
      )}&dates=${fmt(date)}/${fmt(new Date(endMs))}&location=${encodeURIComponent(
        place
      )}&details=${encodeURIComponent(event.description ?? "")}`
    : null;

  const here = `/events/${event.id}`;
  const cleanSrc = (src ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || null;
  const checkinPath = `${here}?checkin=1${cleanSrc ? `&src=${cleanSrc}` : ""}${venueCode ? `&c=${venueCode}` : ""}`;
  const loginHref = `/login?next=${encodeURIComponent(checkinPath)}`;
  const programme = readProgramme(extras?.programme);
  const people = readPeople(extras?.people);
  const subtitle = extras?.subtitle?.trim() || null;
  const contact = extras?.contact_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(extras.contact_email) ? extras.contact_email : null;

  // No description yet: say plainly what we do know, rather than leave a gap.
  const written = paragraphs(event.description);
  const fallback: string[] = [];
  if (!written.length && validDate) {
    fallback.push(
      `${event.title} is on ${dayDate(event.event_date)}, from ${clockTime(event.event_date)}${
        online ? ", online" : place ? `, at ${place}` : ""
      }.`
    );
    if (checkinOn && status) {
      fallback.push(
        `When you arrive, open this page (or scan the QR code at the venue) and tap \u201cMark my attendance\u201d. Attendance opens at ${clockTime(status.opensAt)}. Your batchmates will see you on the wall, and you can post photos from the day.`
      );
    }
    if (!isPast) fallback.push("Tell us you\u2019re coming with the RSVP on this page, and add it to your calendar so you don\u2019t miss it.");
  }
  const paras = written.length ? written : fallback;

  const stampText = isPast ? "Past event" : isLive ? "Happening now" : online ? "Online event" : "You\u2019re invited";

  // ---- The key facts: when, where, and what to do with them ------------------
  const facts = (tone: "board" | "paper") => {
    const label = tone === "board" ? "text-sm font-semibold text-white/80" : "text-sm font-semibold text-ink/75";
    const value = "mt-1 font-display text-xl leading-snug";
    const link =
      tone === "board"
        ? "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-white underline decoration-white/60 underline-offset-4 hover:decoration-white"
        : "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue underline underline-offset-4 hover:no-underline";
    return (
      <dl className="grid gap-5 sm:grid-cols-2">
        {validDate && (
          <div>
            <dt className={label}>Date</dt>
            <dd className={value}>{dayDate(event.event_date)}</dd>
          </div>
        )}
        {validDate && (
          <div>
            <dt className={label}>Time</dt>
            <dd className={value}>
              {timeLine}
              <SecondZone iso={event.event_date} />
            </dd>
          </div>
        )}
        {(place || online) && (
          <div className="min-w-0 sm:col-span-2">
            <dt className={label}>{online ? "Where" : "Venue"}</dt>
            <dd className={`${value} [overflow-wrap:anywhere]`}>{place || "Online"}</dd>
            {mapHref && (
              <dd>
                <a href={mapHref} target="_blank" rel="noopener noreferrer" className={link}>
                  Directions <Icon name="arrow" className="h-3.5 w-3.5" />
                </a>
              </dd>
            )}
            {online && external && (
              <dd>
                <a href={external} target="_blank" rel="noopener noreferrer" className={link}>
                  Joining link and details <Icon name="link" className="h-3.5 w-3.5" />
                </a>
              </dd>
            )}
          </div>
        )}
      </dl>
    );
  };

  const actions = (tone: "board" | "paper") => {
    const ghost =
      tone === "board"
        ? "btn min-h-12 border-white/60 bg-transparent px-5 text-white hover:bg-white/10"
        : "btn btn-ghost min-h-12 px-5";
    return (
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        {external && !isPast && !online && (
          <a href={external} target="_blank" rel="noopener noreferrer" className={tone === "board" ? "btn btn-paper min-h-12 px-6" : "btn min-h-12 px-6"}>
            Register or details <Icon name="arrow" className="h-4 w-4" />
          </a>
        )}
        {!isPast && validDate && (
          <a href={`${here}/calendar`} className={ghost}>
            <Icon name="calendar" className="h-4 w-4" /> Add to calendar
          </a>
        )}
        {!isPast && calendar && (
          <a href={calendar} target="_blank" rel="noopener noreferrer" className={ghost}>
            Google Calendar
          </a>
        )}
        <ShareButton
          href={here}
          title={event.title}
          text={validDate ? `${event.title}, ${dayDate(event.event_date)}` : event.title}
          name="Share this event"
          className={ghost}
        />
        {contact && (
          <a href={`mailto:${contact}`} className={`${ghost} max-w-full [overflow-wrap:anywhere]`}>
            <Icon name="mail" className="h-4 w-4 shrink-0" /> <span className="min-w-0 truncate">{contact}</span>
          </a>
        )}
      </div>
    );
  };

  // ---- The RSVP card ---------------------------------------------------------
  const rsvpCard = (
    <aside className="sheet relative h-fit overflow-hidden pt-7 text-ink">
      <span className="pin" aria-hidden="true" />
      <div className="px-5">
        <h2 className="font-display text-2xl leading-tight">{isPast ? "This event has ended" : "Are you coming?"}</h2>
        <p className="mt-1 text-sm text-ink/80">
          {isPast
            ? "Thanks to everyone who came. Photos and posts from the day are below."
            : "Say so here, so the organisers can plan. You can change your mind later."}
        </p>
      </div>
      <div className="mt-5">
        {isPast ? (
          <p className="border-t-2 border-dashed border-ink/40 px-5 py-4 text-sm text-ink/80">
            {goingCount > 0 ? `${goingCount} ${goingCount === 1 ? "person" : "people"} said they were coming.` : "RSVPs are closed."}
          </p>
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
      <div className="article-body flex flex-col gap-5 text-[1.0625rem] leading-relaxed text-ink/85 md:text-lg">
        {paras.map((p, i) => (
          <p key={i} className="whitespace-pre-line">
            {p}
          </p>
        ))}
      </div>
    </div>
  );

  const backLink = (tone: "board" | "paper") => (
    <Link
      href="/events"
      className={`inline-flex min-h-11 items-center gap-2 text-sm font-semibold ${tone === "board" ? "text-white/85 hover:text-white" : "text-ink/75 hover:text-ink"}`}
    >
      <Icon name="back" className="h-4 w-4" /> All events
    </Link>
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
                  {backLink("board")}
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
                    <p className="text-sm font-semibold text-white/85">B.M.S. College of Engineering · Alumni Association</p>
                    {subtitle && (
                      <p className="mt-6 font-serif text-[clamp(1.15rem,3.2vw,1.6rem)] italic text-[#9fd3f5] [font-variation-settings:'opsz'_144]">
                        {subtitle}
                      </p>
                    )}
                    <h1 className={`${subtitle ? "mt-2" : "mt-6"} font-display text-[clamp(2.8rem,10vw,6.25rem)] font-extrabold leading-[0.92] tracking-tight [overflow-wrap:anywhere]`}>
                      {event.title}
                    </h1>
                    <p className="serif-accent mt-4 text-[clamp(1.5rem,4.5vw,2.25rem)] text-white">
                      {isPast ? "Thank you for coming." : "Welcome home."}
                    </p>
                  </header>

                  {/* The facts, set like the foot of a printed invitation. */}
                  <div className="border-t border-white/25 pt-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">{facts("board")}</div>
                </div>

                <div className="mt-10">{actions("board")}</div>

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
              <section className="border-b border-ink/10 bg-ivory">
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
                  <h2 className="font-display text-3xl leading-none text-ink md:text-4xl">
                    About <span className="serif-accent">the day</span>
                  </h2>
                  <div className="mt-6">{about}</div>
                </div>
                {rsvpCard}
              </div>
            </section>
          </>
        ) : (
          <>
            {/* ---- Every other event: a poster on the board, the facts beside it ---- */}
            <section id="top" className="border-b border-ink/10">
              <div className="mx-auto max-w-6xl px-5 pb-14 pt-6 md:px-10 md:pb-20 md:pt-10">
                {backLink("paper")}
                <div className="mt-6 grid gap-10 lg:mt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:items-start lg:gap-14">
                  <div className="px-1 sm:px-3 lg:order-2 lg:pt-2">
                    <EventCover title={event.title} eventDate={event.event_date} cover={cover} kicker={isPast ? "Past event" : "BMSCE Alumni Network"} />
                  </div>
                  <div className="min-w-0 lg:order-1">
                    <p className="flex flex-wrap items-center gap-3">
                      <span className={`stamp ${isPast ? "text-ink/80" : isLive ? "text-forest" : "text-red"}`}>{stampText}</span>
                      {online && !isPast && stampText !== "Online event" && <span className="stamp text-forest">Online</span>}
                    </p>
                    <h1 className="mt-5 font-display text-[clamp(2.4rem,7vw,4.5rem)] font-extrabold leading-[0.95] tracking-tight text-ink [overflow-wrap:anywhere]">
                      {event.title}
                    </h1>
                    <div className="sheet relative mt-8 p-5 text-ink sm:p-6">
                      <span className="tape" aria-hidden="true" />
                      {facts("paper")}
                    </div>
                    <div className="mt-6">{actions("paper")}</div>
                  </div>
                </div>
              </div>
            </section>

            <section className="bg-ivory">
              <div className="mx-auto grid max-w-6xl grid-cols-1 gap-12 px-5 py-14 md:grid-cols-[minmax(0,1fr)_340px] md:px-10 md:py-20">
                <div>
                  <h2 className="font-display text-3xl leading-none text-ink md:text-4xl">
                    About <span className="serif-accent">this event</span>
                  </h2>
                  <div className="mt-6">{about}</div>
                </div>
                {rsvpCard}
              </div>
            </section>
          </>
        )}
        <MoreEvents currentId={event.id} />
        <EventCommunity eventId={event.id} />
      </main>
      <Footer />
    </>
  );
}
