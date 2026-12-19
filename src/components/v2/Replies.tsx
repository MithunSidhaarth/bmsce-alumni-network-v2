"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addComment, deleteComment, setFollow, toggleCommentLike } from "@/app/posts/actions";
import { reportContent } from "@/app/moderation/actions";
import { plural, timeAgo } from "@/lib/format";
import type { Mention } from "@/lib/types";
import Avatar from "./Avatar";
import Icon from "./Icon";
import MentionTextarea, { mentionsIn } from "./MentionTextarea";
import RichText from "./RichText";
import { said } from "@/lib/fail";
import { friendlyMessage } from "@/lib/dbError";
import { alumniLine } from "@/lib/alumniLine";
import { useConfirm } from "./ConfirmDialog";

export type Reply = {
  id: string;
  body: string;
  mentions?: Mention[];
  created_at: string;
  author_id: string | null;
  author: {
    id: string;
    full_name: string | null;
    photo_url: string | null;
    user_type: string;
    graduation_year: number | null;
    branch?: string | null;
  } | null;
  likes: number;
  liked: boolean;
  /** Hidden by a moderator: only its author and admins still see it. */
  is_hidden?: boolean;
};

export default function Replies({
  postId,
  replies,
  me,
  following,
}: {
  postId: string;
  replies: Reply[];
  me: { id: string; full_name: string | null; photo_url: string | null; isAdmin: boolean };
  following: boolean;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [dialog, ask] = useConfirm();
  // Likes move the moment you tap; the server catches up quietly.
  const [likeState, setLikeState] = useState<Record<string, { liked: boolean; likes: number }>>({});
  const [likeError, setLikeError] = useState<{ id: string; text: string } | null>(null);

  const run = (fn: () => Promise<unknown>, after?: () => void) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        after?.();
        router.refresh();
      } catch (e) {
        setError(friendlyMessage(said(e), "Something went wrong. Try again."));
      }
    });

  const like = async (r: Reply) => {
    const before = likeState[r.id] ?? { liked: r.liked, likes: r.likes };
    const next = { liked: !before.liked, likes: Math.max(0, before.likes + (before.liked ? -1 : 1)) };
    setLikeError(null);
    setLikeState((all) => ({ ...all, [r.id]: next }));
    try {
      await toggleCommentLike(r.id, postId);
    } catch (e) {
      setLikeState((all) => ({ ...all, [r.id]: before }));
      setLikeError({ id: r.id, text: friendlyMessage(said(e), "That like didn't save. Try again.") });
    }
  };

  const remove = async (r: Reply) => {
    const { ok } = await ask({ title: "Delete this reply?", body: "This cannot be undone.", confirmLabel: "Delete reply", danger: true });
    if (ok) run(() => deleteComment(r.id, postId));
  };

  const report = async (r: Reply) => {
    const { ok, text } = await ask({
      title: "Report this reply?",
      body: "The admins will look at it. Tell them what is wrong if you like.",
      input: { label: "What is wrong (optional)", maxLength: 500 },
      confirmLabel: "Send report",
    });
    if (ok) run(() => reportContent("comment", r.id, text), () => setNote("Reported. Thank you."));
  };

  return (
    <section id="replies" aria-labelledby="replies-title" className="mt-8 scroll-mt-24">
      <div className="flex items-center justify-between gap-3">
        <h2 id="replies-title" className="font-display text-xl">
          {replies.length === 0 ? "No replies yet" : plural(replies.length, "reply", "replies")}
        </h2>
        <button
          type="button"
          aria-pressed={following}
          disabled={pending}
          onClick={() => run(() => setFollow(postId, !following))}
          className="chip"
          data-active={following}
        >
          <Icon name="bell" className="h-4 w-4" />
          {following ? "Following" : "Follow"}
        </button>
      </div>

      {replies.length > 0 && (
        <ol className="mt-5 flex flex-col gap-5">
          {replies.map((r) => {
            const l = likeState[r.id] ?? { liked: r.liked, likes: r.likes };
            return (
            <li key={r.id} className={`flex gap-3 ${r.is_hidden ? "opacity-70" : ""}`}>
              <Avatar name={r.author?.full_name} src={r.author?.photo_url} size={36} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="rounded-[4px_14px_14px_14px] border border-ink/10 bg-paper px-4 py-3">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    {r.author ? (
                      <Link href={`/directory/${r.author.id}`} className="font-semibold underline">
                        {r.author.full_name ?? "Member"}
                      </Link>
                    ) : (
                      <span className="font-semibold text-ink/70">Former member</span>
                    )}
                    <span className="text-sm text-ink/75">
                      {alumniLine(r.author)}
                      {r.is_hidden && " · hidden by a moderator"}
                    </span>
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed">
                    <RichText text={r.body} mentions={r.mentions} />
                  </p>
                </div>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 pl-1 text-sm text-ink/75">
                  <time dateTime={r.created_at} suppressHydrationWarning>{timeAgo(r.created_at)}</time>
                  <button
                    type="button"
                    aria-pressed={l.liked}
                    onClick={() => like(r)}
                    className={`min-h-11 px-2 font-semibold hover:text-ink ${l.liked ? "text-tangerine" : ""}`}
                  >
                    {l.liked ? "Liked" : "Like"}
                    {l.likes > 0 && <span className="ml-1 font-mono">{l.likes}</span>}
                  </button>
                  {(r.author_id === me.id || me.isAdmin) && (
                    <button type="button" disabled={pending} onClick={() => remove(r)} className="min-h-11 px-2 font-semibold hover:text-pin">
                      Delete
                    </button>
                  )}
                  {r.author_id !== me.id && !me.isAdmin && (
                    <button type="button" disabled={pending} onClick={() => report(r)} className="min-h-11 px-2 font-semibold hover:text-ink">
                      Report
                    </button>
                  )}
                </p>
                {likeError?.id === r.id && (
                  <p role="alert" className="pl-1 text-sm text-pin">
                    {likeError.text}
                  </p>
                )}
              </div>
            </li>
            );
          })}
        </ol>
      )}

      <form
        className="mt-7 flex gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addComment(postId, body, null, mentionsIn(body, mentions).map((m) => ({ id: m.id }))),
            () => {
              setBody("");
              setMentions([]);
            }
          );
        }}
      >
        <Avatar name={me.full_name} src={me.photo_url} size={36} className="mt-1" />
        <div className="min-w-0 flex-1">
          <label htmlFor="reply-body" className="sr-only">
            Write a reply
          </label>
          <MentionTextarea
            id="reply-body"
            value={body}
            onValue={setBody}
            mentions={mentions}
            onMentions={setMentions}
            rows={3}
            maxLength={5000}
            placeholder="Write a reply. Type @ to mention someone."
            className="field resize-y"
          />
          <div className="mt-2 flex items-center gap-3">
            <button type="submit" disabled={pending || !body.trim()} className="btn btn-sm">
              {pending ? "Sending" : "Reply"}
            </button>
            <p role="status" className="text-sm text-ink/75">
              {note}
            </p>
            {error && (
              <p role="alert" className="text-sm text-pin">
                {error}
              </p>
            )}
          </div>
        </div>
      </form>
      {dialog}
    </section>
  );
}
