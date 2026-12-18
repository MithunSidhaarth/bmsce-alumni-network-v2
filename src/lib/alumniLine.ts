import { longDate } from "@/lib/format";

// One way of writing an alum's branch, batch and, where it applies, their
// passing, used by the testimonials and the notable alumni alike.

/**
 * "Electronics & Communication · Class of 1982", or just the part that is
 * known ("Architecture", "Class of 2014"). Null when neither is known.
 */
export function alumLine(p: { dept?: string | null; batch?: string | null }): string | null {
  const dept = p.dept?.trim() ?? "";
  const batch = p.batch?.trim() ?? "";
  const parts: string[] = [];
  if (dept) parts.push(dept);
  if (batch) parts.push(`Class of ${batch}`);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * "Passed away 15 June 2021" for a full date (YYYY-MM-DD), or
 * "Passed away 2021" for a year. Null when not set.
 */
export function passedAwayLine(passedAway?: string | null): string | null {
  const v = passedAway?.trim();
  if (!v) return null;
  return `Passed away ${/^\d{4}-\d{2}-\d{2}$/.test(v) ? longDate(v) : v}`;
}

/**
 * A member wherever they appear (posts, replies, people lists):
 * "Branch · Class of YYYY". Students read "Branch · Student · Class of YYYY";
 * anyone without a year is simply "Alumni" (or "Student").
 */
export function alumniLine(
  p: { user_type?: string | null; graduation_year?: number | null; branch?: string | null } | null | undefined
): string {
  if (!p) return "";
  const student = p.user_type === "student";
  const year = p.graduation_year ? `Class of ${p.graduation_year}` : null;
  const parts = [p.branch?.trim() || null, student ? "Student" : null, year ?? (student ? null : "Alumni")];
  return parts.filter(Boolean).join(" · ");
}
