"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { logAdminAction } from "@/lib/audit";
import { said } from "@/lib/fail";
import type { ActionState } from "@/components/v2/admin/AdminForm";

const BUCKET = "gallery-photos";

function storagePath(url: string): string | null {
  const i = url.indexOf(`/${BUCKET}/`);
  return i === -1 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split("?")[0]);
}

/** Hide or show a member's event photo (hidden photos are seen by admins only). */
export async function setEventPhotoHidden(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase } = await actionAdmin();
    const id = String(d.get("id") ?? "");
    const hidden = String(d.get("hidden") ?? "") === "true";
    const { error } = await supabase.from("gallery_photos").update({ hidden }).eq("id", id);
    if (error) return { error: error.message };
    await logAdminAction(supabase, hidden ? "event_photo.hide" : "event_photo.show", id);
    revalidatePath(`/admin/events/${String(d.get("event") ?? "")}/attendance`);
    revalidatePath("/gallery");
    return { ok: hidden ? "Hidden." : "Visible again." };
  } catch (e) {
    return { error: said(e) ?? "Could not change that photo." };
  }
}

/** Delete a member's event photo and its files. */
export async function deleteEventPhoto(_: ActionState, d: FormData): Promise<ActionState> {
  try {
    const { supabase } = await actionAdmin();
    const id = String(d.get("id") ?? "");
    const { data: photo } = await supabase
      .from("gallery_photos")
      .select("image_url, thumbnail_url")
      .eq("id", id)
      .maybeSingle<{ image_url: string; thumbnail_url: string }>();
    const { error } = await supabase.from("gallery_photos").delete().eq("id", id);
    if (error) return { error: error.message };
    if (photo) {
      const paths = [storagePath(photo.image_url), storagePath(photo.thumbnail_url)].filter((x): x is string => Boolean(x));
      if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    }
    await logAdminAction(supabase, "event_photo.delete", id);
    revalidatePath(`/admin/events/${String(d.get("event") ?? "")}/attendance`);
    revalidatePath("/gallery");
    return { ok: "Deleted." };
  } catch (e) {
    return { error: said(e) ?? "Could not delete that photo." };
  }
}
