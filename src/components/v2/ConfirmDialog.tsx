"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * An in-page confirm (and optional short answer) box, in place of
 * window.confirm and window.prompt. Those look off-brand and are switched off
 * inside some in-app browsers (LinkedIn, Instagram, WhatsApp), where the
 * action then silently does nothing.
 *
 * It is a native <dialog> opened with showModal(): focus moves into it and
 * stays there, Escape or a click outside cancels, and focus goes back to
 * whatever opened it.
 *
 *   const [dialog, ask] = useConfirm();
 *   const { ok } = await ask({ title: "Delete this post?", confirmLabel: "Delete", danger: true });
 *   ...
 *   return <>{dialog}...</>;
 */
export type ConfirmOptions = {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** A red confirm button, for things that cannot be undone. */
  danger?: boolean;
  /** Ask for a short, optional note as well (a report reason, say). */
  input?: { label: string; placeholder?: string; maxLength?: number };
};
export type ConfirmAnswer = { ok: boolean; text: string };

export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((a: ConfirmAnswer) => void) | null>(null);

  const ask = useCallback(
    (o: ConfirmOptions) =>
      new Promise<ConfirmAnswer>((resolve) => {
        resolver.current?.({ ok: false, text: "" });
        resolver.current = resolve;
        setOptions(o);
      }),
    []
  );
  const answer = useCallback((a: ConfirmAnswer) => {
    resolver.current?.(a);
    resolver.current = null;
    setOptions(null);
  }, []);

  const dialog = options ? <ConfirmDialog options={options} onAnswer={answer} /> : null;
  return [dialog, ask] as const;
}

function ConfirmDialog({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (a: ConfirmAnswer) => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [text, setText] = useState("");
  const id = useId();
  const { title, body, confirmLabel = "OK", cancelLabel = "Cancel", danger = false, input } = options;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => {
      if (d?.open) d.close();
      opener?.focus?.();
    };
  }, []);

  const cancel = () => onAnswer({ ok: false, text: "" });

  return (
    <dialog
      ref={ref}
      aria-labelledby={`${id}-title`}
      aria-describedby={body ? `${id}-body` : undefined}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onClick={(e) => {
        // A click on the dimmed backdrop lands on the dialog element itself.
        if (e.target === e.currentTarget) cancel();
      }}
      className="sheet m-auto w-[min(28rem,calc(100vw-2rem))] p-0 text-ink backdrop:bg-[rgb(33_37_41/0.55)]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAnswer({ ok: true, text: text.trim() });
        }}
        className="px-6 pb-5 pt-6"
      >
        <h2 id={`${id}-title`} className="font-display text-xl font-bold leading-tight">
          {title}
        </h2>
        {body && (
          <div id={`${id}-body`} className="mt-2 text-[0.9375rem] leading-relaxed text-ink/80">
            {body}
          </div>
        )}
        {input && (
          <label className="mt-4 block">
            <span className="field-label">{input.label}</span>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, input.maxLength ?? 500))}
              placeholder={input.placeholder}
              rows={3}
              autoFocus
              className="field mt-1.5 min-h-24 resize-y"
            />
          </label>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={cancel} autoFocus={!input} className="btn btn-ghost">
            {cancelLabel}
          </button>
          <button type="submit" className={danger ? "btn btn-danger" : "btn"}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
