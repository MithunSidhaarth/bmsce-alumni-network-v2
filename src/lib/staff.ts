import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { getMe, requireMember } from "@/lib/me";
import { fail } from "@/lib/fail";

// Staff = admins plus verifiers (migration 0062). A verifier is a volunteer who
// may work the verification queue and view event attendance, nothing else.
// The database is the real boundary: is_verifier() / is_admin() guard every
// RPC and policy these pages use. These helpers only decide what to render.

/** Whether the signed-in member holds the verifier role (false before 0062). */
const verifierCheck = cache(async (): Promise<boolean> => {
  const { supabase, user } = await getMe();
  if (!user) return false;
  const { data, error } = await supabase.rpc("is_verifier");
  return !error && data === true;
});

/**
 * When the Google-only rule is on (migration 0056), is_admin() in the database
 * also requires a recent Google sign-in. A role-admin signed in any other way
 * renders the console but then hits refused writes and empty RPCs ("Not
 * authorised"). Send them to re-sign-in with Google, exactly like requireAdmin.
 * Verifiers are not Google-gated, so this only runs on the admin branch.
 */
async function adminGoogleGate(supabase: SupabaseClient, next: string) {
  const { data: state } = await supabase.rpc("admin_session_state");
  const s = state as { role_admin?: boolean; google_required?: boolean; ok?: boolean } | null;
  if (s?.role_admin && s.google_required && !s.ok) {
    redirect(`/login?reauth=google&next=${encodeURIComponent(next)}`);
  }
}

/** Admin or verifier, or redirected away. */
export async function requireStaff(next = "/admin") {
  const ctx = await requireMember(next);
  if (ctx.isAdmin) {
    await adminGoogleGate(ctx.supabase, next);
    return { ...ctx, isVerifier: true };
  }
  if (ctx.verified && (await verifierCheck())) return { ...ctx, isVerifier: true };
  redirect("/");
}

/**
 * Admin-only pages. A verifier who opens one is sent to the queue instead of
 * the home page; everyone else is sent home.
 */
export async function requireAdminPage(next = "/admin") {
  const ctx = await requireMember(next);
  if (ctx.isAdmin) {
    await adminGoogleGate(ctx.supabase, next);
    return ctx;
  }
  if (ctx.verified && (await verifierCheck())) redirect("/admin/review");
  redirect("/");
}

/** For server actions that verifiers may run: throws instead of redirecting. */
export async function actionStaff() {
  const { supabase, user, me } = await getMe();
  if (!user || !me) throw fail("You need to be signed in.");
  if (me.banned_at) throw fail("This account has been banned.");
  if (me.suspended_at) throw fail("This account is suspended.");
  const isAdmin = me.role === "admin";
  if (!isAdmin && !(me.verification_status === "verified" && (await verifierCheck()))) {
    throw fail("Not authorised.");
  }
  return { supabase, user, me, isAdmin };
}
