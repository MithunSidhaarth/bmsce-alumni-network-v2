"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { fail } from "@/lib/fail";

const CATEGORIES = ["signups", "verification", "decisions", "safety", "events", "system"] as const;
const LEVELS = ["inapp", "push", "email"] as const;
type Level = (typeof LEVELS)[number];

/** Save the signed-in admin's own alert choices (RLS: their row only). */
export async function saveAdminAlertPrefs(prefs: Record<string, string>): Promise<void> {
  const { supabase, user } = await actionAdmin();
  const row: Record<string, string> = { admin_id: user.id, updated_at: new Date().toISOString() };
  for (const c of CATEGORIES) {
    const v = prefs[c];
    if (!LEVELS.includes(v as Level)) throw fail("Choose how each kind of alert reaches you.");
    row[c] = v;
  }
  const { error } = await supabase.from("admin_alert_prefs").upsert(row, { onConflict: "admin_id" });
  if (error) throw fail(error.message);
  revalidatePath("/admin/settings");
}
