"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import Icon from "@/components/v2/Icon";
import { useBackForwardReset } from "@/lib/useBackForwardReset";
import { useTypingPlaceholder } from "@/components/v2/Typewriter";

// Join with any email address (Gmail, Hotmail, Yahoo, a work address...).
// Supabase sends a confirmation link; the account only works once it is
// confirmed, and an admin reviews it before the member is verified. A
// @bmsce.ac.in address is the one exception: confirming it proves the member
// is a current student, as with Google sign-in on a college account.

const MIN = 8;
const RESEND_AFTER = 45;

function strength(pw: string) {
  let s = 0;
  if (pw.length >= MIN) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < MIN) s = Math.min(s, 1);
  return s;
}
const BAR = ["bg-pin", "bg-pin", "bg-[#d98a1c]", "bg-sky", "bg-blue"];
const LABEL = ["Too short", "Weak", "Fair", "Good", "Strong"];

export default function EmailSignUp({ userType, next }: { userType: "alumni" | "student"; next: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const emailHint = useTypingPlaceholder(["you@hotmail.com", "you@yahoo.com", "you@outlook.com", "you@gmail.com"], open && !email);
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: "name" | "email" | "pw"; text: string } | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const score = useMemo(() => strength(pw), [pw]);

  useBackForwardReset(() => setBusy(false));

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const redirect = () => {
    const q = new URLSearchParams({ as: userType });
    if (next !== "/") q.set("next", next);
    return `${window.location.origin}/auth/callback?${q.toString()}`;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!name.trim()) return setError({ field: "name", text: "Tell us your name." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return setError({ field: "email", text: "Enter a valid email address." });
    if (pw.length < MIN) return setError({ field: "pw", text: `Use at least ${MIN} characters.` });
    setBusy(true);
    setError(null);
    const { data, error } = await createClient().auth.signUp({
      email: to,
      password: pw,
      options: { emailRedirectTo: redirect(), data: { full_name: name.trim() } },
    });
    setBusy(false);
    if (error) {
      const m = error.message;
      setError(
        /rate|too many|security purposes/i.test(m)
          ? { text: "Too many attempts in a short time. Wait a minute and try again." }
          : /weak|pwned|compromised/i.test(m)
            ? { field: "pw", text: "That password is too easy to guess, or has appeared in a data breach. Try another." }
            : /signups? not allowed|disabled/i.test(m)
              ? { text: "Email sign-up is switched off just now. Use Google or LinkedIn, or try again later." }
              : { text: m }
      );
      return;
    }
    // Confirmation must be on: an account is only trusted once its owner has
    // opened the link. If the project ever hands back a session straight
    // away, confirmation is off; fail closed rather than sign in on an
    // address nobody has proven (security-2 C1).
    if (data.session) {
      await createClient().auth.signOut({ scope: "local" });
      setError({ text: "Email sign-up is unavailable just now. Use Google or LinkedIn, or try again later." });
      return;
    }
    // An address that already has an account (email, Google or LinkedIn)
    // comes back as a user with no identities, and no email is sent.
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setExisting(to);
      return;
    }
    setSent(to);
    setWait(RESEND_AFTER);
  };

  const resend = async () => {
    if (!sent || wait > 0) return;
    setBusy(true);
    const { error } = await createClient().auth.resend({ type: "signup", email: sent, options: { emailRedirectTo: redirect() } });
    setBusy(false);
    if (error) setError({ text: /rate|too many|security/i.test(error.message) ? "Wait a minute before asking again." : error.message });
    else setWait(RESEND_AFTER);
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="auth-btn">
        <span className="auth-mark">
          <Icon name="mail" className="h-[1.1rem] w-[1.1rem]" />
        </span>
        <span>
          Sign up with any email
          <span className="block text-xs font-normal text-ink/75">Hotmail, Yahoo, Outlook or anything else</span>
        </span>
        <Icon name="arrow" className="auth-go h-4 w-4" />
      </button>
    );
  }

  if (existing) {
    const loginParams = new URLSearchParams();
    if (userType === "student") loginParams.set("as", "student");
    if (next !== "/") loginParams.set("next", next);
    const loginHref = loginParams.toString() ? `/login?${loginParams.toString()}` : "/login";
    return (
      <div className="ob-stagger rounded-box border border-ink/10 bg-paper px-5 py-7 text-center shadow-[var(--shadow-sheet)]" role="status">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue/10 text-blue">
          <Icon name="mail" className="h-6 w-6" />
        </span>
        <p className="mt-4 font-display text-2xl leading-tight">You may already have an account</p>
        <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-ink/70">
          <span className="font-semibold text-ink">{existing}</span> looks like it is already registered, so we did not send a
          new link. Sign in instead: with Google or LinkedIn if that is how you joined, or with an email link. Forgot your
          password? Reset it from the sign-in page.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Link href={loginHref} className="btn btn-sm">
            Sign in
            <Icon name="arrow" className="h-4 w-4" />
          </Link>
          <button type="button" onClick={() => { setExisting(null); setError(null); }} className="btn btn-ghost btn-sm">
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  if (sent) {
    return (
      <div className="ob-stagger rounded-box border border-ink/10 bg-paper px-5 py-7 text-center shadow-[var(--shadow-sheet)]" role="status">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue/10 text-blue motion-ok:animate-[var(--animate-pin-pop)]">
          <Icon name="mail" className="h-6 w-6" />
        </span>
        <p className="mt-4 font-display text-2xl leading-tight">Confirm your email</p>
        <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-ink/70">
          We sent a link to <span className="font-semibold text-ink">{sent}</span>. Open it to finish creating your account.
        </p>
        <ol className="mx-auto mt-5 flex max-w-xs flex-col gap-2 text-left text-sm">
          {[
            ["Confirm your email", "Open the link we just sent."],
            ["Complete your profile", "Two minutes: year, branch, city."],
            ["Get approved", "Our admin team checks you are BMSCE, usually within a day."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold ${i === 0 ? "bg-blue text-white" : "bg-cloud text-ink/70"}`}>{i + 1}</span>
              <span>
                <span className="font-semibold">{t}.</span> <span className="text-ink/70">{d}</span>
              </span>
            </li>
          ))}
        </ol>
        {error && <p role="alert" className="mt-4 text-sm text-pin">{error.text}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={resend} disabled={busy || wait > 0} className="btn btn-ghost btn-sm min-w-[8.5rem] tabular-nums">
            <Icon name="send" className="h-3.5 w-3.5" />
            {wait > 0 ? `Resend in ${wait}s` : "Resend email"}
          </button>
          <button type="button" onClick={() => { setSent(null); setError(null); }} className="btn btn-ghost btn-sm">
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="ob-step-next flex flex-col gap-3 rounded-box border border-ink/10 bg-paper p-5 shadow-[var(--shadow-sheet)]">
      <div className="flex items-center justify-between">
        <p className="font-display text-lg leading-tight">Sign up with email</p>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink">
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>
      <div className="ob-stagger flex flex-col gap-3">
        <div>
          <label htmlFor="su-name" className="field-label">Full name</label>
          <input id="su-name" autoComplete="name" autoFocus value={name} aria-invalid={error?.field === "name"} onChange={(e) => { setName(e.target.value); setError(null); }} className="field ob-field" placeholder="Ananya Rao" />
        </div>
        <div>
          <label htmlFor="su-email" className="field-label">Email</label>
          <input id="su-email" type="email" inputMode="email" autoComplete="email" value={email} aria-invalid={error?.field === "email"} onChange={(e) => { setEmail(e.target.value); setError(null); }} className="field ob-field" placeholder={emailHint} />
          <p className="mt-1.5 text-xs text-ink/75">Any address works: Gmail, Outlook, Yahoo, a work email.</p>
        </div>
        <div>
          <label htmlFor="su-pw" className="field-label">Password</label>
          <div className="relative">
            <input id="su-pw" type={show ? "text" : "password"} autoComplete="new-password" value={pw} aria-invalid={error?.field === "pw"} onChange={(e) => { setPw(e.target.value); setError(null); }} className="field ob-field pr-12" />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="absolute z-10 right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink">
              <Icon name="eye" className={`h-4 w-4 transition-opacity ${show ? "opacity-100" : "opacity-60"}`} />
            </button>
          </div>
          <div className={`mt-2 flex items-center gap-3 transition-opacity duration-300 ${pw ? "opacity-100" : "opacity-0"}`} aria-live="polite">
            <div className="grid flex-1 grid-cols-4 gap-1">
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className="h-1.5 overflow-hidden rounded-full bg-cloud">
                  <span className={`block h-full rounded-full transition-all duration-300 ease-[var(--ease-settle)] ${BAR[score]}`} style={{ width: score >= i ? "100%" : "0%" }} />
                </span>
              ))}
            </div>
            <span className="w-16 text-right text-xs font-semibold text-ink/75">{pw ? LABEL[score] : ""}</span>
          </div>
        </div>
        <p
          role="alert"
          className={`overflow-hidden text-sm text-pin transition-all duration-300 ease-[var(--ease-settle)] ${error ? "max-h-20 opacity-100" : "max-h-0 opacity-0"}`}
        >
          {error?.text}
        </p>
        <button type="submit" disabled={busy} className="btn group w-full">
          {busy ? (
            <>
              <span className="ob-spinner" aria-hidden="true" /> Creating account
            </>
          ) : (
            <>
              Create account
              <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </>
          )}
        </button>
        <p className="flex items-start gap-2 rounded-md bg-ivory-dim px-3 py-2.5 text-xs leading-relaxed text-ink/70">
          <Icon name="shield" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue" />
          Accounts made with email are reviewed by our admin team before the directory and messages open up. Students on a
          @bmsce.ac.in address are verified as soon as they confirm it.
        </p>
      </div>
    </form>
  );
}
