import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/audit";
import { toCsv } from "@/lib/csv";
import { searchMembers } from "../search";

export const dynamic = "force-dynamic";

// The members list as filtered on /admin/members, as a spreadsheet (up to
// 5,000 rows). Admins only: admin_members_search refuses everyone else.
// Downloads are recorded in Activity, since the file holds email addresses.
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in first", { status: 401 });

  const sp = new URL(request.url).searchParams;
  const filters = {
    q: sp.get("q") ?? undefined,
    type: sp.get("type") ?? undefined,
    status: sp.get("status") ?? undefined,
    batch: sp.get("batch") ?? undefined,
    chapter: sp.get("chapter") ?? undefined,
  };
  const { rows, error } = await searchMembers(supabase, filters, 0, 5000);
  if (error) return new NextResponse("Not authorised", { status: 403 });

  await logAdminAction(supabase, "member.export_csv", null, { rows: rows.length, ...filters });

  const ist = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "";
  const status = (r: (typeof rows)[number]) =>
    r.banned_at ? "banned" : r.suspended_at ? "suspended" : r.verification_status === "unverified" ? "pending" : r.verification_status;
  const body = toCsv(
    ["Name", "Email", "USN", "Membership", "Class", "Branch", "City", "Company", "Role or title", "Status", "Role", "Joined (IST)", "Last seen (IST)"],
    rows.map((r) => [
      r.full_name,
      r.email,
      r.usn,
      r.user_type,
      r.graduation_year,
      r.branch,
      r.current_city,
      r.company,
      r.job_title,
      status(r),
      r.role === "admin" ? "admin" : r.verifier ? "verifier" : "member",
      ist(r.created_at),
      ist(r.last_seen_at),
    ])
  );
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="members-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
