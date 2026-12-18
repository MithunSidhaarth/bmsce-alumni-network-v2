"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { logAdminAction } from "@/lib/audit";
import { fail } from "@/lib/fail";

const BUCKET = "gallery-photos";

function storagePath(url: string): string | null {
  const i = url.indexOf(`/${BUCKET}/`);
  return i === -1 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split("?")[0]);
}

// The thumbnail + medium images are generated and uploaded to the public
// `gallery-photos` bucket client-side (see GalleryAdmin), which hands us
// back their public URLs. Here we just record the row.
export async function addGalleryPhoto(input: {
  imageUrl: string;
  thumbnailUrl: string;
  caption: string;
}) {
  const { supabase, user } = await actionAdmin();

  if (!input.imageUrl.trim() || !input.thumbnailUrl.trim()) {
    throw fail("Both image sizes are required.");
  }

  const { error } = await supabase.from("gallery_photos").insert({
    image_url: input.imageUrl.trim(),
    thumbnail_url: input.thumbnailUrl.trim(),
    caption: input.caption.trim() || null,
    uploaded_by: user.id,
  });
  if (error) throw fail(error.message);
  revalidatePath("/admin/gallery");
  revalidatePath("/gallery");
}

/** Delete a gallery photo and both of its image files. */
export async function deleteGalleryPhoto(id: string) {
  const { supabase } = await actionAdmin();
  const { data: photo } = await supabase
    .from("gallery_photos")
    .select("image_url, thumbnail_url")
    .eq("id", id)
    .maybeSingle<{ image_url: string; thumbnail_url: string }>();
  const { data, error } = await supabase.from("gallery_photos").delete().eq("id", id).select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("That photo was not deleted. It may already be gone; reload the page.");
  let filesRemoved = true;
  if (photo) {
    const paths = [storagePath(photo.image_url), storagePath(photo.thumbnail_url)].filter((x): x is string => Boolean(x));
    if (paths.length) filesRemoved = !(await supabase.storage.from(BUCKET).remove(paths)).error;
  }
  await logAdminAction(supabase, "gallery.delete", id, { files_removed: filesRemoved });
  revalidatePath("/admin/gallery");
  revalidatePath("/gallery");
}
