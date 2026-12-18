"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Avatar from "@/components/v2/Avatar";
import Icon from "@/components/v2/Icon";
import { clockTime } from "@/lib/format";
import { attendeeLine, PHOTO_COLUMNS, type Attendee, type EventPhoto } from "@/lib/eventCheckin";
import { PhotoDialog, PhotoWall } from "./EventPhotos";

const POLL_MS = 15_000;

function shortDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
}
function isMidnightIST(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }) === "00:00";
}

/**
 * "I'm here": the check-in button, the live count and the attendance wall of
 * an event's day. Runs on the board (dark ground) of the event page.
 *
 * The count and the wall refresh every 15 seconds while the tab is visible.
 * Members can read the wall through event_attendance(); visitors only see the
 * number.
 */
export default function CheckInPanel({
  eventId,
  opensAt,
  closesAt,
  initialCount,
  initialMine,
  initialAttendees,
  initialPhotos,
  userId,
  serverNow,
  signedIn,
  canCheckIn,
  canSeeWall,
  loginHref,
  onboardingHref,
  highlight,
  source,
}: {
  eventId: string;
  opensAt: string;
  closesAt: string;
  initialCount: number;
  initialMine: string | null;
  initialAttendees: Attendee[];
  initialPhotos: EventPhoto[];
  /** The signed-in member, or null. */
  userId: string | null;
  serverNow: number;
  signedIn: boolean;
  /** Signed in, onboarded, not suspended or banned. */
  canCheckIn: boolean;
  canSeeWall: boolean;
  loginHref: string;
  onboardingHref: string;
  /** Arrived from the QR (?checkin=1): bring the button into view. */
  highlight: boolean;
  source: string | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [now, setNow] = useState(serverNow);
  const [count, setCount] = useState(initialCount);
  const [mine, setMine] = useState<string | null>(initialMine);
  const [people, setPeople] = useState<Attendee[]>(initialAttendees);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [justNow, setJustNow] = useState(false);
  const [photos, setPhotos] = useState<EventPhoto[]>(initialPhotos);
  const [dialog, setDialog] = useState<null | "ask" | "pick">(null);
  const cta = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string>>(new Set(initialAttendees.map((a) => a.member_id)));

  const opens = new Date(opensAt).getTime();
  const closes = new Date(closesAt).getTime();
  const phase: "before" | "open" | "after" = now < opens ? "before" : now >= closes ? "after" : "open";

  const refresh = useCallback(async () => {
    setNow(Date.now());
    if (canSeeWall) {
      const [{ data: rows }, { data: n }, { data: pics }] = await Promise.all([
        supabase.rpc("event_attendance", { p_event: eventId, p_limit: 500 }),
        supabase.rpc("event_checkin_count", { p_event: eventId }),
        supabase
          .from("gallery_photos")
          .select(PHOTO_COLUMNS)
          .eq("event_id", eventId)
          .eq("source", "member")
          .eq("hidden", false)
          .order("uploaded_at", { ascending: false })
          .limit(60),
      ]);
      if (Array.isArray(pics)) setPhotos(pics as EventPhoto[]);
      if (Array.isArray(rows)) {
        const list = rows as Attendee[];
        const added = list.filter((a) => !known.current.has(a.member_id)).map((a) => a.member_id);
        added.forEach((id) => known.current.add(id));
        if (added.length) setFresh(new Set(added));
        setPeople(list);
      }
      if (typeof n === "number") setCount(n);
    } else {
      const { data: n } = await supabase.rpc("event_checkin_count", { p_event: eventId });
      if (typeof n === "number") setCount(n);
    }
  }, [supabase, eventId, canSeeWall]);

  // Live: poll while the page is visible, and at once when it comes back.
  useEffect(() => {
    setNow(Date.now());
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // From the QR poster: scroll to the button and draw the eye to it.
  useEffect(() => {
    if (!highlight || !cta.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = window.setTimeout(() => {
      cta.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      cta.current?.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
    }, 250);
    return () => window.clearTimeout(t);
  }, [highlight]);

  const checkIn = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.rpc("event_check_in", { p_event: eventId, p_source: source });
    if (err) {
      setError(err.message || "That did not go through. Please try again.");
      setBusy(false);
      return;
    }
    const r = (data ?? {}) as { checked_in_at?: string; count?: number };
    setMine(r.checked_in_at ?? new Date().toISOString());
    if (typeof r.count === "number") setCount(r.count);
    setJustNow(true);
    setDialog("ask");
    try {
      navigator.vibrate?.(40);
    } catch {
      /* not supported */
    }
    setBusy(false);
    void refresh();
  };

  const countLine =
    phase === "after"
      ? `${count} ${count === 1 ? "alumnus" : "alumni"} attended`
      : `${count} ${count === 1 ? "alumnus" : "alumni"} here`;

  return (
    <div>
      {/* The live count */}
      <div className="flex items-end gap-4" aria-live="polite">
        <p className="font-display text-[clamp(3.5rem,14vw,6.5rem)] font-extrabold leading-[0.85] tracking-tight text-white tabular-nums">
          {count}
        </p>
        <p className="pb-1.5 text-white/85">
          <span className="flex items-center gap-2 label-mono text-white/70">
            {phase === "open" && (
              <span className="relative inline-flex h-2.5 w-2.5" aria-hidden="true">
                <span className="absolute inset-0 rounded-full bg-[#4ade80] motion-safe:animate-ping" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#4ade80]" />
              </span>
            )}
            {phase === "open" ? "Live" : phase === "before" ? "Opening soon" : "Final count"}
          </span>
          <span className="mt-1 block font-display text-xl leading-tight md:text-2xl">
            {phase === "after" ? (count === 1 ? "alumnus attended" : "alumni attended") : count === 1 ? "alumnus here" : "alumni here"}
          </span>
        </p>
        <span className="sr-only">{countLine}</span>
      </div>

      {/* The call to action, or where things stand */}
      <div ref={cta} id="checkin" className="mt-7 scroll-mt-24">
        {mine ? (
          <div className="sheet relative max-w-xl px-5 pb-5 pt-5 text-ink">
            <p>
              <span className={`stamp text-forest ${justNow ? "motion-safe:animate-[var(--animate-pin-pop)]" : ""}`}>
                <Icon name="check" className="h-3.5 w-3.5" /> Checked in
              </span>
            </p>
            <p className="mt-4 font-display text-2xl leading-tight md:text-3xl">
              You&rsquo;re checked in at {clockTime(mine)}.
            </p>
            <p className="serif-accent mt-1 text-[1.4rem] text-red">Welcome home.</p>
            <p className="mt-2 text-sm text-ink/75">Your card is on the wall below, so your batchmates can find you.</p>
            {userId && canCheckIn && (
              <button type="button" className="btn mt-4 min-h-12 w-full sm:w-auto" onClick={() => setDialog("pick")}>
                <Icon name="image" className="h-5 w-5" /> Post a photo
              </button>
            )}
          </div>
        ) : phase === "before" ? (
          <div className="inline-flex flex-col gap-1 rounded-box border border-white/25 bg-white/10 px-5 py-4 text-white">
            <span className="label-mono text-white/70">Not yet</span>
            <span className="font-display text-2xl">
              Check-in opens on {shortDay(opensAt)}
              {isMidnightIST(opensAt) ? "" : `, ${clockTime(opensAt)}`}
            </span>
          </div>
        ) : phase === "after" ? (
          <div className="inline-flex flex-col gap-1 rounded-box border border-white/25 bg-white/10 px-5 py-4 text-white">
            <span className="label-mono text-white/70">That&rsquo;s a wrap</span>
            <span className="font-display text-2xl">Check-in closed: {countLine}.</span>
          </div>
        ) : !signedIn ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href={loginHref}
              className={`btn btn-paper min-h-16 w-full px-8 text-lg sm:w-auto ${highlight ? "ring-4 ring-sky ring-offset-4 ring-offset-board motion-safe:animate-pulse" : ""}`}
            >
              Sign in to check in <Icon name="arrow" className="h-5 w-5" />
            </Link>
            <p className="text-sm text-white/70">New here? You can join in a minute and come straight back.</p>
          </div>
        ) : !canCheckIn ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href={onboardingHref} className="btn btn-paper min-h-16 w-full px-8 text-lg sm:w-auto">
              Finish signing up to check in <Icon name="arrow" className="h-5 w-5" />
            </Link>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={checkIn}
              disabled={busy}
              className={`btn btn-paper min-h-[4.5rem] w-full px-8 text-lg font-bold sm:w-auto sm:text-xl ${highlight ? "ring-4 ring-sky ring-offset-4 ring-offset-board motion-safe:animate-pulse" : ""}`}
            >
              <Icon name="pin" className="h-6 w-6 text-red" />
              {busy ? "Checking you in…" : "I’m here — mark my attendance"}
            </button>
            <p className="mt-3 text-sm text-white/70">One tap. Everyone signed in will see you on the wall.</p>
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 inline-block rounded-md bg-white px-3 py-2 text-sm font-semibold text-pin">
            {error}
          </p>
        )}
      </div>

      {/* The attendance wall */}
      <div className="mt-14">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-3xl leading-none text-white md:text-4xl">
            Who&rsquo;s <span className="serif-accent">here</span>
          </h2>
          {canSeeWall && people.length > 0 && (
            <span className="label-mono text-white/75">Newest first · updates live</span>
          )}
        </div>

        {!canSeeWall ? (
          <p className="mt-5 max-w-md text-white/75">
            {signedIn ? (
              <Link href={onboardingHref} className="font-semibold text-white underline underline-offset-4">Finish signing up</Link>
            ) : (
              <Link href={loginHref} className="font-semibold text-white underline underline-offset-4">Sign in</Link>
            )}{" "}
            to see which of your batchmates are on campus.
          </p>
        ) : people.length === 0 ? (
          <p className="serif-accent mt-6 text-[1.4rem] text-white/85">
            {phase === "after" ? "Nobody checked in this time." : "The wall is waiting for its first card. Be the one."}
          </p>
        ) : (
          <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {people.map((a) => {
              const line = attendeeLine(a);
              return (
                <li
                  key={a.member_id}
                  className={`sheet relative flex flex-col items-center px-3 pb-4 pt-5 text-center text-ink ${fresh.has(a.member_id) ? "motion-safe:animate-[var(--animate-rise)]" : ""}`}
                >
                  <Avatar name={a.full_name} src={a.avatar_url} size={64} />
                  <p className="mt-3 flex items-center justify-center gap-1 font-display text-[1.05rem] font-bold leading-tight [overflow-wrap:anywhere]">
                    <span>{a.full_name || "A member"}</span>
                    {a.verified && (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue text-white" title="Verified member">
                        <Icon name="check" className="h-3 w-3" />
                        <span className="sr-only">Verified</span>
                      </span>
                    )}
                  </p>
                  {line && <p className="mt-1 text-xs leading-snug text-ink/70">{line}</p>}
                  <p className="label-mono mt-2 text-[0.7rem] text-ink/70">{clockTime(a.checked_in_at).replace(" IST", "")}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Photos from the day */}
      {canSeeWall && (photos.length > 0 || (mine && canCheckIn)) && (
        <div className="mt-14">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-3xl leading-none text-white md:text-4xl">
              Photos from <span className="serif-accent">the day</span>
            </h2>
            {mine && canCheckIn && userId && (
              <button type="button" className="btn btn-paper btn-sm min-h-11" onClick={() => setDialog("pick")}>
                <Icon name="plus" className="h-4 w-4" /> Post a photo
              </button>
            )}
          </div>
          <div className="mt-6">
            {photos.length === 0 ? (
              <p className="text-white/80">No photos yet. Yours could be the first.</p>
            ) : (
              <PhotoWall photos={photos} userId={userId} supabase={supabase} onChanged={() => void refresh()} />
            )}
          </div>
        </div>
      )}

      {userId && (
        <PhotoDialog
          open={dialog !== null}
          mode={dialog ?? "pick"}
          onClose={() => setDialog(null)}
          onPosted={() => void refresh()}
          supabase={supabase}
          eventId={eventId}
          userId={userId}
        />
      )}
    </div>
  );
}
