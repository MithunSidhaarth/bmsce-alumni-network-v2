import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate } from "@/lib/verification";

// One-click claim and magic links carry a token hash rather than a PKCE code:
// /auth/confirm?token_hash=…&type=magiclink&next=/onboarding.
//
// A link generated outside the browser that will open it (an admin invite, a
// campaign mail) has no code verifier waiting in that browser, so it can never
// finish on /auth/callback. This route verifies the hash server-side, writes
// the session cookies, and sends the member to the same place the callback
// would have sent them.

// Hosts allowed to appear in the post-login redirect base. Checked against the
// parsed X-Forwarded-Host with any port stripped, never a substring match, so
// lookalikes like "bmscealumni.org.attacker.com" can't slip through.
const ALLOWED_HOSTS = [
  new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").hostname,
];

function isAllowedHost(host: string) {
  // Preview deploys use generated *.vercel.app subdomains.
  return ALLOWED_HOSTS.includes(host) || host.endsWith(".vercel.app");
}

const OTP_TYPES: EmailOtpType[] = [
  "magiclink",
  "invite",
  "signup",
  "recovery",
  "email_change",
  "email",
];

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const next = safeNextPath(searchParams.get("next"));
  // The student/alumni entry point chosen on the login screen, carried through
  // the link instead of localStorage and re-validated against a whitelist.
  const asParam = searchParams.get("as");
  const signupAs = asParam === "student" || asParam === "alumni" ? asParam : null;

  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProto = request.headers.get("x-forwarded-proto") ?? "https";
  const isLocal = process.env.NODE_ENV === "development";

  const originHost = new URL(origin).hostname;
  let forwardedHostname: string | null = null;
  if (forwardedHost) {
    try {
      forwardedHostname = new URL(`http://${forwardedHost}`).hostname;
    } catch {
      forwardedHostname = null;
    }
  }
  const trustedForwardedHost =
    forwardedHostname &&
    (forwardedHostname === originHost || isAllowedHost(forwardedHostname))
      ? forwardedHost
      : null;

  const base =
    !isLocal && trustedForwardedHost
      ? `${forwardedProto}://${trustedForwardedHost}`
      : origin;

  if (tokenHash && type && OTP_TYPES.includes(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });

    if (!error) {
      // Password recovery: the session is established, send them to the form.
      if (type === "recovery") {
        const dest = next === "/" ? "/reset-password" : next;
        return NextResponse.redirect(`${base}${dest}`);
      }

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("onboarded, banned_at")
          .eq("id", user.id)
          .single();

        if (profile?.banned_at) return NextResponse.redirect(`${base}/banned`);

        const dest = profile?.onboarded
          ? (await verificationGate(supabase, user, next)) ?? next
          : onboardingPath(signupAs, next);
        return NextResponse.redirect(`${base}${dest}`);
      }
    }
  }

  return NextResponse.redirect(`${base}/login?error=auth`);
}
