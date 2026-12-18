"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";

export type ActionState = { ok?: string; error?: string } | null;
export type FormAction = (prev: ActionState, data: FormData) => Promise<ActionState>;

/**
 * A plain <form> wired to a server action. The action returns a message
 * instead of throwing, so the result shows up next to the button and the
 * page never falls into an error screen over a validation problem.
 */
export default function AdminForm({
  action,
  children,
  className = "",
  hidden,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  /** Hidden fields, as name -> value. */
  hidden?: Record<string, string | number | boolean | null | undefined>;
}) {
  const [state, run] = useActionState(action, null);
  return (
    <form action={run} className={className}>
      {hidden &&
        Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v == null ? "" : String(v)} />)}
      {children}
      {state?.error && (
        <p role="alert" className="mt-2 basis-full text-sm text-pin">
          {state.error}
        </p>
      )}
      {state?.ok && (
        <p role="status" className="mt-2 basis-full text-sm text-forest">
          {state.ok}
        </p>
      )}
    </form>
  );
}

export function Submit({
  children,
  className = "btn btn-sm",
  confirm,
  confirmLabel,
  danger,
  name,
  value,
}: {
  children: ReactNode;
  className?: string;
  /** Ask before submitting (destructive or far-reaching actions). */
  confirm?: string;
  /** The confirm button's text; defaults to the button's own text when it is a string. */
  confirmLabel?: string;
  /** Red confirm button: deletes, bans and anything that cannot be undone. */
  danger?: boolean;
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="submit"
        name={name}
        value={value}
        disabled={pending}
        className={className}
        onClick={(e) => {
          if (!confirm) return;
          e.preventDefault();
          setAsking(true);
        }}
      >
        {pending ? "Working" : children}
      </button>
      {confirm && (
        <ConfirmDialog
          open={asking}
          title={confirm}
          confirmLabel={confirmLabel ?? (typeof children === "string" ? children : "Confirm")}
          tone={danger || /btn-danger|text-pin/.test(className) ? "danger" : "default"}
          onClose={(ok) => {
            setAsking(false);
            const b = button.current;
            if (ok && b?.form) {
              // Submit with this button as the submitter, so its name/value go
              // along. requestSubmit does not fire this click handler again.
              b.form.requestSubmit(b);
            }
          }}
        />
      )}
    </>
  );
}
