"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { said } from "@/lib/fail";
import type { ActionState } from "@/components/v2/admin/AdminForm";

const UUID = /^[0-9a-f-]{36}$/i;

export type MemberHit = {
  id: string;
  full_name: string | null;
  graduation_year: number | null;
  branch: string | null;
  photo_url: string | null;
};

/** Members whose name matches, for a walk-in check-in. Admins only. */
export async function searchMembersForCheckin(q: string): Promise<MemberHit[]> {
  const { supabase } = await actionAdmin();
  const term = q.trim().replace(/[%_,()*]/g, " ").replace(/\s+/g, " ").slice(0, 60);
  if (term.length < 2) return [];
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, graduation_year, branch, photo_url")
    .ilike("full_name", `%${term}%`)
    .is("banned_at", null)
    .order("full_name", { ascending: true })
    .limit(12)
    .returns<MemberHit[]>();
  return data ?? [];
}

/** Check a member in by hand (a walk-in at the desk). Logged by the database. */
export async function addWalkIn(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase } = await actionAdmin();
    const event = String(d.get("event") ?? "");
    const member = String(d.get("member") ?? "");
    if (!UUID.test(event) || !UUID.test(member)) return { error: "Pick a member first." };
    const { data, error } = await supabase.rpc("admin_event_checkin_add", { p_event: event, p_member: member });
    if (error) {
      return {
        error: /function .* does not exist|PGRST202/i.test(`${error.message} ${error.code}`)
          ? "Apply migration 0059 first."
          : error.message,
      };
    }
    revalidatePath(`/admin/events/${event}/attendance`);
    revalidatePath(`/events/${event}`);
    const added = (data as { added?: boolean } | null)?.added;
    return { ok: added ? "Checked in." : "Already checked in." };
  } catch (e) {
    return { error: said(e) ?? "Could not check them in." };
  }
}

/** Remove a wrong check-in. Logged by the database. */
export async function removeCheckin(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase } = await actionAdmin();
    const event = String(d.get("event") ?? "");
    const member = String(d.get("member") ?? "");
    if (!UUID.test(event) || !UUID.test(member)) return { error: "Nothing to remove." };
    const { error } = await supabase.rpc("admin_event_checkin_remove", { p_event: event, p_member: member });
    if (error) {
      return {
        error: /function .* does not exist|PGRST202/i.test(`${error.message} ${error.code}`)
          ? "Apply migration 0059 first."
          : error.message,
      };
    }
    revalidatePath(`/admin/events/${event}/attendance`);
    revalidatePath(`/events/${event}`);
    return { ok: "Removed." };
  } catch (e) {
    return { error: said(e) ?? "Could not remove that check-in." };
  }
}

/** Set (or clear, when empty) today's fallback PIN for an event. */
export async function setCheckinPin(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase } = await actionAdmin();
    const event = String(d.get("event") ?? "");
    const pin = String(d.get("pin") ?? "");
    if (!UUID.test(event)) return { error: "Unknown event." };
    const { data, error } = await supabase.rpc("event_set_checkin_pin", { p_event: event, p_pin: pin });
    if (error) return { error: error.message };
    const set = (data as { pin_set?: boolean } | null)?.pin_set;
    return { ok: set ? "PIN set for today. Announce it only if the screen is down." : "PIN cleared." };
  } catch (e) {
    return { error: said(e) ?? "Could not set the PIN." };
  }
}
