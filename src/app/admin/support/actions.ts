"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { logAdminAction } from "@/lib/audit";
import { isSupportStatus } from "@/lib/support";
import type { ActionState } from "@/components/v2/admin/AdminForm";

/** Set an offer's follow-up status and the office's note. Admin only (RLS too). */
export async function updateSupportOffer(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase, user } = await actionAdmin();
    const id = String(d.get("id") ?? "");
    const status = String(d.get("status") ?? "");
    const note = String(d.get("admin_note") ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Unknown offer." };
    if (!isSupportStatus(status)) return { error: "Choose a status." };
    if (note.length > 1000) return { error: "Keep the note under 1,000 characters." };

    const { data, error } = await supabase
      .from("support_offers")
      .update({ status, admin_note: note || null, handled_by: user.id })
      .eq("id", id)
      .select("id");
    if (error) return { error: "Could not save that. Please try again." };
    if (!data?.length) return { error: "Not saved: the offer was not found or you cannot change it." };

    await logAdminAction(supabase, `support_offer:${status}`, id);
    revalidatePath("/admin/support");
    return { ok: "Saved." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}
