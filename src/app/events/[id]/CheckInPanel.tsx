"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Avatar from "@/components/v2/Avatar";
import Icon from "@/components/v2/Icon";
import { clockTime } from "@/lib/format";
import { attendeeLine, friendlyError, PHOTO_COLUMNS, type Attendee, type EventPhoto } from "@/lib/eventCheckin";
import { PhotoDialog, PhotoWall } from "./EventPhotos";

const POLL_MS = 15_000;
const POLL_BEFORE_MS = 60_000;
/** Every Nth poll reloads everything, to drop removed check-ins and photos. */
const FULL_EVERY = 8;

function shortDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
}
function isMidnightIST(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false }) === "00:00";
}
function mergeById<T>(fresh: T[], old: T[], key: (x: T) => string): T[] {
  const seen = new Set(fresh.map(key));
  return fresh.concat(old.filter((x) => !seen.has(key(x))));
}

export type CheckInBlock = "suspended" | "onboarding" | null;

/**
 * "I'm here": the check-in button, the live count and the attendance wall of
 * an event's day. Runs on the board (dark ground) of the event page.
 *
 * While check-in is open, the count and the wall refresh every 15 seconds
 * while the tab is visible, fetching only rows newer than the last ones it
 * has (and everything every few rounds). Before opening only the count is
 * polled, once a minute; after closing nothing is.
 */
