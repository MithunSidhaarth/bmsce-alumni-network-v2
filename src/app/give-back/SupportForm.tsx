"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { SUPPORT_KINDS } from "@/lib/support";
import { submitSupportOffer, type SupportFormState } from "./actions";

const FIELD =
  "w-full rounded-xl border border-ink/25 bg-ivory px-4 py-3 font-sans text-base text-ink placeholder:text-ink/70 focus:border-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const LABEL = "font-sans text-xs font-medium uppercase tracking-[0.16em] text-ink/75";

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn self-start disabled:opacity-60">
      {pending ? "Sending" : "Send my offer"}
    </button>
  );
}

export default function SupportForm({ defaultKind }: { defaultKind?: string }) {
  const [state, run] = useActionState<SupportFormState, FormData>(submitSupportOffer, null);

  if (state?.ok) {
    return (
      <p role="status" className="mt-8 max-w-xl rounded-2xl border border-ink/20 bg-ivory p-6 font-sans text-base text-ink/80">
        {state.ok}
      </p>
    );
  }

  const initial = SUPPORT_KINDS.some((k) => k.value === defaultKind) ? defaultKind : undefined;

  return (
    <form action={run} className="mt-8 flex max-w-xl flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className={LABEL}>How would you like to help? *</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {SUPPORT_KINDS.map((k, i) => (
            <label
              key={k.value}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-ink/25 px-4 py-3 font-sans text-base text-ink has-[:checked]:border-ink has-[:checked]:bg-ink/[0.06]"
            >
              <input
                type="radio"
                name="kind"
                value={k.value}
                required
                defaultChecked={initial ? initial === k.value : i === 0}
                className="h-4 w-4 accent-[#016ed2]"
              />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-2">
        <span className={LABEL}>Details *</span>
        <textarea
          name="details"
          required
          minLength={10}
          maxLength={2000}
          rows={5}
          placeholder="What you have in mind, roughly when, and anything the office should know."
          className={FIELD}
        />
      </label>
      <label className="flex flex-col gap-2">
        <span className={LABEL}>Company or organisation (optional)</span>
        <input name="organisation" maxLength={200} className={FIELD} />
      </label>
      <label className="flex flex-col gap-2">
        <span className={LABEL}>Best way or time to reach you (optional)</span>
        <input name="contact_note" maxLength={200} placeholder="We will write to your account email by default." className={FIELD} />
      </label>
      {state?.error && (
        <p role="alert" className="font-sans text-sm font-semibold text-ink">
          {state.error}
        </p>
      )}
      <SendButton />
    </form>
  );
}
