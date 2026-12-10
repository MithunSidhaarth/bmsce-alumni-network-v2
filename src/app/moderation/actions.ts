"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rateLimit";
import { fail } from "@/lib/fail";

type TargetType =
  | "posting"
  | "profile"
  | "mentor"
  | "post"
  | "comment"
  | "message";

/** Any signed-in member can flag content for admin review. */
export async function reportContent(
  targetType: TargetType,
  targetId: string,
  reason: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw fail("Please sign in to report.");

  await rateLimit(supabase, `report:${user.id}`, 20, 3600);

  const { error } = await supabase.from("reports").insert({
    reporter_id: user.id,
    target_type: targetType,
    target_id: targetId,
    reason: reason.trim() || null,
    status: "open",
  });
  if (error) {
    // RLS: only verified members can file reports.
    if (error.code === "42501") throw fail("Your account needs to be verified first.");
    throw fail(error.message);
  }
  revalidatePath("/admin/reports");
}

/**
 * Report one direct message. The database checks that the caller is in the
 * conversation, and saves the message with the few messages around it so the
 * admins can judge it without opening a private thread.
 */
export async function reportMessage(messageId: number, reason: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw fail("Please sign in to report.");
  if (!Number.isSafeInteger(messageId) || messageId <= 0) throw fail("That message cannot be reported yet.");

  await rateLimit(supabase, `report:${user.id}`, 20, 3600);

  const { error } = await supabase.rpc("report_dm_message", { p_message: messageId, p_reason: reason });
  if (error) throw fail(error.message);
  revalidatePath("/admin/reports");
}

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw fail("Not authenticated.");
  const { data: me } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (me?.role !== "admin") throw fail("Not authorised.");
  return supabase;
}

/** Admin marks a report resolved or dismissed. */
export async function setReportStatus(
  id: string,
  status: "resolved" | "dismissed"
) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("reports")
    .update({ status, resolved_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw fail(error.message);
  revalidatePath("/admin/reports");
}
