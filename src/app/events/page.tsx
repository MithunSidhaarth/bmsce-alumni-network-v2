import { clockTime, dayDate } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Icon from "@/components/v2/Icon";
import CampusUpdates from "@/components/CampusUpdates";
import SocialFeed from "@/components/SocialFeed";
import TearOffRsvp from "./TearOffRsvp";
import { createClient } from "@/lib/supabase/server";
import { safeUrl } from "@/lib/url";
import { coverSrc, eventPhase, isOnlineLocation, type EventPhase } from "@/lib/eventCheckin";
import type { EventRow, SocialPost } from "@/lib/types";
import { profileRows } from "@/lib/profileRows";

export const metadata: Metadata = {
  alternates: { canonical: "/events" },
  title: "Events: BMSCE Alumni Network",
  description:
    "Alumni Day, chapter meetups and reunions of the BMSCE Alumni Network: what's coming up, what's on today, and what's been.",
};

export const dynamic = "force-dynamic";

const COLUMNS =
  "id, title, description, event_date, location, country, state, cover_image_url, rsvp_url, created_by, created_at";

type Extra = { id: string; featured: boolean | null; checkin_enabled: boolean | null; checkin_closes_at: string | null };
type Extra2 = { id: string; ends_at: string | null };
type Listed = EventRow & { phase: EventPhase; featured: boolean; checkin: boolean };

const day = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", ...opts });

