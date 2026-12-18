import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Every column of public.profiles, for the signed-in member's OWN row, and
 * for admins (any row). Since migration 0056 the base table hides usn,
 * last_seen_at, notes, the passing-out date and the work / location / LinkedIn
 * fields from the API roles, so a direct `.from("profiles")` select of those
 * columns fails. Other members' profiles come from `member_directory`, which
 * masks fields by each member's privacy switches.
 *
 * profile_rows() is set-returning: put filters first, then the columns:
 *   profileRows(supabase).eq("id", user.id).select(PROFILE_COLUMNS).single<Profile>()
 */
export function profileRows(supabase: SupabaseClient, options?: { count?: "exact" }) {
  return supabase.rpc("profile_rows", {}, options?.count ? { count: options.count } : undefined);
}
