import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/nav";
import { publicBase } from "@/lib/server/authBase";

// OAuth redirect target. Exchanges the code for a session, then sends the user
// to onboarding (first login) or their intended destination.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  // Sanitized so a crafted callback URL can't redirect off-site.
  const next = safeNextPath(searchParams.get("next"));
  const type = searchParams.get("type");
  // The student/alumni entry point chosen on the login screen — carried
  // through the callback instead of localStorage (which persists across
  // sessions on a shared computer and is trivially editable from devtools).
  // Re-validated here against a strict whitelist before it's ever trusted.
  const asParam = searchParams.get("as");
  const signupAs = asParam === "student" || asParam === "alumni" ? asParam : null;

  // Allowlisted X-Forwarded-Host and an http/https-only X-Forwarded-Proto;
  // see src/lib/server/authBase.ts.
  const base = publicBase(request);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      // Password recovery: session is established; send them straight to the
      // reset form regardless of onboarding state.
      if (type === "recovery") {
        return NextResponse.redirect(`${base}${next}`);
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
          ? next
          : `/onboarding${signupAs ? `?as=${signupAs}` : ""}`;
        return NextResponse.redirect(`${base}${dest}`);
      }
    }
  }

  return NextResponse.redirect(`${base}/login?error=auth`);
}
