"use client";

import { DEGREES } from "@/lib/dept";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Privacy } from "@/lib/types";
import { useSaveGroup, useSaveStep } from "./SaveGroup";

const DM_OPTIONS: { value: Privacy["dm"]; label: string; hint: string }[] = [
  { value: "members", label: "Any verified member", hint: "Anyone in the Network can start a conversation with you." },
  { value: "chapters", label: "Only people in my chapters", hint: "A member has to share a chapter with you to write first." },
  { value: "nobody", label: "Nobody", hint: "No new conversations. Ones you already have stay open." },
];

const clean = (value: string) =>
  [...new Set(value.split(",").map((s) => s.trim().slice(0, 40)).filter(Boolean))].slice(0, 12);

/**
 * Skills, interests and privacy. Saved straight to the member's own profile
 * row; Row Level Security only lets a member update their own.
 */
export default function ProfileSettings({
  userId,
  skills,
  interests,
  privacy,
  usn,
  degree,
  isStudent = false,
  identityLocked = false,
}: {
  userId: string;
  skills: string[];
  interests: string[];
  privacy: Privacy;
  /** The roll number printed on the member's college ID card, if they gave it. */
  usn: string | null;
  /** Their BMSCE degree, if given: shown as "BE ECE '04" beside their name. */
  degree: string | null;
  isStudent?: boolean;
  /** Verified, set-up profile: an ID number or degree already given is fixed. */
  identityLocked?: boolean;
}) {
  const router = useRouter();
  const [skillText, setSkillText] = useState(skills.join(", "));
  const [interestText, setInterestText] = useState(interests.join(", "));
  const [p, setP] = useState<Privacy>(privacy);
  const [degreeText, setDegreeText] = useState(degree ?? "");
  const [usnText, setUsnText] = useState(usn ?? "");
  const [state, setState] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();
  const usnLocked = identityLocked && Boolean(usn);
  const degreeLocked = identityLocked && Boolean(degree);

  const save = () =>
    start(async () => {
      setState({});
      const roll = usnText.toUpperCase().replace(/[^0-9A-Z]/g, "");
      if (roll && (roll.length < 6 || roll.length > 12)) {
        setState({ error: "An ID number is 6 to 12 letters and digits, for example 1BM19CS001." });
        return;
      }
      // Fields locked after verification are left out, never re-sent.
      const { error } = await createClient()
        .from("profiles")
        .update({
          skills: clean(skillText),
          interests: clean(interestText),
          privacy: p,
          ...(usnLocked ? {} : { usn: roll || null }),
          ...(degreeLocked ? {} : { degree: degreeText || null }),
        })
        .eq("id", userId)
        .select("id");
      if (error)
        setState({
          error:
            error.code === "23505" ? "That ID number is already on another member's profile. Ask an admin if it is yours." : error.message,
        });
      else {
        setState({ ok: "Saved." });
        router.refresh();
      }
    });

  // On Edit profile the page's one Save button saves this section too: the
  // step runs the save above and reports how it went.
  const group = useSaveGroup();
  const waiter = useRef<((error: string | null) => void) | null>(null);
  useEffect(() => {
    if (!waiter.current || (!state.ok && !state.error)) return;
    waiter.current(state.error ?? null);
    waiter.current = null;
  }, [state]);
  useSaveStep(
    "profile-settings",
    group
      ? () =>
          new Promise<string | null>((resolve) => {
            waiter.current = resolve;
            save();
          })
      : null
  );

  const toggle = (key: "show_work" | "show_industry" | "show_location" | "show_linkedin" | "show_online", label: string, hint: string) => (
    <label className="flex items-start gap-3">
      <input type="checkbox" checked={key === "show_linkedin" ? p[key] === true : p[key] !== false} onChange={(e) => setP({ ...p, [key]: e.target.checked })} className="mt-1 h-4 w-4" />
      <span className="text-sm">
        {label}
        <span className="block text-sm text-ink/75">{hint}</span>
      </span>
    </label>
  );

  return (
    <section aria-labelledby="settings-title" className="sheet mt-12 px-5 py-6 sm:px-7">
      <h2 id="settings-title" className="font-display text-2xl">
        Skills, interests, college ID number and privacy
      </h2>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label>
          <span className="field-label">Skills (comma separated)</span>
          <input value={skillText} onChange={(e) => setSkillText(e.target.value)} className="field" placeholder="Structural design, Python, Fundraising" />
        </label>
        <label>
          <span className="field-label">Interests (comma separated)</span>
          <input value={interestText} onChange={(e) => setInterestText(e.target.value)} className="field" placeholder="Trekking, Carnatic music, Startups" />
        </label>
      </div>

      <label className="mt-4 block sm:max-w-xs">
        <span className="field-label">Your BMSCE degree, optional</span>
        <select value={degreeText} onChange={(e) => setDegreeText(e.target.value)} className="field" disabled={degreeLocked}>
          <option value="">Not shown</option>
          {DEGREES.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <span className="mt-1.5 block text-sm text-ink/70">With a degree, your class reads like “BE ECE ’04” on your profile.</span>
      </label>

      <label className="mt-4 block sm:max-w-xs">
        <span className="field-label">College ID number (USN), optional</span>
        <input
          value={usnText}
          onChange={(e) => setUsnText(e.target.value.toUpperCase())}
          disabled={usnLocked}
          maxLength={14}
          autoCapitalize="characters"
          className="field font-mono"
          placeholder="1BM19CS001"
        />
        <span className="mt-1 block text-xs text-ink/70">
          {usnLocked
            ? "Locked after verification. Ask an admin to correct it."
            : "Printed on your ID card, which other members can see on your profile."}
        </span>
      </label>

      <fieldset className="mt-7">
        <legend className="text-[0.9375rem] font-bold">Who can message you first</legend>
        <div className="mt-3 flex flex-col gap-2.5">
          {DM_OPTIONS.map((o) => (
            <label key={o.value} className="flex items-start gap-3">
              <input type="radio" name="dm" checked={p.dm === o.value} onChange={() => setP({ ...p, dm: o.value })} className="mt-1 h-4 w-4" />
              <span className="text-sm">
                {o.label}
                <span className="block text-sm text-ink/75">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-7">
        <legend className="text-[0.9375rem] font-bold">What other members see on your profile</legend>
        <div className="mt-3 flex flex-col gap-2.5">
          {!isStudent && toggle("show_work", "Current posting (company and role)", "Hidden from other members when off.")}
          {!isStudent && toggle("show_industry", "Field of work", "Hidden from other members when off.")}
          {toggle("show_location", "City and country", "Hidden from other members when off.")}
          {toggle("show_linkedin", "LinkedIn link", "Off by default. When on, the LinkedIn URL you saved above appears as a link on your profile.")}
          {toggle("show_online", "Show when I am online", "A dot beside your name in Messages. You still see others when this is off.")}
        </div>
        <p className="mt-3 text-sm leading-relaxed text-ink/75">
          Your email addresses and phone number are never shown on your profile. They are stored separately and are visible only to
          you, the admins, and a mentor or mentee you have accepted.
        </p>
      </fieldset>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {!group && (
          <button type="button" onClick={save} disabled={pending} className="btn">
            {pending ? "Saving" : "Save settings"}
          </button>
        )}
        {state.ok && <p role="status" className="text-sm text-forest">{state.ok}</p>}
        {state.error && <p role="alert" className="text-sm text-pin">{state.error}</p>}
      </div>
    </section>
  );
}
