"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { actionMember } from "@/lib/me";
import { rateLimit } from "@/lib/rateLimit";
import { logAdminAction } from "@/lib/audit";
import { FORUM_TAGS } from "@/lib/posts";
import { fetchLinkPreview, firstUrl } from "@/lib/linkPreview";
import { dispatchPush } from "@/lib/push";
import { serverSecret } from "@/lib/server/cron";
import type { PostKind, ReactionKind } from "@/lib/types";
import { fail } from "@/lib/fail";
import { friendlyDbError } from "@/lib/dbError";

// Every write here is also enforced in Postgres (RLS + the posts_guard
// trigger). These checks exist to give people a clear message first.

const KINDS: PostKind[] = ["post", "discussion", "announcement", "achievement", "memory", "ask", "offer"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Only ids are trusted from the browser; the database looks the names up
// itself and drops anyone whose "@Name" is not actually in the text.
function mentionIds(mentions: { id: string }[] | undefined) {
  return [...new Set((mentions ?? []).map((m) => m.id).filter((id) => UUID.test(id)))].slice(0, 10).map((id) => ({ id }));
}
const REACTION_KINDS: ReactionKind[] = ["like", "cheer", "nostalgia", "insight"];

// A raw database error is logged here and replaced with a sentence a member
// can act on (lib/dbError).
function dbFail(error: { code?: string; message?: string }, fallback: string) {
  console.error("[posts]", error.code ?? "", error.message ?? "");
  return fail(friendlyDbError(error, fallback));
}

// Members can correct their own posts for a week after posting.
const EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function refresh(postId?: string, chapterSlug?: string | null) {
  revalidatePath("/");
  if (postId) revalidatePath(`/community/${postId}`);
  if (chapterSlug) revalidatePath(`/chapters/${chapterSlug}`);
  revalidatePath("/noticeboard");
}

export async function createPost(input: {
  kind: PostKind;
  title?: string;
  body: string;
  tags?: string[];
  media?: string[];
  chapterId?: string | null;
  eventId?: string | null;
  /** Two to four poll options, or nothing. */
  poll?: string[];
  mentions?: { id: string }[];
}) {
  const { supabase, user } = await actionMember();
  const kind = KINDS.includes(input.kind) ? input.kind : "post";
  const title = (input.title ?? "").trim();
  const body = input.body.trim();
  if (!body) throw fail("Write something first.");
  if (body.length > 10000) throw fail("That post is too long.");
  if ((kind === "discussion" || kind === "announcement") && !title)
    throw fail(kind === "announcement" ? "An announcement needs a title." : "A discussion needs a title.");
  if (title.length > 200) throw fail("Keep the title under 200 characters.");

  const tags = (input.tags ?? []).filter((t) => (FORUM_TAGS as readonly string[]).includes(t)).slice(0, 3);
  // Only accept photos that live in this member's own storage folder.
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/post-media/${user.id}/`;
  const media = (input.media ?? []).filter((u) => u.startsWith(base)).slice(0, 6);

  const poll = (input.poll ?? []).map((o) => o.trim()).filter(Boolean);
  if (input.poll && (poll.length < 2 || poll.length > 4)) throw fail("A poll needs two to four options.");
  if (poll.some((o) => o.length > 80)) throw fail("Keep each poll option under 80 characters.");
  if (new Set(poll.map((o) => o.toLowerCase())).size !== poll.length) throw fail("Two poll options are the same.");

  await rateLimit(supabase, `post:${user.id}`, 15, 3600);

  // A text card for the first link, fetched once. Never blocks the post: a
  // link that is slow, private or not a web page simply has no card. The
  // database drops any card sent with the post itself; the server attaches
  // it afterwards with its secret (post_set_link_preview), and only if its
  // url is the body's first https link.
  const link = firstUrl(body);
  const linkPreview = link ? await fetchLinkPreview(link) : null;

  const { data, error } = await supabase
    .from("posts")
    .insert({
      author_id: user.id,
      kind,
      title: title || null,
      body,
      tags,
      media,
      chapter_id: input.chapterId ?? null,
      event_id: input.eventId ?? null,
      poll_options: poll.length ? poll : null,
      mentions: mentionIds(input.mentions),
    })
    .select("id")
    .single();
  if (error) throw dbFail(error, "Your post could not be published. Try again in a moment.");
  const secret = serverSecret();
  if (linkPreview && secret) {
    await supabase.rpc("post_set_link_preview", { p_secret: secret, p_post: data.id, p_preview: linkPreview });
  }
  // Photo drop: a photograph shared on an event's page is offered to The Wall
  // (an admin approves it). If today's suggestions are used up, the post
  // still stands; it just is not offered.
  if (input.eventId && kind === "memory" && media.length > 0) {
    await supabase.rpc("suggest_for_noticeboard", { p_post: data.id });
  }
  after(() => dispatchPush());
  refresh();
  return data.id as string;
}

export async function deletePost(postId: string) {
  const { supabase } = await actionMember();
  // Row-level security turns a delete without rights into "0 rows", not an
  // error, so count what actually went.
  const { data, error } = await supabase.from("posts").delete().eq("id", postId).select("id");
  if (error) throw dbFail(error, "That post could not be deleted.");
  if (!data?.length) throw fail("You can't delete this post. It may already be gone.");
  refresh(postId);
}

/**
 * Correct your own post: its title and text, within a week of posting. The
 * database (posts_guard) keeps everything else as it was and stamps
 * updated_at, which the card shows as "edited".
 */
export async function updatePost(postId: string, input: { title?: string | null; body: string }) {
  const { supabase, user } = await actionMember();
  if (!UUID.test(postId)) throw fail("Unknown post.");
  const title = (input.title ?? "").trim();
  const body = (input.body ?? "").trim();
  if (!body) throw fail("A post can't be empty. Delete it instead.");
  if (body.length > 10000) throw fail("That post is too long.");
  if (title.length > 200) throw fail("Keep the title under 200 characters.");

  const { data: post } = await supabase
    .from("posts")
    .select("id, author_id, kind, created_at, chapter:chapters(slug)")
    .eq("id", postId)
    .maybeSingle();
  if (!post || post.author_id !== user.id) throw fail("You can only edit your own posts.");
  if (Date.now() - new Date(post.created_at as string).getTime() > EDIT_WINDOW_MS) {
    throw fail("Posts can be edited for a week after posting. Add a reply with the correction instead.");
  }
  if ((post.kind === "discussion" || post.kind === "announcement") && !title) throw fail("This post needs a title.");
  await rateLimit(supabase, `post-edit:${user.id}`, 30, 3600);

  const { data, error } = await supabase
    .from("posts")
    .update({ title: title || null, body })
    .eq("id", postId)
    .eq("author_id", user.id)
    .select("id");
  if (error) throw dbFail(error, "Your changes could not be saved.");
  if (!data?.length) throw fail("You can only edit your own posts.");
  const chapter = Array.isArray(post.chapter) ? post.chapter[0] : post.chapter;
  refresh(postId, (chapter as { slug?: string } | null)?.slug ?? null);
}

/** Asks and offers: the author marks one answered (or filled), or opens it again. */
export async function setResolved(postId: string, resolved: boolean) {
  const { supabase, user } = await actionMember();
  if (!UUID.test(postId)) throw fail("Unknown post.");
  const { data, error } = await supabase
    .from("posts")
    .update({ resolved_at: resolved ? new Date().toISOString() : null })
    .eq("id", postId)
    .eq("author_id", user.id)
    .in("kind", ["ask", "offer"])
    .select("id");
  if (error) {
    // Before migration 0060 the column does not exist yet.
    if (/resolved_at/.test(error.message ?? "")) throw fail("Marking this as answered isn't available yet.");
    throw dbFail(error, "That could not be saved.");
  }
  if (!data?.length) throw fail("Only the person who posted this can mark it.");
  refresh(postId);
}

/** Admins and chapter leads only: the database rejects anyone else. */
export async function setPinned(postId: string, pinned: boolean) {
  const { supabase, isAdmin } = await actionMember();
  const { data, error } = await supabase.from("posts").update({ is_pinned: pinned }).eq("id", postId).select("id");
  if (error) throw dbFail(error, "That could not be pinned.");
  if (!data?.length) throw fail("You can't change this post.");
  if (isAdmin) await logAdminAction(supabase, pinned ? "post.pin" : "post.unpin", postId);
  refresh(postId);
}

export async function setHidden(postId: string, hidden: boolean) {
  const { supabase, isAdmin } = await actionMember();
  const { data, error } = await supabase.from("posts").update({ is_hidden: hidden }).eq("id", postId).select("id");
  if (error) throw dbFail(error, "That could not be changed.");
  if (!data?.length) throw fail("You can't change this post.");
  if (isAdmin) await logAdminAction(supabase, hidden ? "post.hide" : "post.unhide", postId);
  refresh(postId);
}

/** Set, change or (with null) remove the member's reaction on a post. */
export async function react(postId: string, kind: ReactionKind | null) {
  const { supabase, user } = await actionMember();
  if (kind === null) {
    const { error } = await supabase.from("post_reactions").delete().eq("post_id", postId).eq("user_id", user.id);
    if (error) throw fail(error.message);
    return;
  }
  if (!REACTION_KINDS.includes(kind)) throw fail("Unknown reaction.");
  await rateLimit(supabase, `react:${user.id}`, 200, 3600);
  // One statement (insert ... on conflict update), so a double click can
  // never trip the (post_id, user_id) primary key.
  const { error } = await supabase
    .from("post_reactions")
    .upsert({ post_id: postId, user_id: user.id, kind }, { onConflict: "post_id,user_id" });
  if (error) throw fail(error.message);
}

export async function addComment(postId: string, body: string, parentId?: string | null, mentions?: { id: string }[]) {
  const { supabase, user } = await actionMember();
  const b = body.trim();
  if (!b) throw fail("Write a reply first.");
  if (b.length > 5000) throw fail("That reply is too long.");
  await rateLimit(supabase, `comment:${user.id}`, 40, 3600);
  const { error } = await supabase
    .from("post_comments")
    .insert({ post_id: postId, author_id: user.id, body: b, parent_id: parentId ?? null, mentions: mentionIds(mentions) });
  if (error) throw dbFail(error, "Your reply could not be posted. Try again in a moment.");
  after(() => dispatchPush());
  refresh(postId);
}

export async function deleteComment(commentId: string, postId: string) {
  const { supabase } = await actionMember();
  const { data, error } = await supabase.from("post_comments").delete().eq("id", commentId).select("id");
  if (error) throw dbFail(error, "That reply could not be deleted.");
  if (!data?.length) throw fail("You can't delete this reply. It may already be gone.");
  refresh(postId);
}

export async function toggleCommentLike(commentId: string, postId: string) {
  const { supabase, user } = await actionMember();
  const { data: existing } = await supabase
    .from("comment_reactions")
    .select("comment_id")
    .eq("comment_id", commentId)
    .eq("user_id", user.id)
    .maybeSingle();
  // Insert with on conflict do nothing: a second click that raced the first
  // is a no-op instead of a unique-key error.
  const { error } = existing
    ? await supabase.from("comment_reactions").delete().eq("comment_id", commentId).eq("user_id", user.id)
    : await supabase
        .from("comment_reactions")
        .upsert({ comment_id: commentId, user_id: user.id }, { onConflict: "comment_id,user_id", ignoreDuplicates: true });
  if (error) throw fail(error.message);
  revalidatePath(`/community/${postId}`);
}

/** Follow or unfollow a conversation (followers are notified of replies). */
export async function setFollow(postId: string, follow: boolean) {
  const { supabase, user } = await actionMember();
  const { error } = follow
    ? await supabase.from("post_follows").upsert({ post_id: postId, user_id: user.id })
    : await supabase.from("post_follows").delete().eq("post_id", postId).eq("user_id", user.id);
  if (error) throw dbFail(error, "That could not be changed.");
  revalidatePath(`/community/${postId}`);
}

/** Vote in a poll, change the vote, or (with null) take it back. Returns the new totals. */
export async function votePoll(postId: string, option: number | null): Promise<number[]> {
  const { supabase, user } = await actionMember();
  if (!UUID.test(postId)) throw fail("Unknown poll.");
  await rateLimit(supabase, `vote:${user.id}`, 120, 3600);
  if (option === null) {
    const { error } = await supabase.from("poll_votes").delete().eq("post_id", postId).eq("user_id", user.id);
    if (error) throw dbFail(error, "Your vote could not be taken back.");
  } else {
    if (!Number.isInteger(option) || option < 0 || option > 3) throw fail("Unknown option.");
    // The database checks that the post has a poll and that the option exists.
    const { error } = await supabase
      .from("poll_votes")
      .upsert({ post_id: postId, user_id: user.id, option_index: option }, { onConflict: "post_id,user_id" });
    if (error) throw fail("That vote could not be counted.");
  }
  const { data } = await supabase.from("posts").select("poll_counts").eq("id", postId).maybeSingle();
  return (data?.poll_counts as number[] | null) ?? [];
}

/** Members whose name matches, for the "@" picker. */
export async function searchMembers(q: string): Promise<{ id: string; name: string; photo: string | null; line: string }[]> {
  const { supabase, user } = await actionMember();
  const term = q.trim().replace(/[%_,()\\]/g, " ").slice(0, 40);
  if (term.length < 2) return [];
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, photo_url, user_type, graduation_year, branch")
    .eq("verification_status", "verified")
    .is("suspended_at", null)
    .neq("id", user.id)
    .ilike("full_name", `%${term}%`)
    .order("full_name")
    .limit(6);
  return (data ?? [])
    .filter((p) => p.full_name)
    .map((p) => ({
      id: p.id as string,
      name: p.full_name as string,
      photo: (p.photo_url as string | null) ?? null,
      line: [p.user_type === "student" ? "Student" : p.graduation_year ? `Class of ${p.graduation_year}` : "Alumni", p.branch].filter(Boolean).join(" · "),
    }));
}

/**
 * A short note thrown onto The Wall. It is a real post under the member's
 * name. A member's note waits for an admin; an admin's own note is pinned at
 * once (the database only lets admins publish wall items).
 */
export async function pinNote(text: string): Promise<"published" | "pending"> {
  const { supabase, user, isAdmin } = await actionMember();
  const body = text.trim();
  if (body.length < 3) throw fail("Write a few words first.");
  if (body.length > 240) throw fail("Keep a note under 240 characters.");
  await rateLimit(supabase, `post:${user.id}`, 15, 3600);

  const { data, error } = await supabase
    .from("posts")
    .insert({ author_id: user.id, kind: "post", body })
    .select("id")
    .single();
  if (error) throw dbFail(error, "Your note could not be pinned.");

  if (isAdmin) {
    const { error: pinError } = await supabase
      .from("notice_items")
      .upsert({ source: "post", post_id: data.id, origin: "admin", status: "published", created_by: user.id }, { onConflict: "post_id" });
    if (pinError) {
      await supabase.from("posts").delete().eq("id", data.id);
      throw fail(pinError.message);
    }
    refresh(data.id);
    return "published";
  }
  const { data: status, error: suggestError } = await supabase.rpc("suggest_for_noticeboard", { p_post: data.id });
  if (suggestError) {
    // e.g. the daily suggestion limit: take the note back rather than leave a stray post.
    await supabase.from("posts").delete().eq("id", data.id);
    throw fail(suggestError.message);
  }
  refresh(data.id);
  return status === "published" ? "published" : "pending";
}

/** Offer one of your own posts for The Wall. An admin approves it. */
export async function suggestForWall(postId: string) {
  const { supabase } = await actionMember();
  const { data, error } = await supabase.rpc("suggest_for_noticeboard", { p_post: postId });
  if (error) throw dbFail(error, "That could not be suggested for The Wall.");
  return data as string;
}
