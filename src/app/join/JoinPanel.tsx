"use client";

import { useState } from "react";
import Link from "next/link";
import Eyebrow from "@/components/Eyebrow";
import LoginButtons from "../login/LoginButtons";
import EmailSignUp from "./EmailSignUp";
import SpotlightCard from "@/components/SpotlightCard";

const AUDIENCES = [
  {
    key: "alumni" as const,
    title: "I'm an alum",
    body: "Graduated from BMSCE. Reconnect with your class and chapter.",
  },
  {
    key: "student" as const,
    title: "I'm a student",
    body: "Currently at BMSCE. Meet alumni who can guide you.",
  },
];

// New members. Choosing who you are up front makes the next screen (profile
// setup) feel earned rather than a form dump, and the audience is carried
// through OAuth to onboarding via the `as` query param.
export default function JoinPanel({
  initialStudent,
  next,
  error,
}: {
  initialStudent: boolean;
  next: string;
  error: boolean;
}) {
  const [audience, setAudience] = useState<"alumni" | "student">(
    initialStudent ? "student" : "alumni"
  );

  const pick = (a: "alumni" | "student") => {
    setAudience(a);
    window.history.replaceState(
      null,
      "",
      a === "student" ? "/join?as=student" : "/join"
    );
  };

  return (
    <>
      <div className="hidden lg:block">
        <Eyebrow>New here</Eyebrow>
        <h1 className="mt-5 font-display text-[clamp(2.5rem,6vw,3.75rem)] leading-[0.98] tracking-tight text-ink">
          Join the <span className="bg-gradient-to-r from-accent via-maroon to-accent bg-[length:200%_100%] bg-clip-text italic text-transparent motion-ok:animate-[shimmer_6s_linear_infinite]">network.</span>
        </h1>
        <p className="mt-4 font-sans text-base leading-relaxed text-ink/70">
          Two minutes to set up. Once you&rsquo;re verified as a BMSCE graduate or
          student, the whole network opens up.
        </p>
      </div>

      <fieldset className="lg:mt-8">
        <legend className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-ink/70">
          Step 1 · Who are you?
        </legend>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {AUDIENCES.map((a) => {
            const on = audience === a.key;
            return (
              <SpotlightCard
                key={a.key}
                className="rounded-2xl"
                glow={on ? "rgba(255,255,255,0.18)" : "rgba(33,37,41,0.08)"}
              >
              <button
                type="button"
                aria-pressed={on}
                onClick={() => pick(a.key)}
                className={`relative w-full rounded-2xl border p-4 text-left sm:p-5 transition-all duration-200 ${
                  on
                    ? "border-oxblood bg-oxblood text-ivory shadow-[0_16px_36px_-20px_rgba(33,37,41,0.7)]"
                    : "border-gold/50 bg-ivory hover:-translate-y-0.5 hover:border-oxblood/50"
                }`}
              >
                <span className="block font-display text-lg leading-tight sm:text-xl">{a.title}</span>
                <span
                  className={`mt-2 hidden font-sans text-[13px] leading-relaxed sm:block ${
                    on ? "text-white" : "text-ink/70"
                  }`}
                >
                  {a.body}
                </span>
              </button>
              </SpotlightCard>
            );
          })}
        </div>
      </fieldset>

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-xl border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood"
        >
          Something went wrong signing you up. Please try again.
        </p>
      )}

      <div className="mt-8">
        <p className="mb-3 font-sans text-xs font-medium uppercase tracking-[0.2em] text-ink/70">
          Step 2 · Create your account
        </p>
        <LoginButtons userType={audience} next={next} mode="join" />
        <div className="my-4 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-ink/10" />
          <span className="label-mono text-ink/50">or</span>
          <span className="h-px flex-1 bg-ink/10" />
        </div>
        <EmailSignUp userType={audience} next={next} />
      </div>

      <p className="mt-6 font-sans text-xs leading-relaxed text-ink/70">
        By continuing you agree to our{" "}
        <Link href="/terms" className="underline underline-offset-2 hover:text-ink/70">
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-ink/70">
          Privacy Policy
        </Link>
        . Alumni profiles are reviewed before appearing in the directory.
      </p>

      <ul className="mt-8 grid grid-cols-2 gap-3 lg:hidden">
        {[
          ["Directory", "Find your class"],
          ["Chapters", "30+ cities"],
          ["Events", "Meetups and reunions"],
          ["Mentorship", "Ask and help"],
        ].map(([t, d]) => (
          <li key={t} className="rounded-xl border border-gold/40 bg-ivory-dim/40 p-4">
            <span className="block font-display text-base text-ink">{t}</span>
            <span className="mt-0.5 block font-sans text-xs text-ink/70">{d}</span>
          </li>
        ))}
      </ul>

      <div className="mt-8 flex items-center gap-4 border-t border-gold/30 pt-6">
        <p className="font-sans text-sm text-ink/70">Already a member?</p>
        <Link
          href={next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login"}
          className="inline-flex min-h-11 items-center rounded-sm border border-oxblood/30 px-4 py-2 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-oxblood transition-colors hover:border-oxblood"
        >
          Sign in →
        </Link>
      </div>
    </>
  );
}
