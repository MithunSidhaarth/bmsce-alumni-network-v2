import { cache } from "react";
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

/** Admin or verifier, or redirected away. */
export async function requireStaff(next = "/admin") {
  const ctx = await requireMember(next);
  if (ctx.isAdmin) return { ...ctx, isVerifier: true };
  if (ctx.verified && (await verifierCheck())) return { ...ctx, isVerifier: true };
  redirect("/");
}

/**
 * Admin-only pages. A verifier who opens one is sent to the queue instead of
 * the home page; everyone else is sent home.
 */
export async function requireAdminPage(next = "/admin") {
  const ctx = await requireMember(next);
  if (ctx.isAdmin) return ctx;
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
