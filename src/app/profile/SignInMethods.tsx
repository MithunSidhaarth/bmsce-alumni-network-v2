"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type SignInIdentity = { provider: string; email: string | null };

const PROVIDER: Record<string, string> = {
  email: "Email link or password",
  google: "Google",
  linkedin_oidc: "LinkedIn",
};

/**
 * How this member signs in: the account's email and every linked sign-in.
 * Students who signed up with a college address (@bmsce.ac.in) lose it when
 * they graduate, so they are reminded to link a personal Google account
 * while they still can.
 */
export default function SignInMethods({ email, identities }: { email: string; identities: SignInIdentity[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const college = email.toLowerCase().endsWith("@bmsce.ac.in");
  const google = identities.filter((i) => i.provider === "google");
  const personalGoogle = google.some((g) => g.email && !g.email.toLowerCase().endsWith("@bmsce.ac.in"));

  const linkGoogle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().auth.linkIdentity({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/profile")}`,
        queryParams: { prompt: "select_account" },
      },
    });
    if (err) {
      setError(
        /manual linking/i.test(err.message)
          ? "Linking another sign-in isn't switched on yet. Please ask an admin."
          : /already/i.test(err.message)
            ? "That Google account is already used by another member account."
            : "We couldn't start Google sign-in. Try again in a moment."
      );
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="signin-h" className="sheet mt-10 px-5 py-6 sm:px-7">
      <h2 id="signin-h" className="font-display text-2xl leading-tight">
        Sign-in methods
      </h2>
      <dl className="mt-4 grid gap-3 text-[0.9375rem]">
        <div>
          <dt className="text-sm font-semibold text-ink/75">Account email</dt>
          <dd className="mt-0.5 break-all">{email || "None"}</dd>
        </div>
        <div>
          <dt className="text-sm font-semibold text-ink/75">You can sign in with</dt>
          <dd className="mt-1">
            <ul className="flex flex-col gap-1">
              {identities.length === 0 && <li>Email link or password</li>}
              {identities.map((i, n) => (
                <li key={`${i.provider}-${n}`}>
                  {PROVIDER[i.provider] ?? i.provider}
                  {i.email && i.provider !== "email" && <span className="text-ink/75"> · {i.email}</span>}
                </li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      {college && !personalGoogle && (
        <p className="mt-5 rounded-md border border-ink/15 bg-ivory-dim px-4 py-3 text-[0.9375rem] leading-relaxed">
          <strong>Before you graduate:</strong> your college address stops working when you leave BMSCE. Link a personal
          Google account now so you can still sign in afterwards.
        </p>
      )}

      {!personalGoogle && (
        <div className="mt-5">
          <button type="button" onClick={linkGoogle} aria-busy={busy} className="btn btn-ghost">
            {busy ? "Opening Google…" : "Link Google (personal)"}
          </button>
          <p className="mt-2 text-sm text-ink/75">Choose your own Gmail or Google account, not the college one.</p>
          {error && (
            <p role="alert" className="mt-2 text-sm text-pin">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
