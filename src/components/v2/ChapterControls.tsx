"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { joinChapter, leaveChapter, removeMember, reviewMember } from "@/app/chapters/actions";
import { said } from "@/lib/fail";
import { friendlyMessage } from "@/lib/dbError";
import { useConfirm } from "./ConfirmDialog";

/** Join, request, leave: the membership control in a chapter's header. */
export default function ChapterControls({
  chapterId,
  slug,
  signedIn,
  verified,
  suspended = false,
  status,
  joinPolicy,
  whatsappUrl,
}: {
  chapterId: string;
  slug: string;
  signedIn: boolean;
  verified: boolean;
  suspended?: boolean;
  status: "active" | "pending" | null;
  joinPolicy: "open" | "request";
  whatsappUrl: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dialog, ask] = useConfirm();

  const run = (fn: () => Promise<unknown>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError(friendlyMessage(said(e), "Something went wrong. Try again."));
      }
    });

  const leave = async () => {
    const { ok } = await ask({
      title: "Leave this chapter?",
      body: "You can join again later. If you are its only lead, tell the admins so join requests still get answered.",
      confirmLabel: "Leave chapter",
    });
    if (ok) run(() => leaveChapter(chapterId, slug));
  };

  if (!signedIn) {
    return (
      <Link href={`/login?next=/chapters/${slug}`} className="btn btn-lime">
        Sign in to join
      </Link>
    );
  }
  if (suspended) {
    return (
      <p className="text-sm text-ivory/75">
        Your account is suspended, so you cannot join a chapter. Contact the admins to sort it out.
      </p>
    );
  }
  if (!verified) return <p className="text-sm text-ivory/75">You can join once your account is verified.</p>;

  return (
    <div className="flex flex-wrap items-center gap-3">
      {status === null && (
        <button type="button" disabled={pending} onClick={() => run(() => joinChapter(chapterId, slug))} className="btn btn-lime">
          {pending ? "One moment" : joinPolicy === "open" ? "Join this chapter" : "Request to join"}
        </button>
      )}
      {status === "pending" && (
        <>
          <span className="stamp border-white text-white">Request sent</span>
          <button type="button" disabled={pending} onClick={() => run(() => leaveChapter(chapterId, slug))} className="text-sm font-semibold text-ivory/80 underline underline-offset-4 hover:text-ivory">
            Withdraw
          </button>
        </>
      )}
      {status === "active" && (
        <>
          <span className="stamp border-white bg-white text-brand-ink">You are a member</span>
          {whatsappUrl && (
            <a href={whatsappUrl} target="_blank" rel="noreferrer" className="btn btn-sm border-ivory/50 bg-transparent text-ivory hover:bg-ivory/10">
              WhatsApp group
            </a>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={leave}
            className="min-h-11 text-sm font-semibold text-ivory/80 underline underline-offset-4 hover:text-ivory"
          >
            Leave
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="w-full text-sm text-[#ffffff]">
          {error}
        </p>
      )}
      {dialog}
    </div>
  );
}

/** Lead/admin controls on one member row. */
export function MemberReview({
  chapterId,
  slug,
  profileId,
  mode,
}: {
  chapterId: string;
  slug: string;
  profileId: string;
  mode: "pending" | "active";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<{ ok?: string; error?: string }>({});
  const [dialog, ask] = useConfirm();
  const run = (fn: () => Promise<unknown>, done?: string) =>
    start(async () => {
      setStatus({});
      try {
        await fn();
        if (done) setStatus({ ok: done });
        router.refresh();
      } catch (e) {
        setStatus({ error: friendlyMessage(said(e), "Something went wrong. Try again.") });
      }
    });
  const note = (
    <span role="status" className={`text-sm ${status.error ? "text-pin" : "text-ink/75"}`}>
      {status.error ?? status.ok}
    </span>
  );

  if (mode === "pending") {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} onClick={() => run(() => reviewMember(chapterId, slug, profileId, true))} className="btn btn-sm">
          Approve
        </button>
        <button type="button" disabled={pending} onClick={() => run(() => reviewMember(chapterId, slug, profileId, false), "Declined")} className="btn btn-ghost btn-sm">
          Decline
        </button>
        {note}
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          const { ok } = await ask({ title: "Remove this member from the chapter?", body: "They can ask to join again later.", confirmLabel: "Remove", danger: true });
          if (ok) run(() => removeMember(chapterId, slug, profileId), "Removed");
        }}
        className="min-h-11 text-sm font-semibold text-ink/75 hover:text-pin"
      >
        Remove
      </button>
      {note}
      {dialog}
    </span>
  );
}
