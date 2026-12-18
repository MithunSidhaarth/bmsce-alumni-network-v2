"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/audit";
import type { VerificationStatus } from "@/lib/types";
import { fail } from "@/lib/fail";

// Maps a verification outcome to its audit-log action label.
const STATUS_ACTION: Record<VerificationStatus, string> = {
  verified: "member.verify",
  rejected: "member.reject",
  unverified: "member.unverify",
  invited: "member.invite",
};

// Server-side admin gate. RLS + the DB guard trigger also enforce this, but we
// re-check here so a non-admin call fails fast and clearly.
async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw fail("Not authenticated");

  const { data: me } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();

  if (me?.role !== "admin") throw fail("Not authorised");
  return supabase;
}

async function setStatus(
  id: string,
  status: VerificationStatus,
  reason: string | null
) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("profiles")
    .update({ verification_status: status, rejection_reason: reason })
    .eq("id", id);
  if (error) throw fail(error.message);
  await logAdminAction(supabase, STATUS_ACTION[status], id);
  revalidatePath("/admin");
  revalidatePath("/directory");
}

export async function approveMember(id: string) {
  await setStatus(id, "verified", null);
  // Approval deletes the document ROWS in the database (migration 0056
  // trigger), which queues their file paths. Remove the files here.
  await drainProofPurge();
}

// ID documents are deleted on approval, and after 30 days otherwise (a daily
// database job). Supabase blocks direct SQL deletes on storage.objects, so the
// database queues the file paths and we remove them with the Storage API.
// Best effort: a queued path that is not removed now is retried next time.
async function drainProofPurge() {
  const supabase = await createClient();
  const { data: paths } = await supabase.rpc("proof_purge_claim", { p_limit: 200 });
  const list = (paths ?? []) as string[];
  if (!list.length) return;
  const { error } = await supabase.storage.from("verification-proofs").remove(list);
  if (error) return;
  await supabase.rpc("proof_purge_done", { p_paths: list });
}

export async function rejectMember(id: string, reason: string) {
  await setStatus(id, "rejected", reason.trim() || null);
}

export async function resetMemberToPending(id: string) {
  await setStatus(id, "unverified", null);
}

/** Grant a verified member admin rights. Admin only, audit-logged. */
export async function promoteToAdmin(id: string) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("profiles")
    .update({ role: "admin" })
    .eq("id", id);
  if (error) throw fail(error.message);
  await logAdminAction(supabase, "member.promote_admin", id);
  revalidatePath("/admin");
}

// --- Site settings --------------------------------------------------------

/** Turn the whole Careers section on/off site-wide. Admin only. */
export async function setCareersEnabled(enabled: boolean) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("site_settings")
    .update({ careers_enabled: enabled, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw fail(error.message);
  await logAdminAction(
    supabase,
    "careers.toggle",
    enabled ? "enabled" : "disabled"
  );

  // Careers visibility touches the nav, homepage and the careers routes.
  revalidatePath("/", "layout");
}

/** Show or hide Blog & Insights site-wide. Admin only. */
export async function setBlogEnabled(enabled: boolean) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("site_settings")
    .update({ blog_enabled: enabled, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw fail(error.message);
  await logAdminAction(supabase, "blog.toggle", enabled ? "enabled" : "disabled");

  // Touches the nav, footer, homepage, search, sitemap and the /blog routes.
  revalidatePath("/", "layout");
}

/**
 * Require the verification step (LinkedIn or a document) during onboarding.
 * Turn it off on a busy day, e.g. at the Alumni Day gate: members can then
 * put it off and are reminded on their home page. Admin only.
 */
export async function setVerificationStepRequired(required: boolean) {
  const supabase = await requireAdmin();
  const { error } = await supabase
    .from("site_settings")
    .update({ verification_step_required: required, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw fail(error.message);
  await logAdminAction(
    supabase,
    "verification_step.toggle",
    required ? "required" : "optional"
  );
  revalidatePath("/", "layout");
}

// --- Social posts ---------------------------------------------------------

export async function addSocialPost(input: {
  caption: string;
  imageUrl: string;
  permalink: string;
  hashtags?: string;
}) {
  const supabase = await requireAdmin();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const tags = (input.hashtags ?? "")
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);

  const { error } = await supabase.from("social_posts").insert({
    caption: input.caption.trim() || null,
    image_url: input.imageUrl.trim() || null,
    permalink: input.permalink.trim() || null,
    hashtags: tags.length ? tags : null,
    post_type: "Manual",
    posted_at: new Date().toISOString(),
    added_by: user?.id ?? null,
  });
  if (error) throw fail(error.message);
  revalidatePath("/admin/social");
  revalidatePath("/events");
}

export async function deleteSocialPost(id: string) {
  const supabase = await requireAdmin();
  const { error } = await supabase.from("social_posts").delete().eq("id", id);
  if (error) throw fail(error.message);
  revalidatePath("/admin/social");
  revalidatePath("/events");
}

// --- Newsletters ----------------------------------------------------------
// The PDF is uploaded to the public `newsletters` storage bucket client-side
// (see NewsletterAdmin), which hands us back its public URL. Here we just
// record the row. Admin-only, re-checked by requireAdmin + RLS.

export async function addNewsletter(input: {
  year: number;
  title: string;
  pdfUrl: string;
}) {
  const supabase = await requireAdmin();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!Number.isInteger(input.year)) throw fail("A valid year is required.");
  if (!input.pdfUrl.trim()) throw fail("A PDF is required.");

  const { error } = await supabase.from("newsletters").insert({
    year: input.year,
    title: input.title.trim() || null,
    pdf_url: input.pdfUrl.trim(),
    uploaded_by: user?.id ?? null,
  });
  if (error) throw fail(error.message);
  revalidatePath("/admin/newsletters");
  revalidatePath("/newsletter");
}

export async function deleteNewsletter(id: string) {
  const supabase = await requireAdmin();
  const { error } = await supabase.from("newsletters").delete().eq("id", id);
  if (error) throw fail(error.message);
  revalidatePath("/admin/newsletters");
  revalidatePath("/newsletter");
}
