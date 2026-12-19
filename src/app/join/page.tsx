import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import AuthSplit from "@/components/AuthSplit";
import CountUp from "@/components/CountUp";
import { Typewriter } from "@/components/v2/Typewriter";
import Reveal from "@/components/Reveal";
import SpotlightCard from "@/components/SpotlightCard";
import JoinPanel from "./JoinPanel";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { verificationGate } from "@/lib/verification";
import { checkinEventTitle } from "@/lib/eventRedirect";

export const metadata: Metadata = {
  alternates: { canonical: "/join" },
  title: "Join: BMSCE Alumni Network",
  description:
    "Join the BMSCE Alumni Network: verify your BMSCE class, find your city chapter, and open the alumni directory, events and The Wall.",
};

type Props = {
  searchParams: Promise<{ as?: string; error?: string; next?: string }>;
};

// Separate landing page for new members (vs. /login for returning ones).
// Shares LoginButtons/the OAuth+password flow with /login since joining and
// signing in are the same Supabase auth call either way — these two pages
// are expected to fold back into one once the flows fully converge.
export default async function JoinPage({ searchParams }: Props) {
  const { as, error, next: nextParam } = await searchParams;
  const isStudent = as === "student";
  const next = safeNextPath(nextParam);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarded")
      .eq("id", user.id)
      .single();
    redirect(
      profile?.onboarded
        ? (await verificationGate(supabase, user, next)) ?? next
        : onboardingPath(as === "student" || as === "alumni" ? as : null, next)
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
                  New here
                </p>
                <h1 className="mt-4 font-display text-[2.75rem] leading-[0.98] tracking-tight">
                  Join the
                  <br />
                  <Typewriter words={["network.", "class of \u201998.", "Pune chapter.", "mentors."]} className="italic text-accent" />
                </h1>
                <p className="mt-3 max-w-xs font-sans text-sm leading-relaxed text-ivory/70">
                  Two minutes to set up, then the whole Network opens up.
                </p>
                <div className="mt-6 flex gap-8">
                  <p>
                    <span className="block font-display text-3xl text-accent"><CountUp value="12" /></span>
                    <span className="font-sans text-xs uppercase tracking-[0.2em] text-ivory/70">Countries</span>
                  </p>
                  <p>
                    <span className="block font-display text-3xl text-accent"><CountUp value="31" /></span>
                    <span className="font-sans text-xs uppercase tracking-[0.2em] text-ivory/70">Chapters</span>
                  </p>
                </div>
              </>
            }
            panel={
              <>
                <p className="font-sans text-xs font-medium uppercase tracking-[0.28em] text-ivory/70">
                  What you get
                </p>
                <ul className="mt-8 flex flex-col gap-3">
                  {[
                    ["The directory", "Find classmates by class year, branch, city, industry or company."],
                    ["Your chapter", "Meet BMSCE alumni in 31 chapters across 12 countries."],
                    ["Events and reunions", "RSVP to meetups and reunions near you."],
                    ["Mentoring and community", "Ask, answer and help, from campus to career."],
                  ].map(([t, d], i) => (
                    <Reveal as="li" key={t} delay={i * 90}>
                      <SpotlightCard className="rounded-2xl border border-ivory/10 p-4 transition-colors hover:border-ivory/25">
                        <div className="flex gap-5">
                          <span className="font-display text-3xl italic leading-none text-accent">
                            {String(i + 1).padStart(2, "0")}
                          </span>
                          <span>
                            <span className="block font-display text-xl text-ivory">{t}</span>
                            <span className="mt-1 block font-sans text-sm leading-relaxed text-ivory/70">
                              {d}
                            </span>
                          </span>
                        </div>
                      </SpotlightCard>
                    </Reveal>
                  ))}
                </ul>
                <div className="mt-12 border-t border-ivory/15 pt-8">
                  <p className="font-sans text-xs font-medium uppercase tracking-[0.28em] text-ivory/70">
                    How it works
                  </p>
                  <ol className="steps-line mt-5 flex flex-col gap-4 font-sans text-sm text-ivory/80">
                    {[
                      ["Sign up and complete your profile.", "Two minutes, prefilled from Google or LinkedIn."],
                      ["We confirm you\u2019re from BMSCE.", "College email, or an ID card or fee receipt."],
                      ["You\u2019re in.", "Say hello to your class."],
                    ].map(([t, d], i) => (
                      <li key={t} className="relative flex items-start gap-4">
                        <span className="relative z-10 grid h-[1.85rem] w-[1.85rem] shrink-0 place-items-center rounded-full bg-white font-sans text-xs font-bold text-brand-ink">
                          {i + 1}
                        </span>
                        <span className="pt-1">
                          <span className="block font-semibold text-ivory">{t}</span>
                          <span className="block text-ivory/70">{d}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            }
          >
            <JoinPanel initialStudent={isStudent} next={next} error={!!error} checkinFor={checkinFor} />
          </AuthSplit>
        </section>
      </main>
      <Footer />
    </>
  );
}
