"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

// An accessible confirmation dialog for the admin console, built on the native
// <dialog> element: it is modal, traps focus, closes on Escape, and returns
// focus to whatever opened it. Admin pages only.
//
//   const { confirm, dialog } = useConfirm();
//   if (await confirm({ title: "Delete this photo?", confirmLabel: "Delete", tone: "danger" })) ...
//   return <>{...}{dialog}</>;

export type ConfirmOptions = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" for deletes, bans and anything that cannot be undone. */
  tone?: "danger" | "default";
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  onClose,
}: ConfirmOptions & { open: boolean; onClose: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const settled = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      settled.current = false;
      d.showModal();
      // The safe choice has focus, so a stray Enter never confirms.
      cancelRef.current?.focus();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  const finish = (ok: boolean) => {
    if (settled.current) return;
    settled.current = true;
    onClose(ok);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={body ? bodyId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        finish(false);
      }}
      onClick={(e) => {
        // A click on the backdrop (the dialog element itself) cancels.
        if (e.target === ref.current) finish(false);
      }}
      className="keep-day m-auto w-[min(28rem,calc(100vw-2rem))] rounded-md border border-ink/15 bg-paper p-0 text-ink shadow-xl backdrop:bg-black/50"
    >
      <div className="p-5">
        <h2 id={titleId} className="font-display text-xl font-bold text-ink">
          {title}
        </h2>
        {body && (
          <div id={bodyId} className="mt-2 text-sm leading-relaxed text-ink/80">
            {body}
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" className="btn btn-ghost btn-sm" onClick={() => finish(false)}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === "danger" ? "btn btn-danger btn-sm" : "btn btn-sm"}
            onClick={() => finish(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** A promise-based confirm. Render `dialog` once in the component. */
export function useConfirm() {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback(
    (opts: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending({ ...opts, resolve });
      }),
    []
  );

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      title={pending?.title ?? ""}
      body={pending?.body}
      confirmLabel={pending?.confirmLabel}
      cancelLabel={pending?.cancelLabel}
      tone={pending?.tone}
      onClose={(ok) => {
        pending?.resolve(ok);
        setPending(null);
      }}
    />
  );

  return { confirm, dialog };
}
