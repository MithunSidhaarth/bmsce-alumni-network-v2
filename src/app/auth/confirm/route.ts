import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { loginErrorPath, safeNextPath } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate } from "@/lib/verification";
import { publicBase } from "@/lib/server/authBase";

// Email links carry a token hash rather than a PKCE code:
// /auth/confirm?token_hash=…&type=email&next=/events/…
//
// They work in any browser (the Gmail or Outlook in-app browser, a phone
// opening a link asked for on a laptop), unlike /auth/callback, whose PKCE
// code only finishes in the browser that asked. The branded templates in
// supabase/templates point here; see supabase/templates/README.md.
//
// Login CSRF: verifying on GET would let anyone who gets a victim to open a
// link (an <img>, a redirect, a QR code) silently sign that victim into the
// attacker's account, and lets mail scanners that prefetch links burn the
// one-time token. So GET only shows a small "Continue" page; the token is
// verified on a same-origin POST from that page.

const OTP_TYPES: EmailOtpType[] = [
  "magiclink",
  "invite",
  "signup",
  "recovery",
  "email_change",
  "email",
];

type Carried = { next: string; as: "student" | "alumni" | null };

/**
 * `next` and `as` from the link. A template may pass them directly, or pass
 * Supabase's {{ .RedirectTo }} (our /auth/callback?as=…&next=… URL) as
 * `redirect_to`; that URL is only read for those two values, and only when it
 * points at this site.
 */
function carried(params: URLSearchParams, base: string): Carried {
  let next = params.get("next");
  let as = params.get("as");
  const redirectTo = params.get("redirect_to");
  if (redirectTo && (!next || !as)) {
    try {
      const r = new URL(redirectTo, base);
      if (r.origin === new URL(base).origin) {
        next ??= r.searchParams.get("next") ?? (r.pathname.startsWith("/auth/") ? null : `${r.pathname}${r.search}`);
        as ??= r.searchParams.get("as");
      }
    } catch {
      // ignore a malformed redirect_to
    }
  }
  return {
    next: safeNextPath(next),
    as: as === "student" || as === "alumni" ? as : null,
  };
}

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const ACTION_LABEL: Partial<Record<EmailOtpType, string>> = {
  recovery: "Continue to reset your password",
  signup: "Confirm your email and continue",
  email: "Continue signing in",
  email_change: "Confirm your new email",
  invite: "Accept the invite and continue",
  magiclink: "Continue signing in",
};

function interstitial(fields: Record<string, string>, label: string) {
  const hidden = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  // Colours: #1d1b18 on #f6f3ec and #f1ede4 on #15140f are both well over
  // 4.5:1; the button text likewise. No script: works under the site CSP.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="same-origin">
<title>Continue to BMSCE Alumni Network</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f6f3ec; color: #1d1b18; }
  main { max-width: 24rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.25rem; margin: 0 0 .5rem; }
  p { margin: 0 0 1.5rem; line-height: 1.5; color: #3d3a35; }
  button { font: inherit; font-weight: 600; min-height: 44px; padding: .75rem 1.5rem; border-radius: .5rem; border: 0; background: #1d1b18; color: #fff; cursor: pointer; }
  button:focus-visible { outline: 3px solid #016ed2; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    body { background: #15140f; color: #f1ede4; }
    p { color: #d6d1c6; }
    button { background: #f1ede4; color: #15140f; }
    button:focus-visible { outline-color: #6cb4ff; }
  }
</style>
</head>
<body>
<main>
  <h1>BMSCE Alumni Network</h1>
  <p>Press the button to finish. This keeps your link from being used by anyone but you.</p>
  <form method="post" action="/auth/confirm">
    ${hidden}
    <button type="submit">${esc(label)}</button>
  </form>
</main>
</body>
</html>`;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const base = publicBase(request);
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const { next, as } = carried(searchParams, base);

  if (!tokenHash || !type || !OTP_TYPES.includes(type)) {
    return NextResponse.redirect(`${base}${loginErrorPath("expired", next, as)}`);
  }

  const fields: Record<string, string> = { token_hash: tokenHash, type, next };
  if (as) fields.as = as;

  return new NextResponse(interstitial(fields, ACTION_LABEL[type] ?? "Continue"), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      // same-origin, not no-referrer: with no-referrer, browsers that don't
      // send Sec-Fetch-Site (iOS before 16.4) send "Origin: null" on the POST
      // and the same-origin check below would refuse a genuine click. The
      // page loads nothing from other sites, so the token never leaks.
      "referrer-policy": "same-origin",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

/** False when the browser says the POST came from another site. */
function isSameOrigin(request: Request, base: string): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return true; // very old browsers send neither header
  try {
    const o = new URL(origin);
    return o.origin === new URL(base).origin || o.origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const base = publicBase(request);
  // 303 so the browser follows with a GET.
  const go = (path: string) => NextResponse.redirect(`${base}${path}`, 303);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return go(loginErrorPath("auth"));
  }
  const str = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : null;
  };
  const params = new URLSearchParams();
  for (const k of ["next", "as"]) {
    const v = str(k);
    if (v) params.set(k, v);
  }
  const { next, as: signupAs } = carried(params, base);

  if (!isSameOrigin(request, base)) return go(loginErrorPath("auth", next, signupAs));

  const tokenHash = str("token_hash");
  const type = str("type") as EmailOtpType | null;
  if (!tokenHash || !type || !OTP_TYPES.includes(type)) {
    return go(loginErrorPath("expired", next, signupAs));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) {
    // otp_expired covers both "expired" and "already used" (a second tap, or
    // a mail scanner that opened it first).
    return go(loginErrorPath("expired", next, signupAs));
  }

  // Password recovery: the session is established, send them to the form,
  // keeping where they were going for afterwards.
  if (type === "recovery") {
    if (next.startsWith("/reset-password")) return go(next);
    return go(next === "/" ? "/reset-password" : `/reset-password?next=${encodeURIComponent(next)}`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return go(loginErrorPath("auth", next, signupAs));

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarded, banned_at")
    .eq("id", user.id)
    .single();

  if (profile?.banned_at) return go("/banned");

  const dest = profile?.onboarded
    ? (await verificationGate(supabase, user, next)) ?? next
    : onboardingPath(signupAs, next);
  return go(dest);
}
