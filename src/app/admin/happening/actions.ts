"use server";

import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { logAdminAction } from "@/lib/audit";
import { safeUrl } from "@/lib/url";
import { fail } from "@/lib/fail";

const CATEGORIES = ["Campus news", "Alumni initiative"];

export async function addUpdate(input: {
  title: string;
  body: string;
  category: string;
  imageUrl: string;
  linkUrl: string;
  publishedAt: string;
}) {
  const { supabase, user } = await actionAdmin();
  const title = input.title.trim();
  if (!title) throw fail("Title is required.");
  if (!CATEGORIES.includes(input.category)) throw fail("Bad category.");
  const image = input.imageUrl.trim();
  const link = input.linkUrl.trim();
  if (image && !safeUrl(image)) throw fail("Photo must be an http(s) URL.");
  if (link && !safeUrl(link)) throw fail("Link must be an http(s) URL.");
  const { data: created, error } = await supabase.from("campus_updates").insert({
    title,
    body: input.body.trim() || null,
    category: input.category,
    image_url: image || null,
    link_url: link || null,
    published_at: input.publishedAt
      ? new Date(input.publishedAt).toISOString()
      : new Date().toISOString(),
    created_by: user.id,
  }).select("id").single();
  if (error) throw fail(error.message);
  await logAdminAction(supabase, "happening.create", (created?.id as string | undefined) ?? null);
  revalidatePath("/", "layout");
}

export async function deleteUpdate(id: string) {
  const { supabase } = await actionAdmin();
  const { data, error } = await supabase.from("campus_updates").delete().eq("id", id).select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("That update was not deleted. It may already be gone; reload the page.");
  await logAdminAction(supabase, "happening.delete", id);
  revalidatePath("/", "layout");
}
