import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loginErrorPath, safeNextPath, type SignInError } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate, VERIFY_PATH } from "@/lib/verification";
import { publicBase } from "@/lib/server/authBase";

/**
 * Why an OAuth or PKCE sign-in failed, from the provider's `error` /
 * `error_code` query params or the code-exchange error. Pressing Cancel at
 * Google or LinkedIn is "cancelled"; an old, used or foreign-browser link is
 * "expired"; anything else is "auth".
 */
function failureKind(params: URLSearchParams, exchangeCode?: string | null): SignInError {
  const error = (params.get("error") ?? "").toLowerCase();
  const code = (params.get("error_code") ?? exchangeCode ?? "").toLowerCase();
  const description = (params.get("error_description") ?? "").toLowerCase();
  if (error === "access_denied" && !/expired|invalid/.test(code + description)) return "cancelled";
  if (/user[_ ]cancel|cancel/.test(code + description)) return "cancelled";
  if (/expired|otp|flow_state|not[_ ]found|already|code_verifier|invalid[_ ]grant/.test(code + description)) {
    return "expired";
  }
  return "auth";
}

// OAuth and email-link (PKCE) redirect target. Exchanges the code for a
// session, then sends the member to onboarding (first sign-in), the
// verification step, or where they were going.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  // Sanitized so a crafted callback URL can't redirect off-site.
  const next = safeNextPath(searchParams.get("next"));
  const type = searchParams.get("type");
  // The student/alumni entry point chosen on the login screen, carried
  // through the callback instead of localStorage and re-validated here.
  const asParam = searchParams.get("as");
  const signupAs = asParam === "student" || asParam === "alumni" ? asParam : null;

  // Built from NEXT_PUBLIC_SITE_URL, never from forwarded headers; see
  // src/lib/server/authBase.ts.
  const base = publicBase(request);

  let exchangeCode: string | null = null;
  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      // Password recovery: the session is established; send them straight to
      // the reset form regardless of onboarding state.
      if (type === "recovery") {
        return NextResponse.redirect(`${base}${next === "/" ? "/reset-password" : next}`);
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
    } else {
      exchangeCode = (error as { code?: string }).code ?? error.message ?? null;

      // A used or stale code from a member who is in fact signed in (Back
      // into the callback, a second tap on the link): carry on, don't scold.
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user && !next.startsWith(VERIFY_PATH)) {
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

  // Linking LinkedIn from the verification step failed or was cancelled
  // (e.g. that LinkedIn account already belongs to another member): go back
  // to the step and say why, instead of the sign-in page.
  const oauthError = searchParams.get("error_description") ?? searchParams.get("error");
  if (oauthError && next.startsWith(VERIFY_PATH)) {
    const sep = next.includes("?") ? "&" : "?";
    return NextResponse.redirect(
      `${base}${next}${sep}linkedin_error=${encodeURIComponent(oauthError.slice(0, 200))}`
    );
  }

  return NextResponse.redirect(`${base}${loginErrorPath(failureKind(searchParams, exchangeCode), next, signupAs)}`);
}
