// Event check-in (migration 0052). Shared by the event page, its client
// panel, the /alumni-day redirect and the admin attendance view.

export type ProgrammeItem = { time?: string | null; title?: string | null; note?: string | null };
export type EventPerson = { role?: string | null; name?: string | null; title?: string | null; photo_url?: string | null };

export type EventExtras = {
  slug: string | null;
  featured: boolean | null;
  checkin_enabled: boolean | null;
  checkin_opens_at: string | null;
  checkin_closes_at: string | null;
  subtitle: string | null;
  programme: unknown;
  people: unknown;
  register_url: string | null;
  contact_email: string | null;
};

export const EXTRAS_COLUMNS =
  "slug, featured, checkin_enabled, checkin_opens_at, checkin_closes_at, subtitle, programme, people, register_url, contact_email";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The programme, cleaned: only items with a title. */
export function readProgramme(raw: unknown): ProgrammeItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .map((x) => ({ time: str(x.time), title: str(x.title), note: str(x.note) }))
    .filter((x) => x.title);
}

/** The people, cleaned: only entries with a name. */
export function readPeople(raw: unknown): EventPerson[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object")
    .map((x) => ({ role: str(x.role), name: str(x.name), title: str(x.title), photo_url: str(x.photo_url) }))
    .filter((x) => x.name);
}

export type EventPhoto = {
  id: string;
  image_url: string;
  thumbnail_url: string;
  caption: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
};

export const PHOTO_COLUMNS = "id, image_url, thumbnail_url, caption, uploaded_by, uploaded_at";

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
export function checkinWindow(
  eventDate: string,
  extras: { checkin_opens_at: string | null; checkin_closes_at: string | null } | null
) {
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
