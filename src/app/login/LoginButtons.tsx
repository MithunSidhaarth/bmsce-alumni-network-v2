"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import EmailSignIn from "./EmailSignIn";
import Icon from "@/components/v2/Icon";
import { useBackForwardReset } from "@/lib/useBackForwardReset";

type Props = {
  userType?: "alumni" | "student";
  next?: string;
  // "join" is for brand-new members: the copy says "Sign up" and the email
  // sign-in is hidden (the join page has its own email sign-up form).
  mode?: "login" | "join";
};

export default function LoginButtons({
  userType = "alumni",
  next = "/",
  mode = "login",
}: Props) {
  const verb = mode === "join" ? "Sign up" : "Continue";
  const [loading, setLoading] = useState<null | "google" | "linkedin_oidc">(
    null
  );
  // Back from Google/LinkedIn (cancel) restores this page from bfcache with
  // the buttons still busy; make them usable again.
  useBackForwardReset(() => setLoading(null));
  const signIn = async (provider: "google" | "linkedin_oidc") => {
    setLoading(provider);
    // Carry both the post-login destination and the chosen entry path
    // (student/alumni) through the callback route as query params — not
    // localStorage, which persists across sessions on a shared computer and
    // can be edited from devtools. The callback route re-validates `type`
    // against a strict whitelist before it ever reaches the onboarding form.
    const params = new URLSearchParams();
    if (next !== "/") params.set("next", next);
    params.set("as", userType);
    const callback = `${window.location.origin}/auth/callback?${params.toString()}`;
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callback },
    });
    if (error) setLoading(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <ProviderButton
        onClick={() => signIn("google")}
        disabled={loading !== null}
        loading={loading === "google"}
        mark={<GoogleMark />}
        label={`${verb} with Google`}
      />
      <ProviderButton
        onClick={() => signIn("linkedin_oidc")}
        disabled={loading !== null}
        loading={loading === "linkedin_oidc"}
        mark={<LinkedInMark />}
        label={`${verb} with LinkedIn`}
      />

      {mode === "join" ? null : <EmailSignIn userType={userType} next={next} />}
    </div>
  );
}

function ProviderButton({
  onClick,
  disabled,
  loading,
  mark,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  loading: boolean;
  mark: React.ReactNode;
  label: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-busy={loading} className="auth-btn">
      <span className="auth-mark">{loading ? <span className="ob-spinner" aria-hidden="true" /> : mark}</span>
      <span>{loading ? "Taking you there…" : label}</span>
      <Icon name="arrow" className="auth-go h-4 w-4" />
    </button>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[1.1rem] w-[1.1rem]" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

function LinkedInMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[1.1rem] w-[1.1rem]" aria-hidden="true">
      <path
        fill="#0A66C2"
        d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.07 2.07 0 1 1 0-4.14 2.07 2.07 0 0 1 0 4.14ZM7.12 20.45H3.55V9h3.57v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z"
      />
    </svg>
  );
}
