import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { clockTime, dayDate } from "@/lib/format";
import type { AdminAttendee } from "@/lib/eventCheckin";

export const metadata: Metadata = {
  title: "Admin · Attendance: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

// Who checked in at an event. The admin layout has already checked the
// caller; admin_event_attendance() checks again in the database.
export default async function AttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select("id, title, event_date")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string; event_date: string }>();
  if (!event) notFound();

  const { data, error } = await supabase.rpc("admin_event_attendance", { p_event: id });
  const rows = (Array.isArray(data) ? data : []) as AdminAttendee[];

  return (
    <>
      <Link href="/admin/events" className="text-sm font-semibold text-ink/70 underline underline-offset-4 hover:text-ink">
        ← Events
      </Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-mono text-accent">Attendance</p>
          <h1 className="mt-2 font-display text-[clamp(1.8rem,4vw,2.6rem)] leading-[1.02] tracking-tight text-ink">{event.title}</h1>
          <p className="mt-1 text-sm text-ink/70">{dayDate(event.event_date)}</p>
        </div>
        <div className="flex items-center gap-4">
          <p className="text-right">
            <span className="block font-display text-4xl font-extrabold leading-none">{rows.length}</span>
            <span className="label-mono text-ink/60">checked in</span>
          </p>
          <a href={`/admin/events/${id}/attendance/csv`} className="btn btn-sm" download>
            Download CSV
          </a>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-8 text-sm text-pin">
          Could not load attendance: {error.message}. Has migration 0052 been applied?
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-gold/40 px-6 py-12 text-center text-ink/70">Nobody has checked in yet.</p>
      ) : (
        <div className="mt-8 overflow-x-auto rounded-box border border-ink/10">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-ivory-dim text-ink/70">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Batch</th>
                <th className="px-4 py-3 font-semibold">Branch</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {rows.map((r, i) => (
                <tr key={r.member_id}>
                  <td className="px-4 py-2.5 text-ink/50">{i + 1}</td>
                  <td className="px-4 py-2.5 font-semibold">
                    <Link href={`/p/${r.member_id}`} className="hover:underline">{r.full_name || "—"}</Link>
                  </td>
                  <td className="px-4 py-2.5">{r.email || "—"}</td>
                  <td className="px-4 py-2.5">{r.graduation_year ?? "—"}</td>
                  <td className="px-4 py-2.5">{r.branch || "—"}</td>
                  <td className="px-4 py-2.5">{r.verification_status || "—"}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">{clockTime(r.checked_in_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
