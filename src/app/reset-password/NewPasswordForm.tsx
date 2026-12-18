"use client";

import { useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import Icon from "@/components/v2/Icon";

const MIN = 8;

// A rough strength guide, not a rule: length and variety of characters.
function strength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: "" };
  let s = 0;
  if (pw.length >= MIN) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < MIN) s = Math.min(s, 1);
  const score = s as 0 | 1 | 2 | 3 | 4;
  return { score, label: ["Too short", "Weak", "Fair", "Good", "Strong"][score] };
}

const BAR = ["bg-pin", "bg-pin", "bg-[#d98a1c]", "bg-sky", "bg-blue"];

export default function NewPasswordForm({ next = "/" }: { next?: string }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const st = useMemo(() => strength(pw), [pw]);
  const matches = confirm.length > 0 && confirm === pw;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < MIN) return setError(`Use at least ${MIN} characters.`);
    if (pw !== confirm) return setError("The two passwords do not match.");
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password: pw });
    if (error) {
      setError(
        /different from the old/i.test(error.message)
          ? "Choose a password you have not used before."
          : /weak|pwned|compromised/i.test(error.message)
            ? "That password is too easy to guess, or has appeared in a data breach. Try another."
            : error.message
      );
      setBusy(false);
      return;
    }
    setDone(true);
    setTimeout(() => {
      window.location.href = next;
    }, 1800);
  };

  if (done) {
    return (
      <div className="ob-stagger mt-8 text-center" role="status">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue text-white motion-ok:animate-[var(--animate-pin-pop)]">
          <Icon name="check" className="h-6 w-6" />
        </span>
        <p className="mt-4 font-display text-2xl">Password updated</p>
        <p className="mt-1 text-sm text-ink/70">{next === "/" ? "Taking you to your feed…" : "Taking you back to where you were…"}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="mt-7 flex flex-col gap-4">
      <div>
        <label htmlFor="new-pw" className="field-label">
          New password
        </label>
        <div className="relative">
          <input
            id="new-pw"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            autoFocus
            value={pw}
            onChange={(e) => {
              setPw(e.target.value);
              setError(null);
            }}
            className="field ob-field pr-12"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide passwords" : "Show passwords"}
            aria-pressed={show}
            className="absolute z-10 right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink"
          >
            <Icon name="eye" className={`h-4 w-4 transition-opacity ${show ? "opacity-100" : "opacity-60"}`} />
          </button>
        </div>
        <div className="mt-2 flex items-center gap-3" aria-live="polite">
          <div className="grid flex-1 grid-cols-4 gap-1">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className="h-1.5 overflow-hidden rounded-full bg-cloud">
                <span
                  className={`block h-full rounded-full transition-all duration-300 ease-[var(--ease-settle)] ${BAR[st.score]}`}
                  style={{ width: st.score >= i ? "100%" : "0%" }}
                />
              </span>
            ))}
          </div>
          <span className="w-16 text-right text-xs font-semibold text-ink/70">{st.label}</span>
        </div>
      </div>

      <div>
        <label htmlFor="confirm-pw" className="field-label">
          Type it again
        </label>
        <div className="relative">
          <input
            id="confirm-pw"
            type={show ? "text" : "password"}
            autoComplete="new-password"
            value={confirm}
            aria-invalid={confirm.length > 0 && !matches && confirm.length >= pw.length}
            onChange={(e) => {
              setConfirm(e.target.value);
              setError(null);
            }}
            className="field ob-field pr-12"
          />
          <span
            aria-hidden="true"
            className={`absolute z-10 right-3 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full bg-blue text-white transition-all duration-300 ease-[var(--ease-pop)] ${
              matches ? "scale-100 opacity-100" : "scale-50 opacity-0"
            }`}
          >
            <Icon name="check" className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      <p
        role="alert"
        className={`overflow-hidden text-sm text-pin transition-all duration-300 ease-[var(--ease-settle)] ${error ? "max-h-20 opacity-100" : "max-h-0 opacity-0"}`}
      >
        {error}
      </p>

      <button type="submit" disabled={busy} className="btn group mt-1 w-full">
        {busy ? (
          <>
            <span className="ob-spinner" aria-hidden="true" /> Saving
          </>
        ) : (
          <>
            Save new password
            <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
          </>
        )}
      </button>
    </form>
  );
}
