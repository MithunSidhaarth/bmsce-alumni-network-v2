"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate } from "@/lib/verification";
import Icon from "@/components/v2/Icon";
import { useBackForwardReset } from "@/lib/useBackForwardReset";
import { useTypingPlaceholder } from "@/components/v2/Typewriter";

// Email sign-in for existing members: a one-time login link (default) or a
// password, plus "Forgot password?". All three go through Supabase Auth and
// come back through /auth/callback, which exchanges the code for a session.
//
// Messages never say whether an address has an account: "if there is an
// account" wording, so this form cannot be used to test who is a member.

type View = "link" | "password" | "forgot";
type Sent = { kind: "link" | "reset"; email: string };

const RESEND_AFTER = 45;

function callbackUrl(params: Record<string, string>) {
  const q = new URLSearchParams(params);
  return `${window.location.origin}/auth/callback?${q.toString()}`;
}

export default function EmailSignIn({ userType, next }: { userType: "alumni" | "student"; next: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("link");
  const [email, setEmail] = useState("");
  const emailHint = useTypingPlaceholder(["you@gmail.com", "you@outlook.com", "you@yahoo.com", "you@company.com"], open && !email);
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [wait, setWait] = useState(0);

  const joinParams = new URLSearchParams();
  if (userType === "student") joinParams.set("as", "student");
  if (next !== "/") joinParams.set("next", next);
  const joinHref = joinParams.toString() ? `/join?${joinParams.toString()}` : "/join";

  // Resend countdown after a link or reset email goes out.
  useBackForwardReset(() => setBusy(false));

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const switchTo = (v: View) => {
    setView(v);
    setError(null);
  };

  const friendly = (message: string) =>
    /rate|too many|security purposes/i.test(message)
      ? "Too many emails in a short time. Wait a minute and try again."
      : /invalid login credentials/i.test(message)
        ? "That email and password do not match. Try a login link instead, or reset your password."
        : /email not confirmed/i.test(message)
          ? "Confirm your email address first: open the link we sent when you joined."
          : message;

  const sendLink = async (to: string) => {
    const params: Record<string, string> = { as: userType };
    if (next !== "/") params.next = next;
    const { error } = await createClient().auth.signInWithOtp({
      email: to,
      // Members join with Google or LinkedIn; a login link never creates an account.
      options: { shouldCreateUser: false, emailRedirectTo: callbackUrl(params) },
    });
    // "Signups not allowed" means no account: answer exactly as if one existed.
    if (error && !/signups? not allowed|user not found/i.test(error.message)) throw error;
  };

  const sendReset = async (to: string) => {
    const { error } = await createClient().auth.resetPasswordForEmail(to, {
      // Keep where they were going (a QR check-in, say) for after the reset.
      redirectTo: callbackUrl({
        type: "recovery",
        next: next === "/" ? "/reset-password" : `/reset-password?next=${encodeURIComponent(next)}`,
      }),
    });
    if (error) throw error;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      setError("Enter the email address you sign in with.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (view === "password") {
        const supabase = createClient();
        const { data, error } = await supabase.auth.signInWithPassword({ email: to, password });
        if (error) throw error;
        const { data: profile } = await supabase.from("profiles").select("onboarded").eq("id", data.user.id).single();
        // Full navigation so the server picks up the new session cookie.
        window.location.href = profile?.onboarded
          ? (await verificationGate(supabase, data.user, next)) ?? next
          : onboardingPath(userType, next);
        return;
      }
      if (view === "link") await sendLink(to);
      else await sendReset(to);
      setSent({ kind: view === "link" ? "link" : "reset", email: to });
      setWait(RESEND_AFTER);
      setBusy(false);
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : "Something went wrong. Please try again."));
      setBusy(false);
    }
  };

  const resend = async () => {
    if (!sent || wait > 0) return;
    setBusy(true);
    setError(null);
    try {
      if (sent.kind === "link") await sendLink(sent.email);
      else await sendReset(sent.email);
      setWait(RESEND_AFTER);
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : "Could not resend."));
    }
    setBusy(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group mt-1 inline-flex min-h-11 items-center justify-center gap-2 font-sans text-sm text-ink/70 transition-colors hover:text-ink"
      >
        <Icon name="mail" className="h-4 w-4 transition-transform duration-200 group-hover:-rotate-6" />
        <span className="underline underline-offset-4">Sign in with email instead</span>
      </button>
    );
  }

  // ---- "Check your inbox" ---------------------------------------------------
  if (sent) {
    return (
      <div className="ob-stagger mt-2 rounded-box border border-ink/10 bg-paper px-5 py-6 text-center shadow-[var(--shadow-sheet)]">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue/10 text-blue motion-ok:animate-[var(--animate-pin-pop)]">
          <Icon name="mail" className="h-6 w-6" />
        </span>
        <p className="mt-4 font-display text-2xl leading-tight">Check your inbox</p>
        <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-ink/70">
          If there is an account for <span className="font-semibold text-ink">{sent.email}</span>, we have sent{" "}
          {sent.kind === "link" ? "a link that signs you straight in" : "a link to set a new password"}. It works once, for
          about an hour.
        </p>
        <p className="mt-3 text-xs text-ink/75">Open it in this browser. Nothing there? Check spam or promotions.</p>
        {sent.kind === "link" && (
          <p className="mt-3 text-sm text-ink/75">
            New here? A login link only goes to existing accounts.{" "}
            <Link href={joinHref} className="font-semibold text-blue underline underline-offset-4">
              Join the Network
            </Link>
          </p>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-pin">{error}</p>}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={resend} disabled={busy || wait > 0} className="btn btn-ghost btn-sm min-w-[8.5rem] tabular-nums">
            {busy ? <span className="ob-spinner !border-ink/20 !border-t-ink" aria-hidden="true" /> : <Icon name="send" className="h-3.5 w-3.5" />}
            {wait > 0 ? `Resend in ${wait}s` : "Resend email"}
          </button>
          <button
            type="button"
            onClick={() => {
              setSent(null);
              setError(null);
            }}
            className="btn btn-ghost btn-sm"
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  // ---- The form -------------------------------------------------------------
  const tabs: { key: Exclude<View, "forgot">; label: string; icon: "spark" | "lock" }[] = [
    { key: "link", label: "Login link", icon: "spark" },
    { key: "password", label: "Password", icon: "lock" },
  ];

  return (
    <form onSubmit={submit} noValidate className="mt-2 flex flex-col gap-3">
      {view !== "forgot" ? (
        <div role="tablist" aria-label="How to sign in" className="keep-day relative grid grid-cols-2 rounded-full border border-ink/12 bg-ivory-dim p-1">
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-paper shadow-[0_1px_3px_rgb(33_37_41/0.15)] transition-transform duration-300 ease-[var(--ease-settle)]"
            style={{ transform: view === "password" ? "translateX(100%)" : "none" }}
          />
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={view === t.key}
              onClick={() => switchTo(t.key)}
              className={`relative z-10 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors duration-200 ${
                view === t.key ? "text-ink" : "text-ink/70 hover:text-ink"
              }`}
            >
              <Icon name={t.icon} className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="ob-step-next">
          <button type="button" onClick={() => switchTo("password")} className="group inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-ink/70 hover:text-ink">
            <Icon name="back" className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
            Back to sign in
          </button>
          <p className="mt-2 font-display text-xl leading-tight">Reset your password</p>
          <p className="mt-1 text-sm text-ink/70">We will email you a link to choose a new one.</p>
        </div>
      )}

      <div key={view} className={view === "forgot" ? "flex flex-col gap-3" : "ob-stagger flex flex-col gap-3"}>
        <label className="sr-only" htmlFor="email-signin">
          Email
        </label>
        <div className="keep-day relative">
          <Icon name="mail" className="pointer-events-none absolute z-10 left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/75" />
          <input
            id="email-signin"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoFocus
            placeholder={emailHint}
            value={email}
            aria-invalid={Boolean(error) && view !== "password"}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            className="field ob-field pl-10"
          />
        </div>

        {view === "password" && (
          <>
            <label className="sr-only" htmlFor="password-signin">
              Password
            </label>
            <div className="keep-day relative">
              <Icon name="lock" className="pointer-events-none absolute z-10 left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/75" />
              <input
                id="password-signin"
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                className="field ob-field pl-10 pr-12"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? "Hide password" : "Show password"}
                aria-pressed={showPw}
                className="absolute z-10 right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink"
              >
                <Icon name="eye" className={`h-4 w-4 transition-opacity ${showPw ? "opacity-100" : "opacity-60"}`} />
              </button>
            </div>
            <button type="button" onClick={() => switchTo("forgot")} className="-mt-1 self-end text-xs font-semibold text-oxblood underline underline-offset-4 hover:no-underline">
              Forgot password?
            </button>
          </>
        )}

        {view === "link" && (
          <p className="-mt-1 text-xs leading-relaxed text-ink/75">
            No password needed: we email you a link that signs you in. Works for accounts made with Google or LinkedIn too.
          </p>
        )}

        <p
          role="alert"
          aria-live="polite"
          className={`overflow-hidden text-sm text-pin transition-all duration-300 ease-[var(--ease-settle)] ${error ? "max-h-20 opacity-100" : "max-h-0 opacity-0"}`}
        >
          {error}
        </p>

        <button type="submit" disabled={busy} className="btn group w-full">
          {busy ? (
            <>
              <span className="ob-spinner" aria-hidden="true" />
              {view === "password" ? "Signing in" : "Sending"}
            </>
          ) : (
            <>
              {view === "link" ? "Email me a login link" : view === "password" ? "Sign in" : "Send reset link"}
              <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </>
          )}
        </button>
      </div>
    </form>
  );
}
