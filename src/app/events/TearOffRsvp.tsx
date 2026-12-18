"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toggleRsvp } from "./actions";
import { said } from "@/lib/fail";
import Icon from "@/components/v2/Icon";

const TABS = 5;

/** "19 December" -> "19 Dec"; anything else -> "I'm in". Fits one line on a tab. */
function tabLabel(label: string): string {
  const m = /^(\d{1,2})\s+([A-Za-z]{3})/.exec(label.trim());
  return m ? `${m[1]} ${m[2][0].toUpperCase()}${m[2].slice(1, 3).toLowerCase()}` : "I\u2019m in";
}

/**
 * RSVP as the strip of tear-off tabs at the bottom of a noticeboard poster.
 * Tearing a tab off says "I am going"; every tab already missing is someone
 * who got there first. The count beside it is the real number of RSVPs.
 *
 * Always set in daytime colours (keep-day), so it reads the same on the
 * night theme. A plain "I'm coming" button sits under the tabs, so the
 * action never depends on reading the metaphor.
 */
export default function TearOffRsvp({
  eventId,
  initialGoing,
  count,
  canRsvp,
  signedIn,
  label,
  loginNext = "/events",
}: {
  eventId: string;
  initialGoing: boolean;
  count: number;
  canRsvp: boolean;
  signedIn: boolean;
  /** Written on each tab, e.g. the date. */
  label: string;
  /** Where sign-in should come back to. */
  loginNext?: string;
}) {
  const router = useRouter();
  const [going, setGoing] = useState(initialGoing);
  const [n, setN] = useState(count);
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const short = tabLabel(label);

  // Missing tabs stand for people going. One always stays for the next person.
  const torn = Math.min(n, going ? TABS : TABS - 1);
  const canTear = canRsvp && !going;

  const commit = (next: boolean) => {
    setError(null);
    setGoing(next);
    setN((v) => Math.max(0, v + (next ? 1 : -1)));
    start(async () => {
      try {
        await toggleRsvp(eventId);
        router.refresh();
      } catch (e) {
        setGoing(initialGoing);
        setN(count);
        setError(said(e) ?? "That RSVP did not go through.");
      }
    });
  };

  const tear = (el: HTMLElement | null | undefined) => {
    if (busy) return;
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The tab rips away and falls, then the RSVP is recorded.
    const fall = reduce
      ? null
      : el?.animate?.(
          [
            { transform: "translateY(0) rotate(0deg)", opacity: 1 },
            { transform: `translateY(18px) rotate(${Math.random() > 0.5 ? 9 : -9}deg)`, opacity: 1, offset: 0.35 },
            { transform: `translateY(120px) rotate(${Math.random() > 0.5 ? 38 : -38}deg)`, opacity: 0 },
          ],
          { duration: 620, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" }
        );
    if (fall) fall.finished.then(() => commit(true)).catch(() => commit(true));
    else commit(true);
  };

  const tearLast = () => {
    const tabs = strip.current?.querySelectorAll<HTMLElement>("[data-tab]");
    tear(tabs && tabs.length ? tabs[tabs.length - 1] : null);
  };

  return (
    <div className="keep-day bg-paper">
      <div className="px-5" aria-live="polite">
        <p className="font-display text-2xl font-bold leading-tight text-ink">
          {n === 0 && !going ? "Be the first to say you\u2019re coming" : `${n} going`}
        </p>
        {going && <p className="mt-1 text-sm font-semibold text-forest">You&rsquo;re on the list.</p>}
      </div>

      <div
        ref={strip}
        role="group"
        aria-label="RSVP tabs"
        className="mt-4 flex h-16 overflow-hidden border-t-2 border-dashed border-ink/60"
      >
        {Array.from({ length: TABS }, (_, i) => {
          // Tabs go missing from the right-hand end first.
          const gone = i >= TABS - torn;
          // A torn-off tab leaves a gap you can see the desk through.
          if (gone)
            return (
              <span
                key={i}
                aria-hidden="true"
                className="flex-1 border-l-2 border-dashed border-ink/60 bg-ivory-dim shadow-[inset_0_7px_6px_-5px_rgb(33_37_41/0.4)] first:border-l-0"
              />
            );
          const face = (
            <span className="whitespace-nowrap text-sm font-semibold tracking-[0.04em] text-ink/90">{short}</span>
          );
          const shape =
            "flex min-w-0 flex-1 items-center justify-center border-l-2 border-dashed border-ink/60 bg-paper first:border-l-0";
          return canTear ? (
            <button
              key={i}
              type="button"
              data-tab=""
              disabled={busy}
              onClick={(e) => tear(e.currentTarget)}
              aria-label="Tear off a tab: I'm coming"
              className={`${shape} origin-top cursor-pointer transition-colors hover:bg-lime focus-visible:relative focus-visible:z-10 focus-visible:bg-lime focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-blue`}
            >
              {face}
            </button>
          ) : (
            <span key={i} aria-hidden="true" className={shape}>
              {face}
            </span>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 px-5 pb-4 pt-3">
        {canTear && (
          <>
            <p aria-hidden="true" className="hand text-[1.3rem] leading-tight text-forest">
              tear a tab off to say you&rsquo;re coming
            </p>
            <button type="button" onClick={tearLast} disabled={busy} className="btn min-h-12 w-full">
              <Icon name="check" className="h-4 w-4" /> {busy ? "Saving…" : "I\u2019m coming"}
            </button>
          </>
        )}
        {going && (
          <button
            type="button"
            onClick={() => commit(false)}
            disabled={busy}
            className="min-h-11 self-start text-sm font-semibold text-ink underline underline-offset-4 hover:no-underline"
          >
            I can&rsquo;t make it: put my tab back
          </button>
        )}
        {!signedIn && (
          <Link
            href={`/login?next=${encodeURIComponent(loginNext)}`}
            className="btn btn-ghost min-h-12 w-full"
          >
            Sign in to say you&rsquo;re coming
          </Link>
        )}
        {signedIn && !canRsvp && (
          <p className="text-sm text-ink/80">Verified members can say they&rsquo;re coming.</p>
        )}
        {error && (
          <p role="alert" className="text-sm font-semibold text-pin">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
