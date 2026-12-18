import { NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/nav";
import { publicBase } from "@/lib/server/authBase";

// One-click claim and magic links carry a token hash rather than a PKCE code:
// /auth/confirm?token_hash=…&type=magiclink&next=/onboarding.
//
// A link generated outside the browser that will open it (an admin invite, a
// campaign mail) has no code verifier waiting in that browser, so it can never
// finish on /auth/callback. This route verifies the hash server-side, writes
// the session cookies, and sends the member to the same place the callback
// would have sent them.
//
// Login CSRF: verifying on GET would let anyone who gets a victim to open a
// link (an <img>, a redirect, a link in a chat) silently sign that victim into
// the attacker's account. It also lets mail scanners that prefetch links burn
// the one-time token. So GET only shows a small "Continue" page; the token is
// verified on a same-origin POST from that page.

const OTP_TYPES: EmailOtpType[] = [
  "magiclink",
  "invite",
  "signup",
  "recovery",
  "email_change",
  "email",
];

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
  email: "Confirm your email and continue",
  email_change: "Confirm your new email",
  invite: "Accept the invite and continue",
  magiclink: "Continue signing in",
};

function interstitial(fields: Record<string, string>, label: string) {
  const hidden = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>Continue to BMSCE Alumni Network</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f6f3ec; color: #1d1b18; }
  main { max-width: 24rem; padding: 2rem 1.5rem; text-align: center; }
  h1 { font-size: 1.25rem; margin: 0 0 .5rem; }
  p { margin: 0 0 1.5rem; line-height: 1.5; opacity: .8; }
  button { font: inherit; font-weight: 600; padding: .75rem 1.5rem; border-radius: .5rem; border: 0; background: #1d1b18; color: #fff; cursor: pointer; }
  button:focus-visible { outline: 3px solid #c0392b; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    body { background: #15140f; color: #f1ede4; }
    button { background: #f1ede4; color: #15140f; }
  }
</style>
</head>
<body>
<main>
  <h1>BMSCE Alumni Network</h1>
  <p>Press the button to finish. This keeps your sign-in link from being used by anyone but you.</p>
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

  if (!tokenHash || !type || !OTP_TYPES.includes(type)) {
    return NextResponse.redirect(`${base}/login?error=auth`);
  }

  const fields: Record<string, string> = {
    token_hash: tokenHash,
    type,
    // Sanitized now and again on POST.
    next: safeNextPath(searchParams.get("next")),
  };
  const asParam = searchParams.get("as");
  if (asParam === "student" || asParam === "alumni") fields.as = asParam;

  return new NextResponse(interstitial(fields, ACTION_LABEL[type] ?? "Continue"), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

/** True unless the browser says the POST came from another site. */
function isSameOrigin(request: Request, base: string): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (!origin) return true; // very old browsers send neither header
  try {
    const o = new URL(origin);
    return o.host === new URL(base).host || o.origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const base = publicBase(request);
  // 303 so the browser follows with a GET.
  const go = (path: string) => NextResponse.redirect(`${base}${path}`, 303);

  if (!isSameOrigin(request, base)) return go("/login?error=auth");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return go("/login?error=auth");
  }
  const str = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : null;
  };

  const tokenHash = str("token_hash");
  const type = str("type") as EmailOtpType | null;
  const next = safeNextPath(str("next"));
  // The student/alumni entry point chosen on the login screen, carried through
  // the link instead of localStorage and re-validated against a whitelist.
  const asParam = str("as");
  const signupAs = asParam === "student" || asParam === "alumni" ? asParam : null;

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
        return go(dest);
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

        if (profile?.banned_at) return go("/banned");

        const dest = profile?.onboarded
          ? next
          : `/onboarding${signupAs ? `?as=${signupAs}` : ""}`;
        return go(dest);
      }
    }
  }

  return go("/login?error=auth");
}
