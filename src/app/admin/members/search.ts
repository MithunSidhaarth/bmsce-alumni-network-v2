import type { SupabaseClient } from "@supabase/supabase-js";

// The members list and its CSV export share one filter, run in the database by
// admin_members_search (0062): name, company, email or USN, plus membership,
// status, class and chapter. Nothing typed is spliced into a PostgREST filter.

export type MemberFilters = { q?: string; type?: string; status?: string; batch?: string; chapter?: string };

export type MemberRow = {
  id: string;
  full_name: string | null;
  user_type: string;
  role: string;
  verification_status: string;
  graduation_year: number | null;
  branch: string | null;
  current_city: string | null;
  company: string | null;
  job_title: string | null;
  suspended_at: string | null;
  suspended_reason: string | null;
  banned_at: string | null;
  created_at: string;
  last_seen_at: string | null;
  email: string | null;
  usn: string | null;
  verifier: boolean;
  total: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MEMBER_STATUSES = ["invited", "verified", "unverified", "rejected", "suspended", "banned", "admin", "verifier"];

export async function searchMembers(supabase: SupabaseClient, f: MemberFilters, offset: number, limit: number) {
  const { data, error } = await supabase.rpc("admin_members_search", {
    p_q: (f.q ?? "").trim().slice(0, 80) || null,
    p_type: f.type === "student" || f.type === "alumni" ? f.type : null,
    p_status: MEMBER_STATUSES.includes(f.status ?? "") ? f.status : null,
    p_batch: /^(19|20)\d\d$/.test(f.batch ?? "") ? Number(f.batch) : null,
    p_chapter: f.chapter && UUID.test(f.chapter) ? f.chapter : null,
    p_offset: offset,
    p_limit: limit,
  });
  const rows = (data ?? []) as MemberRow[];
  return { rows, total: rows[0]?.total ?? 0, error };
}
