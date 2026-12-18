"use client";

import { useState } from "react";
import Link from "next/link";
import Eyebrow from "@/components/Eyebrow";
import LoginButtons from "../login/LoginButtons";
import EmailSignUp from "./EmailSignUp";
import SpotlightCard from "@/components/SpotlightCard";
import Icon from "@/components/v2/Icon";
import { Typewriter } from "@/components/v2/Typewriter";
import CheckinBanner from "../login/CheckinBanner";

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
  checkinFor = null,
}: {
  initialStudent: boolean;
  next: string;
  error: boolean;
  /** The event's title when joining from its check-in QR code. */
  checkinFor?: string | null;
}) {
  const [audience, setAudience] = useState<"alumni" | "student">(
    initialStudent ? "student" : "alumni"
  );

  const pick = (a: "alumni" | "student") => {
    setAudience(a);
    // Keep `next` (e.g. a QR check-in) so a reload or a shared link still
    // lands there after joining.
    const params = new URLSearchParams();
    if (a === "student") params.set("as", "student");
    if (next !== "/") params.set("next", next);
    const q = params.toString();
    window.history.replaceState(null, "", q ? `/join?${q}` : "/join");
  };

  const loginHref = next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";

  return (
    <>
      {checkinFor && <CheckinBanner title={checkinFor} mode="join" otherHref={loginHref} />}
      <div className={checkinFor ? "hidden" : "hidden lg:block"}>
        <Eyebrow>New here</Eyebrow>
        <h1 className="mt-5 font-display text-[clamp(2.5rem,6vw,3.75rem)] leading-[0.98] tracking-tight text-ink">
          Join the
          <br />
          <Typewriter words={["network.", "class of \u201998.", "Pune chapter.", "mentors.", "reunion."]} className="serif-accent text-blue" />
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
                <span className="flex items-start justify-between gap-2">
                  <span className="block font-display text-lg leading-tight sm:text-xl">{a.title}</span>
                  <span
                    aria-hidden="true"
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-all duration-300 ease-[var(--ease-pop)] ${
                      on ? "scale-100 border-white bg-white text-blue" : "scale-75 border-ink/20 text-transparent"
                    }`}
                  >
                    <Icon name="check" className="h-3.5 w-3.5" />
                  </span>
                </span>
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
          <span className="label-mono text-ink/70">or</span>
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
          className="btn btn-ghost btn-sm group"
        >
          Sign in
          <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </Link>
      </div>
    </>
  );
}