export default async function EventsPage() {
  const supabase = await createClient();

  // Anything that started in the last two days may still be on; older ones are past.
  const recentIso = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
  const [{ data: soon }, { data: older }, pastCountRes, { data: posts }, userRes, countsRes] = await Promise.all([
    supabase.from("events").select(COLUMNS).gte("event_date", recentIso).order("event_date", { ascending: true }).returns<EventRow[]>(),
    supabase.from("events").select(COLUMNS).lt("event_date", recentIso).order("event_date", { ascending: false }).limit(12).returns<EventRow[]>(),
    supabase.from("events").select("id", { count: "exact", head: true }).lt("event_date", new Date().toISOString()),
    supabase
      .from("social_posts")
      .select(
        "id, post_id, short_code, caption, image_url, video_url, post_type, posted_at, likes_count, comments_count, permalink, hashtags, created_at"
      )
      .order("posted_at", { ascending: false })
      .limit(48)
      .returns<SocialPost[]>(),
    supabase.auth.getUser(),
    supabase.rpc("event_going_counts"),
  ]);

  // Featured, attendance and end-time columns (migrations 0052, 0059), read
  // separately so the list works without them.
  const ids = [...(soon ?? []), ...(older ?? [])].map((e) => e.id);
  let extraRows: Extra[] = [];
  let extra2Rows: Extra2[] = [];
  if (ids.length) {
    const [r1, r2] = await Promise.all([
      supabase.from("events").select("id, featured, checkin_enabled, checkin_closes_at").in("id", ids).returns<Extra[]>(),
      supabase.from("events").select("id, ends_at").in("id", ids).returns<Extra2[]>(),
    ]);
    extraRows = r1.error ? [] : r1.data ?? [];
    extra2Rows = r2.error ? [] : r2.data ?? [];
  }
  const extra = new Map(extraRows.map((r) => [r.id, r]));
  const extra2 = new Map(extra2Rows.map((r) => [r.id, r]));
  const tag = (e: EventRow): Listed => {
    const a = extra.get(e.id);
    return {
      ...e,
      phase: eventPhase(e.event_date, extra2.get(e.id)?.ends_at, a?.checkin_closes_at),
      featured: Boolean(a?.featured),
      checkin: Boolean(a?.checkin_enabled),
    };
  };
  const recent = (soon ?? []).map(tag);
  const current = recent.filter((e) => e.phase !== "past");
  const past = [...recent.filter((e) => e.phase === "past").reverse(), ...(older ?? []).map(tag)].slice(0, 12);

  // RSVP context.
  const user = userRes.data.user;
  const signedIn = Boolean(user);
  let canRsvp = false;
  let myRsvps = new Set<string>();
  let userCountry = "";
  let userState = "";
  if (user) {
    const { data: me } = await profileRows(supabase)
      .eq("id", user.id)
      .select("verification_status, country, state, suspended_at")
      .single();
    canRsvp = me?.verification_status === "verified" && !me?.suspended_at;
    userCountry = (me?.country ?? "").trim().toLowerCase();
    userState = (me?.state ?? "").trim().toLowerCase();
    const { data: mine } = await supabase.from("event_rsvps").select("event_id").eq("profile_id", user.id);
    myRsvps = new Set((mine ?? []).map((r) => r.event_id as string));
  }
  const counts: Record<string, number> = (countsRes.data as Record<string, number> | null) ?? {};

  // The one event at the top: what's on right now (featured first), else
  // the next featured event.
  const spotlight =
    current.find((e) => e.phase === "live" && e.featured) ??
    current.find((e) => e.phase === "live") ??
    current.find((e) => e.featured) ??
    null;
  const rest = current.filter((e) => e.id !== spotlight?.id);

  // Float events near the member to the front, never hiding any.
  const locationTier = (event: EventRow): 0 | 1 | 2 => {
    const evCountry = (event.country ?? "").trim().toLowerCase();
    if (!evCountry || evCountry !== userCountry) return 2;
    const evState = (event.state ?? "").trim().toLowerCase();
    if (userState && evState && evState === userState) return 0;
    return 1;
  };
  const upcoming = userCountry ? [...rest].sort((a, b) => locationTier(a) - locationTier(b)) : rest;
  const heldCount = pastCountRes.count ?? 0;

  return (
    <>
      <Nav />
      <main>
        {/* Hero */}
        <section id="top">
          <div className="mx-auto max-w-6xl px-5 pb-10 pt-12 md:px-10 md:pb-14 md:pt-20">
            <p className="text-sm font-semibold text-accent">Events</p>
            <h1 className="mt-4 max-w-3xl font-display text-[clamp(2.6rem,7vw,5rem)] font-extrabold leading-[0.98] tracking-tight text-ink">
              Where the Network <span className="serif-accent">gathers</span>.
            </h1>
            <p className="mt-5 max-w-xl text-[1.0625rem] leading-relaxed text-ink/80 md:text-lg">
              Alumni Day on campus, chapter meetups in your city, reunions of your batch. Say you&rsquo;re coming, add it to your calendar, and find your batchmates when you get there.
            </p>
            {(current.length > 0 || heldCount > 0) && (
              <ul className="mt-7 flex flex-wrap gap-2 text-sm font-semibold text-ink">
                <li className="rounded-full border border-ink/25 bg-paper px-3.5 py-1.5">
                  {current.length === 0 ? "Nothing scheduled right now" : `${current.length} coming up`}
                </li>
                {heldCount > 0 && (
                  <li className="rounded-full border border-ink/25 bg-paper px-3.5 py-1.5">
                    {heldCount} held so far
                  </li>
                )}
              </ul>
            )}
          </div>
        </section>

        {spotlight && <Spotlight event={spotlight} going={counts[spotlight.id] ?? 0} />}

        {/* Upcoming */}
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-6xl px-5 py-14 md:px-10 md:py-20">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-display text-3xl leading-none text-ink md:text-4xl">
                Coming <span className="serif-accent">up</span>
              </h2>
              {upcoming.length > 0 && <span className="text-sm font-semibold text-ink/75">Soonest first{userCountry ? ", nearest to you at the front" : ""}</span>}
            </div>

            {upcoming.length === 0 ? (
              <div className="sheet relative mt-8 max-w-2xl px-6 py-10 text-ink">
                <span className="tape" aria-hidden="true" />
                <p className="font-display text-2xl">{spotlight ? "Nothing else on the board yet." : "Nothing on the board yet."}</p>
                <p className="mt-2 text-ink/80">
                  New meetups and reunions go up here as soon as they&rsquo;re announced.{" "}
                  <Link href="/chapters" className="font-semibold text-blue underline underline-offset-4">
                    Your city&rsquo;s chapter
                  </Link>{" "}
                  is the best place to hear first.
                </p>
              </div>
            ) : (
              <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
                {upcoming.map((ev, i) => {
                  const tier = userCountry ? locationTier(ev) : 2;
                  return (
                    <EventCard
                      key={ev.id}
                      event={ev}
                      index={i}
                      going={myRsvps.has(ev.id)}
                      count={counts[ev.id] ?? 0}
                      canRsvp={canRsvp}
                      signedIn={signedIn}
                      locationBadge={tier === 0 ? "Near you" : tier === 1 ? "In your country" : null}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Past events */}
        {past.length > 0 && (
          <section className="border-t border-ink/10 bg-ivory-dim/40">
            <div className="mx-auto max-w-6xl px-5 py-14 md:px-10 md:py-20">
              <h2 className="font-display text-3xl leading-none text-ink md:text-4xl">
                Past <span className="serif-accent">events</span>
              </h2>
              <p className="mt-3 max-w-xl text-ink/80">Photos, attendance and posts from the day stay on each event&rsquo;s page.</p>
              <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {past.map((e) => (
                  <li key={e.id}>
                    <Link
                      href={`/events/${e.id}`}
                      className="sheet group flex h-full items-start gap-4 p-4 text-ink transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                    >
                      <span className="shrink-0 rounded-md border-2 border-ink/70 px-3 py-2 text-center">
                        <span className="block font-display text-2xl font-extrabold leading-none">{day(e.event_date, { day: "numeric" })}</span>
                        <span className="mt-1 block text-xs font-semibold">{day(e.event_date, { month: "short", year: "numeric" })}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block font-display text-lg font-bold leading-snug group-hover:underline [overflow-wrap:anywhere]">{e.title}</span>
                        {e.location && <span className="mt-1 block text-sm text-ink/80 [overflow-wrap:anywhere]">{e.location}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <CampusUpdates />

        {/* Instagram highlights: memories, not upcoming events */}
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-7xl px-5 py-14 md:px-10 md:py-20">
            <p className="text-sm font-semibold text-accent">From our Instagram</p>
            <h2 className="mt-3 max-w-2xl font-display text-3xl leading-none text-ink md:text-4xl">
              Highlights and <span className="serif-accent">moments</span>
            </h2>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink/80">
              Past posts from{" "}
              <a
                href="https://www.instagram.com/bmscealumni/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-blue underline underline-offset-4 hover:no-underline"
              >
                @bmscealumni
              </a>
              . Tap a card to open it on Instagram.
            </p>
            <SocialFeed posts={posts ?? []} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

/** The event on now, or the next big one: a full-width card on the board. */
function Spotlight({ event, going }: { event: Listed; going: number }) {
  const cover = coverSrc(event.cover_image_url);
  const live = event.phase === "live";
  const place = isOnlineLocation(event.location) ? "Online" : event.location;
  return (
    <section className="board text-white" aria-labelledby="spotlight-title">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:px-10 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-center">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-sm font-semibold">
            {live && (
              <span className="relative inline-flex h-2.5 w-2.5" aria-hidden="true">
                <span className="absolute inset-0 rounded-full bg-[#4ade80] motion-safe:animate-ping" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#4ade80]" />
              </span>
            )}
            {live ? "Happening now" : "Next up"}
          </p>
          <h2 id="spotlight-title" className="mt-5 font-display text-[clamp(2.4rem,7vw,4.75rem)] font-extrabold leading-[0.95] tracking-tight [overflow-wrap:anywhere]">
            {event.title}
          </h2>
          <p className="mt-5 text-lg text-white/90">
            {dayDate(event.event_date)} · {clockTime(event.event_date)}
            {place ? <span className="block text-white/85 [overflow-wrap:anywhere]">{place}</span> : null}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {live && event.checkin ? (
              <Link href={`/events/${event.id}?checkin=1`} className="btn btn-paper min-h-14 px-7 text-lg">
                <Icon name="pin" className="h-5 w-5 text-red" /> Mark my attendance
              </Link>
            ) : null}
            <Link
              href={`/events/${event.id}`}
              className={live && event.checkin ? "btn min-h-14 border-white/60 bg-transparent px-7 text-white hover:bg-white/10" : "btn btn-paper min-h-14 px-7 text-lg"}
            >
              Open the event <Icon name="arrow" className="h-5 w-5" />
            </Link>
          </div>
          {going > 0 && !live && <p className="mt-4 text-sm text-white/85">{going} {going === 1 ? "person has" : "people have"} said they&rsquo;re coming.</p>}
        </div>
        {cover ? (
          <figure className="keep-day relative rotate-[0.8deg] rounded-md bg-white p-2 shadow-[var(--shadow-lift)]">
            <span className="tape" aria-hidden="true" />
            <div className="aspect-[4/3] overflow-hidden rounded-sm bg-brand-ink">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cover} alt={`${event.title}: cover picture`} width={1200} height={900} className="h-full w-full object-cover" />
            </div>
          </figure>
        ) : (
          <div className="keep-day hidden rotate-[0.8deg] rounded-md bg-white p-8 text-center text-[#212529] shadow-[var(--shadow-lift)] lg:block" aria-hidden="true">
            <p className="font-display text-[7rem] font-extrabold leading-[0.8]">{day(event.event_date, { day: "numeric" })}</p>
            <p className="mt-3 text-xl font-semibold">{day(event.event_date, { month: "long", year: "numeric" })}</p>
            <p className="mt-1 text-base">{day(event.event_date, { weekday: "long" })}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function EventCard({
  event,
  index,
  going,
  count,
  canRsvp,
  signedIn,
  locationBadge,
}: {
  event: Listed;
  index: number;
  going: boolean;
  count: number;
  canRsvp: boolean;
  signedIn: boolean;
  locationBadge: "Near you" | "In your country" | null;
}) {
  const date = new Date(event.event_date);
  const valid = !isNaN(date.getTime());
  const rsvpHref = safeUrl(event.rsvp_url);
  const cover = coverSrc(event.cover_image_url);
  const online = isOnlineLocation(event.location);
  const tabLabel = valid ? day(event.event_date, { day: "numeric", month: "long" }) : "Count me in";

  // A poster pinned to the board: taped at the top, hung a touch crooked, with
  // a strip of tear-off tabs along the bottom for the RSVP.
  return (
    <article className="sheet relative flex h-full flex-col pt-3 text-ink" style={{ transform: `rotate(${index % 2 ? 0.6 : -0.6}deg)` }}>
      <span className={`tape ${index % 3 === 1 ? "tape-lime" : ""}`} aria-hidden="true" />
      <div className="relative mx-3 aspect-[4/3] overflow-hidden rounded-md bg-brand-ink">
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={cover} alt={`Poster for ${event.title}`} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <p className="flex h-full items-end break-words p-4 font-display text-[1.6rem] font-extrabold leading-[0.95] text-white [overflow-wrap:anywhere]" aria-hidden="true">
            {event.title}
          </p>
        )}
        {valid && (
          <div className="keep-day absolute left-3 top-3 rounded-md bg-white px-3 py-2 text-center text-[#212529] shadow-md">
            <p className="font-display text-2xl font-extrabold leading-none">{day(event.event_date, { day: "numeric" })}</p>
            <p className="mt-1 text-xs font-bold uppercase">{day(event.event_date, { month: "short" })}</p>
          </div>
        )}
        {event.phase === "live" && (
          <span className="keep-day absolute right-3 top-3 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#1d5e33]">Happening now</span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
        {valid && (
          <p className="text-sm font-semibold text-ink/80">
            {day(event.event_date, { weekday: "short", day: "numeric", month: "short" })} · {clockTime(event.event_date)}
          </p>
        )}
        <h3 className="mt-2 font-display text-xl font-bold leading-tight">
          <Link href={`/events/${event.id}`} className="underline decoration-2 underline-offset-4 hover:no-underline">
            {event.title}
          </Link>
        </h3>
        {(event.location || locationBadge) && (
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink/80">
            {event.location && <span className="[overflow-wrap:anywhere]">{online ? `Online · ${event.location}` : event.location}</span>}
            {locationBadge && <span className="stamp text-forest">{locationBadge}</span>}
          </p>
        )}
        {event.description && <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink/80">{event.description}</p>}
        <p className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-4 text-sm font-semibold text-blue">
          <a href={`/events/${event.id}/calendar`} className="inline-flex min-h-11 items-center underline underline-offset-4 hover:no-underline">
            Add to calendar
          </a>
          {rsvpHref && (
            <a href={rsvpHref} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:no-underline">
              Details
            </a>
          )}
        </p>
      </div>
      <TearOffRsvp eventId={event.id} initialGoing={going} count={count} canRsvp={canRsvp} signedIn={signedIn} label={tabLabel} />
    </article>
  );
}
