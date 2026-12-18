"use client";

import { useState, useTransition } from "react";
import { said } from "@/lib/fail";
import { useConfirm } from "@/components/admin/ConfirmDialog";

/**
 * An on/off switch for a site-wide setting, saved straight away. Shows what
 * it is now, "Saved." after a change, and an honest "could not read" state
 * instead of guessing when the setting is unavailable.
 */
export default function SectionToggle({
  name,
  label,
  description,
  enabled,
  save,
  confirmOff,
  confirmOn,
}: {
  /** Shown in the heading, e.g. "Careers section". */
  name: string;
  /** The switch's accessible name, e.g. "Show the Careers section". */
  label: string;
  description: string;
  /** null: the setting could not be read. */
  enabled: boolean | null;
  save: (next: boolean) => Promise<void>;
  /** Ask before switching off (or on), with this question. */
  confirmOff?: string;
  confirmOn?: string;
}) {
  const [on, setOn] = useState(enabled);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { confirm, dialog } = useConfirm();

  const toggle = async () => {
    if (on === null) return;
    const next = !on;
    const question = next ? confirmOn : confirmOff;
    if (question && !(await confirm({ title: question, confirmLabel: next ? "Turn on" : "Turn off", tone: next ? "default" : "danger" }))) {
      return;
    }
    setOn(next); // optimistic
    setError(null);
    setSaved(false);
    startTransition(async () => {
      try {
        await save(next);
        setSaved(true);
      } catch (e) {
        setOn(!next); // revert on failure
        setError(said(e) ?? "Could not save.");
      }
    });
  };

  return (
    <div className="rounded-md border border-ink/12 bg-paper p-5">
      <div className="flex items-center justify-between gap-6">
        <div>
          <h3 className="text-[0.9375rem] font-bold text-ink">{name}</h3>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink/75">{description}</p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={on === true}
          aria-label={label}
          disabled={busy || on === null}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-60 ${
            on ? "border-blue bg-blue" : "border-ink/60 bg-paper"
          }`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-0.5 h-5 w-5 rounded-full transition-all ${on ? "left-[1.375rem] bg-white" : "left-0.5 bg-ink/70"}`}
          />
        </button>
      </div>
      <p role="status" className="mt-3 text-sm text-ink/75">
        {on === null ? (
          <span className="font-semibold text-pin">Could not read this setting. Reload the page before changing it.</span>
        ) : (
          <>
            Currently <span className="font-semibold text-ink">{on ? "on" : "off"}</span>
            {busy ? " · Saving…" : saved ? " · Saved." : ""}
          </>
        )}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-pin">
          {error}
        </p>
      )}
      {dialog}
    </div>
  );
}
