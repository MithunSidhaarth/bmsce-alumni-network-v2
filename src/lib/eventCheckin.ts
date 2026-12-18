// Event check-in (migration 0052). Shared by the event page, its client
// panel, the /alumni-day redirect and the admin attendance view.

export type EventExtras = {
  slug: string | null;
  featured: boolean | null;
  checkin_opens_at: string | null;
  checkin_closes_at: string | null;
};

export type CheckinStatus = {
  opensAt: string;
  closesAt: string;
  count: number;
  /** When the signed-in member checked in, or null. */
  mine: string | null;
};

export type Attendee = {
  member_id: string;
  full_name: string | null;
  avatar_url: string | null;
  branch: string | null;
  graduation_year: number | null;
  user_type: string | null;
  verified: boolean | null;
  checked_in_at: string;
};

export type AdminAttendee = {
  member_id: string;
  full_name: string | null;
  email: string | null;
  graduation_year: number | null;
  branch: string | null;
  user_type: string | null;
  verification_status: string | null;
  source: string | null;
  checked_in_at: string;
};

/**
 * The check-in window, the same rule as public.event_checkin_window():
 * explicit times when set, otherwise the whole event day in IST.
 */
export function checkinWindow(eventDate: string, extras: Pick<EventExtras, "checkin_opens_at" | "checkin_closes_at"> | null) {
  const day = new Date(eventDate).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const dayStart = new Date(`${day}T00:00:00+05:30`);
  const opensAt = extras?.checkin_opens_at ?? dayStart.toISOString();
  const closesAt = extras?.checkin_closes_at ?? new Date(dayStart.getTime() + 24 * 3600 * 1000).toISOString();
  return { opensAt, closesAt };
}

/** Reads event_checkin_status()'s jsonb, or null if it is not usable. */
export function parseStatus(raw: unknown): CheckinStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.opens_at !== "string" || typeof r.closes_at !== "string") return null;
  return {
    opensAt: r.opens_at,
    closesAt: r.closes_at,
    count: typeof r.count === "number" ? r.count : Number(r.count) || 0,
    mine: typeof r.mine === "string" ? r.mine : null,
  };
}

/** "Mechanical · Class of 2004" */
export function attendeeLine(a: Pick<Attendee, "branch" | "graduation_year" | "user_type">): string {
  const parts: string[] = [];
  if (a.branch) parts.push(a.branch);
  if (a.graduation_year) parts.push(a.user_type === "student" ? `Batch of ${a.graduation_year}` : `Class of ${a.graduation_year}`);
  return parts.join(" · ");
}
