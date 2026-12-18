"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { batchSummary, type AdminAttendee } from "@/lib/eventCheckin";

const POLL_MS = 10_000;

/** Full screen, high contrast, readable from the back of a hall. */
export default function LiveBoard({ eventId, title }: { eventId: string; title: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<AdminAttendee[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.rpc("admin_event_attendance", { p_event: eventId });
    if (err) {
      setError(err.message);
      return;
    }
    setError(null);
    setRows(Array.isArray(data) ? (data as AdminAttendee[]) : []);
  }, [supabase, eventId]);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [load]);

  const list = rows ?? [];
  const batches = batchSummary(list).filter((b) => b.year !== null).slice(0, 24);
  const latest = list.slice(-8).reverse();

  return (
    <div className="keep-dark fixed inset-0 z-[80] overflow-y-auto bg-brand-ink text-white">
      <div className="mx-auto flex min-h-full max-w-[1600px] flex-col px-6 py-6 md:px-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xl font-semibold text-white/85">{title}</p>
          <Link href={`/admin/events/${eventId}/attendance`} className="inline-flex min-h-11 items-center text-sm font-semibold text-white underline underline-offset-4">
            Exit
          </Link>
        </div>

        {error && <p role="alert" className="mt-6 rounded-md bg-white px-4 py-3 font-semibold text-[#c8312c]">{error}</p>}

        <div className="mt-6 grid flex-1 gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div>
            <p className="font-display text-[clamp(7rem,20vw,16rem)] font-extrabold leading-[0.8] tracking-tight tabular-nums" aria-live="polite">
              {rows === null ? "…" : list.length}
            </p>
            <p className="mt-4 font-display text-[clamp(2rem,4vw,3.5rem)] leading-none">
              {list.length === 1 ? "person is here" : "people are here"}
            </p>
            {latest.length > 0 && (
              <div className="mt-10">
                <p className="text-lg font-semibold text-white/80">Just arrived</p>
                <ul className="mt-3 flex flex-col gap-2">
                  {latest.map((r) => (
                    <li key={r.member_id} className="text-[clamp(1.25rem,2vw,1.75rem)] leading-snug">
                      <span className="font-semibold">{r.full_name || "A member"}</span>
                      {r.graduation_year ? <span className="text-white/80"> · {r.graduation_year}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div>
            <p className="text-lg font-semibold text-white/80">By batch</p>
            {batches.length === 0 ? (
              <p className="mt-4 text-2xl text-white/85">The first batches will show up here.</p>
            ) : (
              <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-6">
                {batches.map((b) => (
                  <li key={b.year} className="keep-day rounded-box bg-white px-3 py-4 text-center text-[#212529]">
                    <span className="block font-display text-[clamp(1.5rem,2.4vw,2.25rem)] font-bold leading-none">{b.year}</span>
                    <span className="mt-2 block text-lg font-semibold">{b.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
