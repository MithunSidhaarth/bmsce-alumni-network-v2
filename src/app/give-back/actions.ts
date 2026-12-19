"use server";

import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/me";
import { isSupportKind } from "@/lib/support";

export type SupportFormState = { ok?: string; error?: string } | null;

const text = (d: FormData, k: string) => String(d.get(k) ?? "").trim();

/**
 * Record a member's offer of support. Row Level Security (migration 0061)
 * is the real boundary: only a signed-in, onboarded member who is not banned
 * or suspended can insert, only as themselves, and a trigger limits each
 * member to five offers a day. The checks here just give clearer messages.
 */
export async function submitSupportOffer(_: SupportFormState, d: FormData): Promise<SupportFormState> {
  const { supabase, user, me } = await getMe();
  if (!user) return { error: "Sign in to send an offer." };
  if (!me?.onboarded) return { error: "Finish setting up your profile first." };
  if (me.banned_at || me.suspended_at) return { error: "This account cannot send offers right now." };

  const kind = text(d, "kind");
  const details = text(d, "details");
  const organisation = text(d, "organisation");
  const contactNote = text(d, "contact_note");

  if (!isSupportKind(kind)) return { error: "Choose how you would like to help." };
  if (details.length < 10) return { error: "Tell us a little more (at least a sentence)." };
  if (details.length > 2000) return { error: "Please keep the details under 2,000 characters." };
  if (organisation.length > 200) return { error: "The organisation name is too long." };
  if (contactNote.length > 200) return { error: "The contact note is too long." };

  const { error } = await supabase.from("support_offers").insert({
    profile_id: user.id,
    kind,
    details,
    organisation: organisation || null,
    contact_note: contactNote || null,
  });
  if (error) {
    // P0001 is the daily limit raised by the trigger; its text is written for members.
    if (error.code === "P0001") return { error: error.message };
    return { error: "That did not go through. Please try again, or email bmscealumni@bmsce.ac.in." };
  }

  revalidatePath("/give-back");
  revalidatePath("/admin/support");
  return { ok: "Thank you. The alumni office has your offer and will write to you at your account email." };
}
