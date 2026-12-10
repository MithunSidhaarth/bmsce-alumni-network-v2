"use client";

import { useState, useTransition } from "react";
import { said } from "@/lib/fail";

/** An on/off switch for a whole site section, saved straight away. */
export default function SectionToggle({
  name,
  description,
  enabled,
  save,
}: {
  /** Shown in the heading and status line, e.g. "Careers". */
  name: string;
  description: string;
  enabled: boolean;
  save: (next: boolean) => Promise<void>;
}) {
  const [on, setOn] = useState(enabled);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const toggle = () => {
    const next = !on;
    setOn(next); // optimistic
    setError(null);
    startTransition(async () => {
      try {
        await save(next);
      } catch (e) {
        setOn(!next); // revert on failure
        setError(said(e) ?? "Could not save.");
      }
    });
  };

  return (
    <div className="rounded-2xl border border-gold/25 bg-ivory-dim/50 p-6">
      <div className="flex items-center justify-between gap-6">
        <div>
          <h3 className="font-display text-lg text-ink">{name}</h3>
          <p className="mt-1 max-w-md font-sans text-sm leading-relaxed text-ink/70">{description}</p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`Show ${name}`}
          disabled={busy}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
            on ? "bg-oxblood" : "bg-ink/20"
          }`}
        >
          <span
            className={`absolute top-1 h-5 w-5 rounded-full bg-ivory transition-all ${
              on ? "left-6" : "left-1"
            }`}
          />
        </button>
      </div>
      <p className="mt-3 font-sans text-xs font-medium uppercase tracking-[0.14em] text-ink/70">
        {name} is currently <span className={on ? "text-oxblood" : "text-ink/70"}>{on ? "ON" : "OFF"}</span>
      </p>
      {error && <p className="mt-2 font-sans text-sm text-oxblood">{error}</p>}
    </div>
  );
}
