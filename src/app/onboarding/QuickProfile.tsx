"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { said } from "@/lib/fail";
import Icon from "@/components/v2/Icon";
import type { UserType } from "@/lib/types";
import { BRANCH_CHOICES } from "./ProfileWizard";

/**
 * The short path for someone signing up at the gate to check in: name, year
 * and branch, then straight back to the event. The rest of the profile can
 * be finished later (the home page keeps offering it).
 */
export default function QuickProfile({
  userId,
  initialName,
  initialYear,
  initialBranch,
  photo,
  requestedUserType,
  next,
  eventTitle,
  fullHref,
}: {
  userId: string;
  initialName: string;
  initialYear: number | null;
  initialBranch: string | null;
  photo: string | null;
  requestedUserType: UserType | null;
  /** The check-in page to go back to (already checked with safeNextPath). */
  next: string;
  eventTitle: string | null;
  /** The full profile wizard, for anyone who would rather do it all now. */
  fullHref: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const thisYear = new Date().getFullYear();
  const known = BRANCH_CHOICES.some((b) => b.value === initialBranch);
  const [name, setName] = useState(initialName);
  const [year, setYear] = useState(initialYear ? String(initialYear) : "");
  const [branch, setBranch] = useState(known ? initialBranch ?? "" : initialBranch ? "Other" : "");
  const [branchOther, setBranchOther] = useState(known ? "" : initialBranch ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const y = Number(year);
    if (!name.trim()) errs.name = "Tell us your name.";
    if (!year) errs.year = "Your graduation year (or expected year).";
    else if (!Number.isInteger(y) || y < 1946 || y > thisYear + 6) errs.year = `A year between 1946 and ${thisYear + 6}.`;
    if (!branch) errs.branch = "Pick your branch.";
    else if (branch === "Other" && !branchOther.trim()) errs.branch = "Type your branch.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setSaving(true);
    setFailure(null);
    try {
      const userType: UserType = requestedUserType ?? (y > thisYear ? "student" : "alumni");
      const { error } = await supabase.from("profiles").upsert(
        {
          id: userId,
          user_type: userType,
          full_name: name.trim(),
          graduation_year: y,
          branch: branch === "Other" ? branchOther.trim() : branch,
          ...(photo ? { photo_url: photo } : {}),
          onboarded: true,
        },
        { onConflict: "id" }
      ).select("id");
      if (error) throw error;
      router.push(next);
      router.refresh();
    } catch (err) {
      setFailure(said(err) ?? "Could not save just now. Please try again.");
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg">
      <p className="text-sm font-semibold text-accent">
        {eventTitle ? `Marking your attendance at ${eventTitle}` : "Marking your attendance"}
      </p>
      <h1 className="mt-3 font-display text-[clamp(2rem,7vw,3rem)] leading-[1.02] tracking-tight">
        Three things, then you&rsquo;re in.
      </h1>
      <p className="mt-3 text-[1.0625rem] leading-relaxed text-ink/75">
        Your batchmates find you on the wall by your name, year and branch. You can add the rest of your profile later.
      </p>

      <form noValidate onSubmit={submit} className="mt-8 flex flex-col gap-6">
        <div>
          <label htmlFor="qp-name" className="field-label">Your name</label>
          <input
            id="qp-name"
            className="field"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={120}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "qp-name-err" : undefined}
          />
          {errors.name && <p id="qp-name-err" className="mt-1.5 text-sm text-pin">{errors.name}</p>}
        </div>
        <div>
          <label htmlFor="qp-year" className="field-label">Year you graduated (or will)</label>
          <input
            id="qp-year"
            className="field"
            type="number"
            inputMode="numeric"
            min={1946}
            max={thisYear + 6}
            placeholder="2004"
            value={year}
            onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
            aria-invalid={Boolean(errors.year)}
            aria-describedby={errors.year ? "qp-year-err" : undefined}
          />
          {errors.year && <p id="qp-year-err" className="mt-1.5 text-sm text-pin">{errors.year}</p>}
        </div>
        <div>
          <label htmlFor="qp-branch" className="field-label">Branch</label>
          <select
            id="qp-branch"
            className="field"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            aria-invalid={Boolean(errors.branch)}
            aria-describedby={errors.branch ? "qp-branch-err" : undefined}
          >
            <option value="">Pick your branch</option>
            {BRANCH_CHOICES.map((b) => (
              <option key={b.value} value={b.value}>
                {b.value === "Other" ? "Other" : b.value}
              </option>
            ))}
          </select>
          {branch === "Other" && (
            <input
              className="field mt-2"
              value={branchOther}
              onChange={(e) => setBranchOther(e.target.value)}
              placeholder="Your branch"
              aria-label="Your branch"
              maxLength={80}
            />
          )}
          {errors.branch && <p id="qp-branch-err" className="mt-1.5 text-sm text-pin">{errors.branch}</p>}
        </div>

        {failure && <p role="alert" className="text-sm font-semibold text-pin">{failure}</p>}

        <button type="submit" className="btn min-h-14 text-lg" disabled={saving}>
          {saving ? "Saving…" : "Save and mark my attendance"} <Icon name="arrow" className="h-5 w-5" />
        </button>
        <Link href={fullHref} className="self-center text-sm font-semibold text-ink underline underline-offset-4 hover:no-underline">
          I&rsquo;d rather fill in my whole profile now
        </Link>
      </form>
    </div>
  );
}
