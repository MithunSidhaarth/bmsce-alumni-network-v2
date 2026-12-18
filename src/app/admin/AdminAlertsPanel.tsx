"use client";

import { useState, useTransition } from "react";
import { said } from "@/lib/fail";
import { saveAdminAlertPrefs } from "./alertActions";

export type AlertPrefs = Record<string, string>;

const CATEGORIES: { key: string; label: string; hint: string }[] = [
  { key: "signups", label: "Sign-ups", hint: "Each new account; bursts of more than 20 in ten minutes become one rolling update." },
  { key: "verification", label: "Verification queue", hint: "Someone linked LinkedIn or sent a document and is ready to review." },
  { key: "decisions", label: "Verification decisions", hint: "Another admin verified or rejected someone." },
  { key: "safety", label: "Reports and safety", hint: "Reports, suspensions, bans and admin role changes." },
  { key: "events", label: "Events and photos", hint: "Check-in milestones (1st, 50th, every 100th) and photos posted to events." },
  { key: "system", label: "System", hint: "Chapter requests with no lead, failed Instagram syncs or digests, daily graduations." },
];

const LEVELS: { key: string; label: string }[] = [
  { key: "inapp", label: "In-app" },
  { key: "push", label: "+ Push" },
  { key: "email", label: "+ Email" },
];

export default function AdminAlertsPanel({ initial }: { initial: AlertPrefs }) {
  const [prefs, setPrefs] = useState<AlertPrefs>(initial);
  const [busy, startTransition] = useTransition();
  const [status, setStatus] = useState<string | null>(null);

  const choose = (cat: string, level: string) => {
    const before = prefs;
    const next = { ...prefs, [cat]: level };
    setPrefs(next);
    setStatus(null);
    startTransition(async () => {
      try {
        await saveAdminAlertPrefs(next);
        setStatus("Saved.");
      } catch (e) {
        setPrefs(before);
        setStatus(said(e) ?? "Could not save.");
      }
    });
  };

  return (
    <div>
      <p className="text-sm leading-relaxed text-ink/75">
        Every admin gets these in Notifications, marked <span className="rounded-full bg-brand-ink px-2 py-0.5 text-xs font-bold text-white">Admin</span>.
        Choose, for yourself, what also reaches your phone and your inbox. Email comes as one digest at most every ten
        minutes; sign-ups are listed in that digest, never emailed one by one. Security alerts (role changes and bans)
        always email straight away.
      </p>
      <div className="mt-4 divide-y divide-ink/10 rounded-md border border-ink/12">
        {CATEGORIES.map((c) => (
          <fieldset key={c.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <legend className="sr-only">{c.label}</legend>
            <div className="min-w-[14rem] flex-1">
              <p className="text-[0.9375rem] font-semibold text-ink" aria-hidden="true">{c.label}</p>
              <p className="mt-0.5 text-sm text-ink/70">{c.hint}</p>
            </div>
            <div className="flex gap-1.5">
              {LEVELS.map((l) => {
                const id = `alert-${c.key}-${l.key}`;
                const checked = (prefs[c.key] ?? "email") === l.key;
                return (
                  <span key={l.key}>
                    <input
                      id={id}
                      type="radio"
                      name={`alert-${c.key}`}
                      value={l.key}
                      checked={checked}
                      disabled={busy}
                      onChange={() => choose(c.key, l.key)}
                      className="peer sr-only"
                    />
                    <label
                      htmlFor={id}
                      className={`inline-flex cursor-pointer items-center rounded-full border px-3 py-1.5 text-sm font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-blue peer-focus-visible:ring-offset-2 ${
                        checked ? "border-blue bg-blue text-white" : "border-ink/30 text-ink hover:border-ink"
                      }`}
                    >
                      {l.label}
                    </label>
                  </span>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <p role="status" className="mt-2 min-h-[1.25rem] text-sm text-ink/75">
        {busy ? "Saving…" : status}
      </p>
    </div>
  );
}
