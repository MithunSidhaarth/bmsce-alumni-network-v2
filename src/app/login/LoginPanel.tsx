"use client";

import { useState } from "react";
import Link from "next/link";
import Eyebrow from "@/components/Eyebrow";
import LoginButtons from "./LoginButtons";
import { Typewriter } from "@/components/v2/Typewriter";
import Icon from "@/components/v2/Icon";
import type { SignInError } from "@/lib/nav";
import CheckinBanner from "./CheckinBanner";

const ERROR_TEXT: Record<SignInError, string> = {
  cancelled: "Sign-in was cancelled, so nothing changed. Pick a way to sign in below when you're ready.",
  expired:
    "That link has expired, was already used, or was opened in a different browser from the one that asked for it. Email links work once, for about an hour: ask for a new one below.",
  auth: "That sign-in did not work. Try again below, or use a different way to sign in.",
};

// Returning members. Alumni/student switch is client state + replaceState so
// it is instant (a <Link> would re-render the whole server page).
export default function LoginPanel({
  initialStudent,
  next,
  error,
  checkinFor = null,
}: {
  initialStudent: boolean;
  next: string;
  error: SignInError | null;
  /** The event's title when signing in from its check-in QR code. */
  checkinFor?: string | null;
}) {
  const [isStudent, setIsStudent] = useState(initialStudent);

  const choose = (student: boolean) => {
    setIsStudent(student);
    const params = new URLSearchParams();
    if (student) params.set("as", "student");
    if (next !== "/") params.set("next", next);
    const q = params.toString();
    window.history.replaceState(null, "", q ? `/login?${q}` : "/login");
  };

  const joinParams = new URLSearchParams();
  if (isStudent) joinParams.set("as", "student");
  if (next !== "/") joinParams.set("next", next);
  const joinHref = joinParams.toString() ? `/join?${joinParams.toString()}` : "/join";

  return (
    <>
      {checkinFor && <CheckinBanner title={checkinFor} mode="login" otherHref={joinHref} />}
      <div className={checkinFor ? "hidden" : "hidden lg:block"}>
        <Eyebrow>Members</Eyebrow>
        <h1 className="mt-5 font-display text-[clamp(2.25rem,5vw,3.25rem)] leading-[1.02] tracking-tight text-ink">
          Welcome back,
          <br />
          <Typewriter words={["batchmate.", "mentor.", "senior.", "friend."]} className="serif-accent text-blue" />
        </h1>
        <p className="mt-4 font-sans text-base leading-relaxed text-ink/70">
          Pick up where you left off: the directory, your chapter, events, and
          your conversations.
        </p>
      </div>

      {/* I am a… */}
      <div role="tablist" aria-label="I am signing in as" className="seg lg:mt-8" data-right={isStudent}>
        <span className="seg-pill" aria-hidden="true" />
        {[
          { label: "Alum", student: false },
          { label: "Student", student: true },
        ].map((t) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            aria-selected={isStudent === t.student}
            onClick={() => choose(t.student)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <p
          role="alert"
          className="mt-6 rounded-xl border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood"
        >
          {ERROR_TEXT[error]}
        </p>
      )}

      <div className="mt-6">
        <LoginButtons
          userType={isStudent ? "student" : "alumni"}
          next={next}
          mode="login"
        />
      </div>

      <div className="mt-10 flex items-center gap-4 border-t border-gold/30 pt-6">
        <p className="font-sans text-sm text-ink/70">New to the Network?</p>
        <Link href={joinHref} className="btn btn-ghost btn-sm group">
          Join now
          <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </Link>
      </div>
    </>
  );
}
