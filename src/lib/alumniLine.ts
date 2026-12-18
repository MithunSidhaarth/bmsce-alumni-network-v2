// One way to say who someone is, wherever a person appears:
// "Branch · Class of YYYY". Students read "Branch · Student · Class of YYYY",
// and anyone without a year is simply "Alumni" (or "Student").
export type AlumniLineInput = {
  user_type?: string | null;
  graduation_year?: number | null;
  branch?: string | null;
};

export function alumniLine(p: AlumniLineInput | null | undefined): string {
  if (!p) return "";
  const student = p.user_type === "student";
  const year = p.graduation_year ? `Class of ${p.graduation_year}` : null;
  const parts = [p.branch?.trim() || null, student ? "Student" : null, year ?? (student ? null : "Alumni")];
  return parts.filter(Boolean).join(" · ");
}
