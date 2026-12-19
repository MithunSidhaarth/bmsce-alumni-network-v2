import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import AuthSplit from "@/components/AuthSplit";
import CountUp from "@/components/CountUp";
import LoginPanel from "./LoginPanel";
import NetworkPulse from "@/components/v2/NetworkPulse";
import { Typewriter } from "@/components/v2/Typewriter";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath, signInError } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate } from "@/lib/verification";
import { checkinEventTitle } from "@/lib/eventRedirect";

export const metadata: Metadata = {
  alternates: { canonical: "/login" },
  title: "Sign in: BMSCE Alumni Network",
  description:
    "Sign in to the BMSCE Alumni Network with Google, LinkedIn or an email link to open the member directory, your chapter, events and The Wall.",
};

type Props = {
  searchParams: Promise<{ as?: string; error?: string; next?: string; reauth?: string }>;
};

export default async function LoginPage({ searchParams }: Props) {
  const { as, error, next: nextParam, reauth } = await searchParams;
  const isStudent = as === "student";
  // Where to land after signing in (e.g. "/chapters"). Sanitized to a same-origin
  // path; carried through the OAuth/email flows and the /auth/callback route.
  const next = safeNextPath(nextParam);

  // Already signed in? Skip the login screen.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // An admin who reached here because the Google-only rule turned them away
  // stays on this screen, with the reason, so they can sign in with Google.
  if (user && reauth === "google") {
    return (
      <>
        <Nav />
        <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-5 px-6 py-24 text-center">
          <p className="font-sans text-xs font-medium uppercase tracking-[0.28em] text-accent">Admin sign-in</p>
          <h1 className="font-display text-3xl leading-tight text-ink">Admins must sign in with Google</h1>
          <p className="font-sans text-sm leading-relaxed text-ink/75">
            For security, the admin console is open only to admins signed in with their Google
            account. Sign out and continue with the Google button to carry on.
          </p>
          <LoginPanel initialStudent={isStudent} next="/admin" error={null} />
        </main>
        <Footer />
      </>
    );
  }
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarded")
      .eq("id", user.id)
      .single();
    redirect(
      profile?.onboarded
        ? (await verificationGate(supabase, user, next)) ?? next
        : onboardingPath(null, next)
    );
  }

  const checkinFor = await checkinEventTitle(next);

  return (
    <>
      <Nav />
      <main>
        <section id="top">
          <AuthSplit
            mobileHero={
              <>
                <p className="font-sans text-xs font-medium uppercase tracking-[0.28em] text-ivory/70">
                  Members
                </p>
                <h1 className="mt-4 font-display text-[2.75rem] leading-[0.98] tracking-tight">
                  Welcome back,
                  <br />
                  <Typewriter words={["batchmate.", "mentor.", "senior.", "friend."]} className="italic text-accent" />
                </h1>
                <p className="mt-3 max-w-xs font-sans text-sm leading-relaxed text-ivory/70">
                  The directory, your chapter, events and conversations are
                  waiting.
                </p>
              </>
            }
            panel={
              <>
                <NetworkPulse />
                <p className="mt-16 font-sans text-xs font-medium uppercase tracking-[0.28em] text-ivory/70">
                  In their words
                </p>
                <blockquote className="mt-6 font-display text-[clamp(1.5rem,2.2vw,2.1rem)] italic leading-[1.25] text-ivory">
                  &ldquo;I connected with an alumnus who referred me, and that
                  internship became a full-time role.&rdquo;
                </blockquote>
                <p className="mt-6 font-sans text-sm text-ivory/70">
                  Bharath Gorental, BMSCE alumnus
                </p>
                <div className="mt-12 grid grid-cols-2 gap-8 border-t border-ivory/15 pt-8">
                  <div>
                    <p className="font-display text-5xl text-accent"><CountUp value="12" /></p>
                    <p className="mt-2 font-sans text-xs uppercase tracking-[0.2em] text-ivory/70">
                      Countries
                    </p>
                  </div>
                  <div>
                    <p className="font-display text-5xl text-accent"><CountUp value="31" /></p>
                    <p className="mt-2 font-sans text-xs uppercase tracking-[0.2em] text-ivory/70">
                      Chapters
                    </p>
                  </div>
                </div>
              </>
            }
          >
            <LoginPanel initialStudent={isStudent} next={next} error={signInError(error)} checkinFor={checkinFor} />
          </AuthSplit>
        </section>
      </main>
      <Footer />
    </>
  );
}
