"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { actionAdmin } from "@/lib/me";
import { actionStaff } from "@/lib/staff";
import { logAdminAction } from "@/lib/audit";
import { dispatchMemberEmails } from "@/lib/memberEmail";
import { fail } from "@/lib/fail";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Verification queue ------------------------------------------------------

export type DecisionResult = { done: number; skipped: number; proofsKept: number };

/**
 * Approve, reject or move members back to pending, one or many at a time.
 * Admins and verifiers. admin_decide_verification (0062) checks the caller,
 * requires a reason for a rejection, skips the caller's own account, writes
 * the audit log and tells each member (in-app now, email through the outbox).
 * Approving deletes the member's proof files: they were needed only until now.
 */
export async function decideVerification(
  ids: string[],
  status: "verified" | "rejected" | "unverified",
  note: string
): Promise<DecisionResult> {
  const { supabase } = await actionStaff();
  const list = Array.from(new Set(ids.filter((i) => UUID.test(i)))).slice(0, 100);
  if (!list.length) throw fail("Choose at least one member.");
  if (!["verified", "rejected", "unverified"].includes(status)) throw fail("Choose approve or reject.");
  const reason = note.trim();
  if (status === "rejected" && reason.length < 5) throw fail("Give a reason for the rejection. The member sees it.");

  const { data, error } = await supabase.rpc("admin_decide_verification", {
    p_ids: list,
    p_status: status,
    p_note: reason || null,
  });
  if (error) throw fail(error.message);
  const rows = (data ?? []) as { member: string; outcome: string; proof_paths: string[] | null }[];

  // Proof files: storage first, then the rows, so a storage hiccup never
  // leaves files nobody can find. Kept files are retried on the next approve.
  let proofsKept = 0;
  const paths = rows.flatMap((r) => r.proof_paths ?? []);
  if (paths.length) {
    const { error: rmError } = await supabase.storage.from("verification-proofs").remove(paths);
    if (rmError) {
      proofsKept = paths.length;
    } else {
      await supabase.from("verification_documents").delete().in("path", paths);
    }
  }

  after(() => dispatchMemberEmails({ force: true }));
  revalidatePath("/admin", "layout");
  revalidatePath("/directory");
  const done = rows.filter((r) => r.outcome === "done").length;
  return { done, skipped: rows.length - done, proofsKept };
}

/** Grant a verified member admin rights. Admin only, audit-logged. */
export async function promoteToAdmin(id: string) {
  const { supabase } = await actionAdmin();
  if (!UUID.test(id)) throw fail("Member not found.");
  const { data, error } = await supabase.from("profiles").update({ role: "admin" }).eq("id", id).select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("Nothing changed. The member may no longer exist.");
  await logAdminAction(supabase, "member.role:admin", id);
  revalidatePath("/admin", "layout");
}

// --- Site settings -----------------------------------------------------------

async function saveSetting(column: "careers_enabled" | "blog_enabled" | "verification_step_required", value: boolean) {
  const { supabase } = await actionAdmin();
  const { data, error } = await supabase
    .from("site_settings")
    .update({ [column]: value, updated_at: new Date().toISOString() })
    .eq("id", 1)
    .select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("The setting was not saved. Reload the page and try again.");
  await logAdminAction(supabase, "settings.update", column, { value });
  // Touches the nav, footer, homepage, search, sitemap and the gated routes.
  revalidatePath("/", "layout");
}

/** Turn the whole Careers section on/off site-wide. Admin only. */
export async function setCareersEnabled(enabled: boolean) {
  await saveSetting("careers_enabled", enabled);
}

/** Show or hide Blog & Insights site-wide. Admin only. */
export async function setBlogEnabled(enabled: boolean) {
  await saveSetting("blog_enabled", enabled);
}

/**
 * Require the verification step (LinkedIn or a document) during onboarding.
 * Turn it off on a busy day, e.g. at the Alumni Day gate: members can then
 * put it off and are reminded on their home page. Admin only.
 */
export async function setVerificationStepRequired(required: boolean) {
  await saveSetting("verification_step_required", required);
}

// --- Social posts ------------------------------------------------------------

export async function addSocialPost(input: {
  caption: string;
  imageUrl: string;
  permalink: string;
  hashtags?: string;
}) {
  const { supabase, user } = await actionAdmin();

  const tags = (input.hashtags ?? "")
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);

  const { data, error } = await supabase
    .from("social_posts")
    .insert({
      caption: input.caption.trim() || null,
      image_url: input.imageUrl.trim() || null,
      permalink: input.permalink.trim() || null,
      hashtags: tags.length ? tags : null,
      post_type: "Manual",
      posted_at: new Date().toISOString(),
      added_by: user.id,
    })
    .select("id")
    .single();
  if (error) throw fail(error.message);
  await logAdminAction(supabase, "social.create", data?.id ?? null);
  revalidatePath("/admin/social");
  revalidatePath("/events");
}

export async function deleteSocialPost(id: string) {
  const { supabase } = await actionAdmin();
  const { data, error } = await supabase.from("social_posts").delete().eq("id", id).select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("That post was not deleted. It may already be gone; reload the page.");
  await logAdminAction(supabase, "social.delete", id);
  revalidatePath("/admin/social");
  revalidatePath("/events");
}

// --- Newsletters (PDF archive) -------------------------------------------------
// The PDF is uploaded to the public `newsletters` storage bucket client-side
// (see NewsletterAdmin), which hands us back its public URL. Here we record
// the row, and on delete remove the file too.

const NEWSLETTER_BUCKET = "newsletters";

function newsletterPath(url: string): string | null {
  const marker = `/${NEWSLETTER_BUCKET}/`;
  const i = url.indexOf(marker);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marker.length).split("?")[0]);
}

export async function addNewsletter(input: { year: number; title: string; pdfUrl: string }) {
  const { supabase, user } = await actionAdmin();

  if (!Number.isInteger(input.year)) throw fail("A valid year is required.");
  if (!input.pdfUrl.trim()) throw fail("A PDF is required.");

  const { data, error } = await supabase
    .from("newsletters")
    .insert({
      year: input.year,
      title: input.title.trim() || null,
      pdf_url: input.pdfUrl.trim(),
      uploaded_by: user.id,
    })
    .select("id")
    .single();
  if (error) throw fail(error.message);
  await logAdminAction(supabase, "newsletter.create", data?.id ?? null, { year: input.year });
  revalidatePath("/admin/newsletters");
  revalidatePath("/blog");
}

export async function deleteNewsletter(id: string) {
  const { supabase } = await actionAdmin();
  const { data: row } = await supabase.from("newsletters").select("pdf_url").eq("id", id).maybeSingle<{ pdf_url: string }>();
  const { data, error } = await supabase.from("newsletters").delete().eq("id", id).select("id");
  if (error) throw fail(error.message);
  if (!data?.length) throw fail("That newsletter was not deleted. It may already be gone; reload the page.");
  const path = row?.pdf_url ? newsletterPath(row.pdf_url) : null;
  let fileRemoved = true;
  if (path) {
    const { error: rmError } = await supabase.storage.from(NEWSLETTER_BUCKET).remove([path]);
    fileRemoved = !rmError;
  }
  await logAdminAction(supabase, "newsletter.delete", id, { file_removed: fileRemoved });
  revalidatePath("/admin/newsletters");
  revalidatePath("/blog");
  if (!fileRemoved) throw fail("Removed from the archive, but the PDF file could not be deleted from storage. Try again later.");
}
