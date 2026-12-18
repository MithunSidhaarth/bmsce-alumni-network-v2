// The ways a member can support the Network, as stored in
// public.support_offers.kind (migration 0061). One list for the public form,
// the server action and the admin page.

export const SUPPORT_KINDS = [
  {
    value: "event_sponsorship",
    label: "Sponsor an event",
    blurb: "Cover a reunion, a chapter meetup or Alumni Day: venue, food, prints or prizes.",
  },
  {
    value: "internships",
    label: "Offer internships",
    blurb: "Open internship places at your company for BMSCE students.",
  },
  {
    value: "guest_lecture",
    label: "Give a guest lecture",
    blurb: "Speak to a class or a department about your field, in person or online.",
  },
  {
    value: "scholarship_pledge",
    label: "Pledge to a scholarship",
    blurb: "Tell us what you would like to fund. Nothing is collected on this site; the alumni office follows up with you.",
  },
  {
    value: "mentoring",
    label: "Mentor students or young alumni",
    blurb: "A few conversations a term with someone starting out in your field.",
  },
] as const;

export type SupportKind = (typeof SUPPORT_KINDS)[number]["value"];

export const SUPPORT_STATUSES = [
  { value: "new", label: "New" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "declined", label: "Declined" },
] as const;

export type SupportStatus = (typeof SUPPORT_STATUSES)[number]["value"];

export function supportKindLabel(kind: string): string {
  return SUPPORT_KINDS.find((k) => k.value === kind)?.label ?? kind;
}

export function isSupportKind(v: string): v is SupportKind {
  return SUPPORT_KINDS.some((k) => k.value === v);
}

export function isSupportStatus(v: string): v is SupportStatus {
  return SUPPORT_STATUSES.some((s) => s.value === v);
}
