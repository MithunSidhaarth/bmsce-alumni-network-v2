import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sourceLabel, type AdminAttendee } from "@/lib/eventCheckin";

export const dynamic = "force-dynamic";

// A cell that a spreadsheet will not run as a formula.
function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Admins only: admin_event_attendance() refuses everyone else.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in first", { status: 401 });

  const { data, error } = await supabase.rpc("admin_event_attendance", { p_event: id });
  if (error) return new NextResponse("Not authorised", { status: 403 });
  const rows = (Array.isArray(data) ? data : []) as AdminAttendee[];

  const ist = (iso: string) =>
    new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const lines = [
    ["Name", "Email", "Batch", "Branch", "Member type", "Verification", "How (Venue code / Desk / Self-reported)", "Checked in (IST)"].join(","),
    ...rows.map((r) =>
      [r.full_name, r.email, r.graduation_year, r.branch, r.user_type, r.verification_status, sourceLabel(r.source), ist(r.checked_in_at)]
        .map(cell)
        .join(",")
    ),
  ];

  return new NextResponse("\uFEFF" + lines.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="attendance-${id.slice(0, 8)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
