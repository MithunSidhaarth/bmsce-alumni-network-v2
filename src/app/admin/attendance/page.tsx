import type { Metadata } from "next";
import Link from "next/link";
import { AdminHeader, Empty, table } from "@/components/v2/admin/ui";
import { requireStaff } from "@/lib/staff";
import { shortDate } from "@/lib/format";

export const metadata: Metadata = { title: "Event attendance · Admin" };
export const dynamic = "force-dynamic";

// The way in to event attendance for verifiers (0062), who cannot open the
// events editor. Admins can use it too.
export default async function AttendanceIndex() {
  const { supabase } = await requireStaff("/admin/attendance");
  const { data } = await supabase
    .from("events")
    .select("id, title, event_date, location, checkin_enabled")
    .order("event_date", { ascending: false })
    .limit(30);
  const rows = (data ?? []) as { id: string; title: string; event_date: string; location: string | null; checkin_enabled: boolean | null }[];

  return (
    <>
      <AdminHeader title="Event attendance" lead="Who checked in at each event. Pick an event to see the list or download it." />
      {rows.length === 0 ? (
        <Empty>No events yet.</Empty>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Event</th>
                <th className={table.th}>Date</th>
                <th className={table.th}>Check-in</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td className={table.td}>
                    <Link href={`/admin/events/${e.id}/attendance`} className="font-semibold underline">
                      {e.title}
                    </Link>
                    {e.location && <p className="text-xs text-ink/70">{e.location}</p>}
                  </td>
                  <td className={table.td}>{shortDate(e.event_date)}</td>
                  <td className={table.td}>{e.checkin_enabled ? "On" : "Off"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
