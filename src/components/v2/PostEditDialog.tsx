"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { said } from "@/lib/fail";
import { friendlyMessage } from "@/lib/dbError";

/**
 * Correct your own post: its title and text. Opened from the post's menu.
 * A native modal <dialog>, so focus stays inside and Escape closes it.
 */
export default function PostEditDialog({
  postId,
  initialTitle,
  initialBody,
  needsTitle,
  onSave,
  onClose,
}: {
  postId: string;
  initialTitle: string | null;
  initialBody: string;
  needsTitle: boolean;
  onSave: (postId: string, input: { title?: string | null; body: string }) => Promise<void>;
  onClose: (saved: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const id = useId();
  const [title, setTitle] = useState(initialTitle ?? "");
  const [body, setBody] = useState(initialBody);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const showTitle = needsTitle || Boolean(initialTitle);
  const changed = body.trim() !== initialBody.trim() || title.trim() !== (initialTitle ?? "").trim();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      opener?.focus?.();
    };
  }, []);

  const save = () =>
    start(async () => {
      setError(null);
      try {
        await onSave(postId, { title: showTitle ? title : null, body });
        onClose(true);
      } catch (e) {
        setError(friendlyMessage(said(e), "Your changes could not be saved."));
      }
    });

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onClose(false);
      }}
      className="sheet m-auto w-[min(40rem,calc(100vw-2rem))] p-0 text-ink backdrop:bg-[rgb(33_37_41/0.55)]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
        className="px-5 pb-5 pt-6 sm:px-6"
      >
        <h2 id={`${id}-title`} className="font-display text-xl font-bold">
          Edit your post
        </h2>
        <p className="mt-1 text-sm text-ink/75">
          Fix a typo or add a detail. The post will say &ldquo;edited&rdquo;. Photos and polls stay as they are.
        </p>
        {showTitle && (
          <label className="mt-4 block">
            <span className="field-label">Title{needsTitle && <span className="ml-1 text-pin" aria-hidden="true">*</span>}</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              required={needsTitle}
              className="field mt-1.5"
            />
          </label>
        )}
        <label className="mt-4 block">
          <span className="field-label">Your post</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={10000}
            rows={8}
            required
            autoFocus
            className="field mt-1.5 min-h-40 resize-y leading-relaxed"
          />
        </label>
        {error && (
          <p role="alert" className="mt-3 text-sm text-pin">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={() => onClose(false)} disabled={pending} className="btn btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={pending || !changed || !body.trim() || (needsTitle && !title.trim())} className="btn">
            {pending ? "Saving" : "Save changes"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
