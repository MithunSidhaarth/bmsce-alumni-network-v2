"use client";

import { useTypewriter } from "./Typewriter";
import Icon from "./Icon";

// The sign-in panel's centrepiece: the directory search, typing the kinds of
// things members look for. Each query turns into filter chips once typed.
// Illustrative only: no member data is shown.
const QUERIES = [
  "Class of 2012 · CSE · Bengaluru",
  "Mentors · Product · San Francisco",
  "Pune chapter · Meetups",
  "Class of 1998 · Mechanical",
  "Hiring · Data Science · Remote",
];

export default function NetworkPulse() {
  const text = useTypewriter(QUERIES, { typeMs: 60, deleteMs: 22, holdMs: 2600, startDelayMs: 600 });
  const full = QUERIES.find((q) => q === text);
  const chips = full ? full.split(" · ") : [];

  return (
    <div>
      <p className="flex items-center gap-2.5 font-sans text-xs font-medium uppercase tracking-[0.28em] text-ivory/70">
        <span className="pulse-dot" aria-hidden="true" /> Members are searching
      </p>
      <div className="pulse-bar mt-6" aria-hidden="true">
        <Icon name="search" className="h-5 w-5 shrink-0 text-ivory/70" />
        <span className="min-w-0 flex-1 truncate font-sans text-[1.0625rem] text-white">
          {text}
          <span className="tw-caret" />
        </span>
        <kbd className="hidden rounded-md border border-white/20 px-1.5 py-0.5 font-sans text-[0.6875rem] text-white/70 xl:inline">⌘K</kbd>
      </div>
      <div className="mt-4 flex min-h-[2.25rem] flex-wrap gap-2" aria-hidden="true">
        {chips.map((c, i) => (
          <span key={full + c} className="pulse-chip" style={{ animationDelay: `${i * 90}ms` }}>
            <Icon name="check" className="h-3 w-3" />
            {c}
          </span>
        ))}
      </div>
      <p className="sr-only">Find classmates, mentors and chapters by year, branch, city and more.</p>
    </div>
  );
}
