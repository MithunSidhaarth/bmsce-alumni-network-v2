"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { QrImage } from "../../../QrStudio";
import { setCheckinPin } from "../../../attendanceActions";

type Display = { code: string; step_ends_at: string; valid_until: string; server_now: string; pin_set: boolean };

/**
 * The rotating venue code. Asks the database for the current code a moment
 * after each 30-second step ends, and shows it as a QR code to
 * /e/<slug>?c=CODE with the code in large type for people who type it.
 */
export default function VenueScreen({
  eventId,
  title,
  slug,
  requiresCode,
}: {
  eventId: string;
  title: string;
  slug: string | null;
  requiresCode: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [display, setDisplay] = useState<Display | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [skew, setSkew] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [origin, setOrigin] = useState("https://bmscealumni.org");

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = useCallback(async () => {
    const [{ data, error: err }, { data: n }] = await Promise.all([
      supabase.rpc("event_checkin_display_code", { p_event: eventId }),
      supabase.rpc("event_checkin_count", { p_event: eventId }),
    ]);
    if (typeof n === "number") setCount(n);
    if (err || !data) {
      setError(
        /does not exist|PGRST202/i.test(`${err?.message ?? ""} ${err?.code ?? ""}`)
          ? "The venue code needs migration 0059."
          : err?.message ?? "Could not get a code."
      );
      return;
    }
    const d = data as Display;
    setSkew(new Date(d.server_now).getTime() - Date.now());
    setDisplay(d);
    setError(null);
  }, [supabase, eventId]);

  // Fetch now, then just after each step ends (and every 10 s as a backstop).
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!display) return;
    const wait = new Date(display.step_ends_at).getTime() - (Date.now() + skew) + 400;
    const t = window.setTimeout(() => void load(), Math.max(500, wait));
    return () => window.clearTimeout(t);
  }, [display, skew, load]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Keep the screen awake while this page is open.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const get = () => {
      if (document.visibilityState === "visible" && nav.wakeLock) {
        nav.wakeLock
          .request("screen")
          .then((l) => {
            lock = l;
          })
          .catch(() => undefined);
      }
    };
    get();
    document.addEventListener("visibilitychange", get);
    return () => {
      document.removeEventListener("visibilitychange", get);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  const url = display && slug ? `${origin}/e/${slug}?c=${display.code}` : null;
  const left = display ? Math.max(0, Math.ceil((new Date(display.step_ends_at).getTime() - (now + skew)) / 1000)) : 0;

  return (
    <div className="keep-dark fixed inset-0 z-[80] overflow-y-auto bg-brand-ink text-white">
      <div className="mx-auto flex min-h-full max-w-6xl flex-col px-5 py-6 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href={`/admin/events/${eventId}/attendance`} className="inline-flex min-h-11 items-center text-sm font-semibold text-white underline underline-offset-4">
            ← Back to attendance
          </Link>
          {count !== null && <p className="text-lg font-semibold text-white">{count} here so far</p>}
        </div>

        <div className="grid flex-1 items-center gap-10 py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <p className="text-lg font-semibold text-white/85">{title}</p>
            <h1 className="mt-3 font-display text-[clamp(2.6rem,7vw,5.5rem)] font-extrabold leading-[0.95] tracking-tight">
              Scan to mark your attendance
            </h1>
            <p className="mt-5 max-w-lg text-xl leading-relaxed text-white/85">
              Point your phone camera at the code. Or open <span className="font-semibold text-white">{origin.replace(/^https?:\/\//, "")}/e/{slug ?? "…"}</span> and type the code below.
            </p>
            {display && (
              <p className="mt-8">
                <span className="block text-base font-semibold text-white/80">Code</span>
                <span className="mt-1 block font-mono text-[clamp(3.5rem,10vw,7rem)] font-bold leading-none tracking-[0.18em] text-white">
                  {display.code}
                </span>
                <span className="mt-3 block text-base text-white/80" aria-live="off">
                  Changes in {left}s · each code works for 3 minutes
                </span>
              </p>
            )}
          </div>

          <div className="flex justify-center">
            {!slug ? (
              <p className="max-w-sm rounded-box bg-white p-6 text-lg font-semibold text-[#c8312c]">
                This event has no short link. Add one in Edit event first.
              </p>
            ) : error ? (
              <p role="alert" className="max-w-sm rounded-box bg-white p-6 text-lg font-semibold text-[#c8312c]">{error}</p>
            ) : url ? (
              <div className="keep-day w-full max-w-[30rem] rounded-box bg-white p-5 shadow-[var(--shadow-lift)]">
                <QrImage key={url} url={url} className="aspect-square w-full [&_svg]:h-full [&_svg]:w-full" />
              </div>
            ) : (
              <p className="text-lg text-white/85">Getting the code…</p>
            )}
          </div>
        </div>

        <details className="keep-day mb-4 rounded-box bg-white p-4 text-[#212529]">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">
            Fallback PIN and settings {display?.pin_set ? "(a PIN is set for today)" : ""}
          </summary>
          <p className="mt-2 text-sm">
            {requiresCode
              ? "This event only accepts attendance with a venue code or today's PIN."
              : "Attendance without a code is still accepted (marked Self-reported). Turn on \u201cRequire the venue code\u201d in Edit event to change that."}
          </p>
          <p className="mt-2 text-sm">
            If the screen goes down, set a PIN (4 to 12 letters or numbers) and announce it from the stage. It works today only. Only a fingerprint of it is stored, so write it down.
          </p>
          <AdminForm action={setCheckinPin} hidden={{ event: eventId }} className="mt-3 flex flex-wrap items-end gap-2">
            <label className="min-w-[10rem] flex-1">
              <span className="block text-sm font-semibold">Today&rsquo;s PIN</span>
              <input name="pin" className="field mt-1 font-mono uppercase" maxLength={12} autoComplete="off" placeholder="Leave empty to clear" />
            </label>
            <Submit className="btn btn-sm min-h-11">Save PIN</Submit>
          </AdminForm>
        </details>
      </div>
    </div>
  );
}