export default function CheckInPanel({
  eventId,
  opensAt,
  closesAt,
  initialCount,
  initialMine,
  initialAttendees,
  initialPhotos,
  initialPosted = 0,
  userId,
  serverNow,
  signedIn,
  canCheckIn,
  canSeeWall,
  block = null,
  loginHref,
  onboardingHref,
  highlight,
  code = null,
  requiresCode = false,
  photosNeedApproval = false,
  myYear = null,
}: {
  eventId: string;
  opensAt: string;
  closesAt: string;
  initialCount: number;
  initialMine: string | null;
  initialAttendees: Attendee[];
  initialPhotos: EventPhoto[];
  /** Photos this member already posted for the event (hidden ones too). */
  initialPosted?: number;
  /** The signed-in member, or null. */
  userId: string | null;
  serverNow: number;
  signedIn: boolean;
  /** Signed in, onboarded, not suspended or banned. */
  canCheckIn: boolean;
  canSeeWall: boolean;
  /** Why a signed-in member cannot check in. */
  block?: CheckInBlock;
  loginHref: string;
  onboardingHref: string;
  /** Arrived from the QR (?checkin=1): bring the button into view. */
  highlight: boolean;
  /** The venue code from the screen's QR (?c=), if any. */
  code?: string | null;
  /** The event only accepts check-ins with a venue code. */
  requiresCode?: boolean;
  photosNeedApproval?: boolean;
  /** The viewer's graduation year, for "N from your batch here". */
  myYear?: number | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [now, setNow] = useState(serverNow);
  const [count, setCount] = useState(initialCount);
  const [mine, setMine] = useState<string | null>(initialMine);
  const [people, setPeople] = useState<Attendee[]>(initialAttendees);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [justNow, setJustNow] = useState(false);
  const [photos, setPhotos] = useState<EventPhoto[]>(initialPhotos);
  const [posted, setPosted] = useState(initialPosted);
  const [dialog, setDialog] = useState<null | "ask" | "pick">(null);
  const [needCode, setNeedCode] = useState(requiresCode && !code);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [year, setYear] = useState("");
  const [branch, setBranch] = useState("");
  const cta = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string>>(new Set(initialAttendees.map((a) => a.member_id)));
  const round = useRef(0);
  const peopleRef = useRef(people);
  const photosRef = useRef(photos);
  useEffect(() => {
    peopleRef.current = people;
  }, [people]);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const opens = new Date(opensAt).getTime();
  const closes = new Date(closesAt).getTime();
  const phase: "before" | "open" | "after" = now < opens ? "before" : now >= closes ? "after" : "open";

  const loadPeople = useCallback(
    async (full: boolean) => {
      const newest = peopleRef.current[0]?.checked_in_at ?? null;
      if (!full && newest) {
        // The RPC filters checked_in_at strictly > p_since, so a check-in sharing
        // the exact newest timestamp would be skipped until the next full reload.
        // Back the window off 1s; mergeById de-dupes the boundary rows we re-fetch.
        const since = new Date(new Date(newest).getTime() - 1000).toISOString();
        const { data, error: err } = await supabase.rpc("event_attendance", {
          p_event: eventId,
          p_limit: 200,
          p_since: since,
        });
        // Before migration 0059 there is no p_since: fall back to a full load.
        if (!err) return { rows: (Array.isArray(data) ? data : []) as Attendee[], full: false };
      }
      const { data } = await supabase.rpc("event_attendance", { p_event: eventId, p_limit: 1000 });
      return Array.isArray(data) ? { rows: data as Attendee[], full: true } : null;
    },
    [supabase, eventId]
  );

  const loadPhotos = useCallback(
    async (full: boolean) => {
      let query = supabase
        .from("gallery_photos")
        .select(PHOTO_COLUMNS)
        .eq("event_id", eventId)
        .eq("source", "member")
        .eq("hidden", false);
      const newest = photosRef.current[0]?.uploaded_at;
      if (!full && newest) query = query.gt("uploaded_at", newest);
      const { data } = await query.order("uploaded_at", { ascending: false }).limit(60);
      return Array.isArray(data) ? (data as EventPhoto[]) : null;
    },
    [supabase, eventId]
  );

  const refresh = useCallback(
    async (forceFull = false) => {
      setNow(Date.now());
      round.current += 1;
      const full = forceFull || round.current % FULL_EVERY === 0;
      if (canSeeWall) {
        const [list, pics, { data: n }] = await Promise.all([
          loadPeople(full),
          loadPhotos(full),
          supabase.rpc("event_checkin_count", { p_event: eventId }),
        ]);
        if (pics) setPhotos((old) => (full ? pics : mergeById(pics, old, (p) => p.id).slice(0, 120)));
        if (list) {
          const added = list.rows.filter((a) => !known.current.has(a.member_id)).map((a) => a.member_id);
          added.forEach((id) => known.current.add(id));
          if (added.length) setFresh(new Set(added));
          setPeople((old) => (list.full ? list.rows : mergeById(list.rows, old, (a) => a.member_id)));
        }
        if (typeof n === "number") setCount(n);
      } else {
        const { data: n } = await supabase.rpc("event_checkin_count", { p_event: eventId });
        if (typeof n === "number") setCount(n);
      }
    },
    [supabase, eventId, canSeeWall, loadPeople, loadPhotos]
  );

  // Live: poll while the page is visible, and at once when it comes back.
  useEffect(() => {
    if (phase === "after") return;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (phase === "before") {
        setNow(Date.now());
        void supabase.rpc("event_checkin_count", { p_event: eventId }).then(({ data: n }) => {
          if (typeof n === "number") setCount(n);
        });
      } else void refresh();
    };
    const timer = window.setInterval(tick, phase === "before" ? POLL_BEFORE_MS : POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, phase, supabase, eventId]);

  // Flip from "before" to "open" (and "open" to "after") on time, without a reload.
  useEffect(() => {
    const next = phase === "before" ? opens : phase === "open" ? closes : null;
    if (next === null) return;
    const wait = next - Date.now();
    if (wait > 6 * 3600 * 1000) return;
    const t = window.setTimeout(() => setNow(Date.now()), Math.max(0, wait) + 500);
    return () => window.clearTimeout(t);
  }, [phase, opens, closes]);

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

  const checkIn = async (withCode?: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    const useCode = (withCode ?? code ?? "").trim();
    const { data, error: err } = await supabase.rpc(
      "event_check_in",
      useCode ? { p_event: eventId, p_code: useCode } : { p_event: eventId }
    );
    if (err) {
      const hint = (err as { hint?: string }).hint;
      if (hint === "code_required" || hint === "code_invalid") setNeedCode(true);
      setError(friendlyError(err));
      setBusy(false);
      return;
    }
    const r = (data ?? {}) as { checked_in_at?: string; count?: number; code_tried?: boolean; code_ok?: boolean };
    setMine(r.checked_in_at ?? new Date().toISOString());
    if (typeof r.count === "number") setCount(r.count);
    if (r.code_tried && r.code_ok === false) {
      setNote("Your attendance is marked. The venue code had expired, so scan the screen at the entrance again to confirm you're on campus.");
    }
    setNeedCode(false);
    setJustNow(true);
    setDialog("ask");
    try {
      navigator.vibrate?.(40);
    } catch {
      /* not supported */
    }
    setBusy(false);
    void refresh(true);
  };

  // ---- The wall's filters ---------------------------------------------------
  const years = useMemo(
    () => Array.from(new Set(people.map((a) => a.graduation_year).filter((y): y is number => typeof y === "number"))).sort((a, b) => b - a),
    [people]
  );
  const branches = useMemo(
    () => Array.from(new Set(people.map((a) => (a.branch ?? "").trim()).filter(Boolean))).sort(),
    [people]
  );
  const myBatch = myYear ? people.filter((a) => a.graduation_year === myYear && a.member_id !== userId).length : 0;
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return people.filter(
      (a) =>
        (!needle || (a.full_name ?? "").toLowerCase().includes(needle)) &&
        (!year || String(a.graduation_year ?? "") === year) &&
        (!branch || (a.branch ?? "").trim() === branch)
    );
  }, [people, q, year, branch]);
  const filtering = Boolean(q.trim() || year || branch);

  const noun = count === 1 ? "person" : "people";
  const countLine = phase === "after" ? `${count} ${noun} attended` : `${count} ${noun} here`;

  const codeForm = (
    <form
      className="mt-4 flex max-w-md flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (typed.trim()) void checkIn(typed);
      }}
    >
      <label className="flex-1">
        <span className="block text-sm font-semibold text-white">Code on the venue screen</span>
        <input
          className="field mt-1.5 font-mono text-lg uppercase tracking-[0.2em]"
          value={typed}
          onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12))}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="ABC123"
          aria-describedby="code-help"
        />
      </label>
      <button type="submit" className="btn btn-paper min-h-12" disabled={busy || !typed.trim()}>
        {busy ? "Marking…" : "Mark attendance"}
      </button>
      <p id="code-help" className="text-sm text-white/80 sm:sr-only">
        Scan the QR on the screen at the entrance, or type the code under it.
      </p>
    </form>
  );

  return (
    <div>
      {/* The live count */}
      <div className="flex items-end gap-4" aria-live="polite">
        <p className="font-display text-[clamp(3.5rem,14vw,6.5rem)] font-extrabold leading-[0.85] tracking-tight text-white tabular-nums">
          {count}
        </p>
        <p className="pb-1.5 text-white/85">
          <span className="flex items-center gap-2 text-sm font-semibold text-white/80">
            {phase === "open" && (
              <span className="relative inline-flex h-2.5 w-2.5" aria-hidden="true">
                <span className="absolute inset-0 rounded-full bg-[#4ade80] motion-safe:animate-ping" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#4ade80]" />
              </span>
            )}
            {phase === "open" ? "Live" : phase === "before" ? "Opening soon" : "Final count"}
          </span>
          <span className="mt-1 block font-display text-xl leading-tight md:text-2xl">
            {phase === "after" ? `${noun} attended` : `${noun} here`}
          </span>
        </p>
        <span className="sr-only">{countLine}</span>
      </div>
      {canSeeWall && myYear && myBatch > 0 && (
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold text-white">
          <Icon name="people" className="h-4 w-4" />
          {myBatch} from your batch ({myYear}) {phase === "after" ? "came" : "here"}
        </p>
      )}

      {/* The call to action, or where things stand */}
      <div ref={cta} id="checkin" className="mt-7 scroll-mt-24">
        {mine ? (
          <div className="sheet relative max-w-xl px-5 pb-5 pt-5 text-ink">
            <p>
              <span className={`stamp text-forest ${justNow ? "motion-safe:animate-[var(--animate-pin-pop)]" : ""}`}>
                <Icon name="check" className="h-3.5 w-3.5" /> Attendance marked
              </span>
            </p>
            <p className="mt-4 font-display text-2xl leading-tight md:text-3xl">
              You&rsquo;ve marked your attendance: {clockTime(mine)}.
            </p>
            <p className="serif-accent mt-1 text-[1.4rem] text-red">Welcome home.</p>
            <p className="mt-2 text-sm text-ink/75">Your card is on the wall below, so your batchmates can find you.</p>
            {note && <p className="mt-2 text-sm font-semibold text-ink">{note}</p>}
            {userId && canCheckIn && (
              <button
                type="button"
                className="btn mt-4 min-h-12 w-full sm:w-auto"
                onClick={() => setDialog("pick")}
                disabled={posted >= 10}
              >
                <Icon name="image" className="h-5 w-5" /> {posted >= 10 ? "10 of 10 photos posted" : "Post a photo"}
              </button>
            )}
          </div>
        ) : phase === "before" ? (
          <div className="inline-flex flex-col gap-1 rounded-box border border-white/25 bg-white/10 px-5 py-4 text-white">
            <span className="text-sm font-semibold text-white/80">Not yet</span>
            <span className="font-display text-2xl">
              Attendance opens on {shortDay(opensAt)}
              {isMidnightIST(opensAt) ? "" : `, ${clockTime(opensAt)}`}
            </span>
            {!signedIn && (
              <Link href={loginHref} className="mt-2 text-sm font-semibold text-white underline underline-offset-4">
                Sign in now, so you can mark your attendance at the gate
              </Link>
            )}
          </div>
        ) : phase === "after" ? (
          <div className="inline-flex flex-col gap-1 rounded-box border border-white/25 bg-white/10 px-5 py-4 text-white">
            <span className="text-sm font-semibold text-white/80">That&rsquo;s a wrap</span>
            <span className="font-display text-2xl">Attendance closed: {countLine}.</span>
          </div>
        ) : !signedIn ? (
          <div className="flex flex-col gap-3">
            <Link
              href={loginHref}
              className={`btn btn-paper min-h-16 w-full px-8 text-lg sm:w-auto sm:self-start ${highlight ? "ring-4 ring-sky ring-offset-4 ring-offset-board motion-safe:animate-pulse" : ""}`}
            >
              Sign in to mark your attendance <Icon name="arrow" className="h-5 w-5" />
            </Link>
            <p className="text-sm text-white/85">
              First time here?{" "}
              <Link
                href={loginHref.replace(/^\/login/, "/join")}
                className="font-semibold text-white underline underline-offset-4"
              >
                Join in a minute
              </Link>{" "}
              and you&rsquo;ll come straight back here.
            </p>
          </div>
        ) : block === "suspended" ? (
          <div className="inline-flex max-w-xl flex-col gap-1 rounded-box border border-white/25 bg-white/10 px-5 py-4 text-white">
            <span className="font-display text-xl">Your account can&rsquo;t mark attendance right now.</span>
            <span className="text-sm text-white/85">
              The admins have paused it. Ask at the registration desk and they&rsquo;ll mark you in.
            </span>
          </div>
        ) : !canCheckIn ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href={onboardingHref} className="btn btn-paper min-h-16 w-full px-8 text-lg sm:w-auto">
              Add your name and batch to mark your attendance <Icon name="arrow" className="h-5 w-5" />
            </Link>
          </div>
        ) : needCode ? (
          <div>
            <p className="font-display text-2xl text-white">Scan the screen at the entrance to mark your attendance.</p>
            {codeForm}
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => void checkIn()}
              disabled={busy}
              className={`btn btn-paper min-h-[4.5rem] w-full px-8 text-lg font-bold sm:w-auto sm:text-xl ${highlight ? "ring-4 ring-sky ring-offset-4 ring-offset-board motion-safe:animate-pulse" : ""}`}
            >
              <Icon name="pin" className="h-6 w-6 text-red" />
              {busy ? "Marking your attendance…" : "Mark my attendance"}
            </button>
            <p className="mt-3 text-sm text-white/80">One tap to say you&rsquo;re here. Members who are signed in will see you on the wall.</p>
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
            <span className="text-sm font-semibold text-white/80">Newest first · updates live</span>
          )}
        </div>

        {!canSeeWall ? (
          <p className="mt-5 max-w-md text-white/85">
            {signedIn ? (
              <Link href={onboardingHref} className="font-semibold text-white underline underline-offset-4">Finish signing up</Link>
            ) : (
              <Link href={loginHref} className="font-semibold text-white underline underline-offset-4">Sign in</Link>
            )}{" "}
            to see which of your batchmates are on campus.
          </p>
        ) : people.length === 0 ? (
          <p className="serif-accent mt-6 text-[1.4rem] text-white/85">
            {phase === "after" ? "Nobody marked their attendance this time." : "The wall is waiting for its first card. Be the one."}
          </p>
        ) : (
          <>
            {people.length > 6 && (
              <div className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_12rem]">
                <label>
                  <span className="sr-only">Find someone by name</span>
                  <input
                    className="field"
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Find someone by name"
                  />
                </label>
                <label>
                  <span className="sr-only">Batch</span>
                  <select className="field" value={year} onChange={(e) => setYear(e.target.value)}>
                    <option value="">All batches</option>
                    {years.map((y) => (
                      <option key={y} value={String(y)}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="sr-only">Branch</span>
                  <select className="field" value={branch} onChange={(e) => setBranch(e.target.value)}>
                    <option value="">All branches</option>
                    {branches.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {filtering && (
              <p className="mt-3 text-sm text-white/85" aria-live="polite">
                {filtered.length} of {people.length} shown.{" "}
                <button
                  type="button"
                  className="font-semibold text-white underline underline-offset-4"
                  onClick={() => {
                    setQ("");
                    setYear("");
                    setBranch("");
                  }}
                >
                  Clear filters
                </button>
              </p>
            )}
            {filtered.length === 0 ? (
              <p className="mt-6 text-white/85">Nobody matches yet. They may not have marked their attendance.</p>
            ) : (
              <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                {filtered.map((a) => {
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
                      {line && <p className="mt-1 text-xs leading-snug text-ink/75">{line}</p>}
                      <p className="mt-2 text-xs font-semibold text-ink/75">{clockTime(a.checked_in_at).replace(" IST", "")}</p>
                    </li>
                  );
                })}
              </ul>
            )}
            {count > people.length && (
              <p className="mt-4 text-sm text-white/80">Some people prefer not to be listed.</p>
            )}
          </>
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
              <button
                type="button"
                className="btn btn-paper btn-sm min-h-11"
                onClick={() => setDialog("pick")}
                disabled={posted >= 10}
              >
                <Icon name="plus" className="h-4 w-4" /> {posted >= 10 ? "10 of 10 posted" : "Post a photo"}
              </button>
            )}
          </div>
          <div className="mt-6">
            {photos.length === 0 ? (
              <p className="text-white/85">No photos yet. Yours could be the first.</p>
            ) : (
              <PhotoWall photos={photos} userId={userId} supabase={supabase} onChanged={() => {
                setPosted((n) => Math.max(0, n - 1));
                void refresh(true);
              }} />
            )}
          </div>
          {photos.length >= 60 && (
            <p className="mt-4">
              <Link href="/gallery" className="text-sm font-semibold text-white underline underline-offset-4">
                See all in the Gallery
              </Link>
            </p>
          )}
        </div>
      )}

      {userId && (
        <PhotoDialog
          open={dialog !== null}
          mode={dialog ?? "pick"}
          onClose={() => setDialog(null)}
          onPosted={() => {
            setPosted((n) => n + 1);
            void refresh(true);
          }}
          supabase={supabase}
          eventId={eventId}
          userId={userId}
          posted={posted}
          needsApproval={photosNeedApproval}
        />
      )}
    </div>
  );
}
