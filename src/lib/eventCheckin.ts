import { safeUrl } from "@/lib/url";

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

/** Columns added by migration 0059; read separately so older databases still work. */
export type EventExtras2 = {
  ends_at: string | null;
  checkin_requires_code: boolean | null;
  photos_need_approval: boolean | null;
};
export const EXTRAS2_COLUMNS = "ends_at, checkin_requires_code, photos_need_approval";

/** A venue code from the URL (?c=), cleaned, or null. */
export function cleanCode(v: string | null | undefined): string | null {
  const t = (v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  return t.length >= 4 ? t : null;
}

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
  /** Check-in needs the venue code (migration 0059). */
  requiresCode: boolean;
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
    requiresCode: r.requires_code === true,
  };
}

/** "Mechanical · Class of 2004" */
export function attendeeLine(a: Pick<Attendee, "branch" | "graduation_year" | "user_type">): string {
  const parts: string[] = [];
  if (a.branch) parts.push(a.branch);
  if (a.graduation_year) parts.push(a.user_type === "student" ? `Batch of ${a.graduation_year}` : `Class of ${a.graduation_year}`);
  return parts.join(" · ");
}

/** The most photos one member can post for one event (event_photo_add). */
export const PHOTO_LIMIT = 10;

/**
 * A message fit to show a member, from a Supabase, storage or browser error.
 * Messages our own database functions raise are already written for people
 * and pass through; technical ones (JWT, RLS, network, decoding) are mapped.
 */
export function friendlyError(e: unknown, fallback = "That did not go through. Please try again."): string {
  const msg = String((e as { message?: unknown } | null)?.message ?? "").trim();
  if (!msg) return fallback;
  if (/jwt|refresh token|not authenticated|auth session missing/i.test(msg))
    return "You were signed out. Refresh the page and sign in again.";
  if (/failed to fetch|network|load failed|timed? ?out|fetch error/i.test(msg))
    return "The connection dropped. Check your signal and try again.";
  if (/row-level security|violates|permission denied|unauthori[sz]ed|403/i.test(msg))
    return "You can't do that right now. Refresh the page and try again.";
  if (/payload too large|exceeded the maximum|entity too large|413/i.test(msg))
    return "That photo is too large. Try a smaller one.";
  if (/could not be decoded|decode|source image/i.test(msg))
    return "This photo could not be opened. Try a JPEG or PNG, or take a screenshot of it.";
  if (/duplicate|already exists/i.test(msg)) return "That was already saved.";
  if (/too many/i.test(msg)) return "Too many tries. Please wait a minute.";
  // Our own SQL messages: short, plain, end with a full stop.
  if (msg.length <= 140 && /^[A-Z][^{}<>]*[.!]$/.test(msg) && !/sql|relation|column|function|syntax/i.test(msg)) return msg;
  return fallback;
}


/** How a check-in was made: the venue code, the admin desk, or self-reported. */
export function sourceLabel(source: string | null | undefined): "Venue" | "Desk" | "Self" {
  if (source === "venue") return "Venue";
  if (source === "staff") return "Desk";
  return "Self";
}

/** Check-ins per graduation year, biggest batch first ("No year" last). */
export function batchSummary(rows: { graduation_year: number | null }[]): { year: number | null; count: number }[] {
  const by = new Map<number | null, number>();
  for (const r of rows) by.set(r.graduation_year ?? null, (by.get(r.graduation_year ?? null) ?? 0) + 1);
  return Array.from(by, ([year, count]) => ({ year, count })).sort((a, b) =>
    a.year === null ? 1 : b.year === null ? -1 : b.count - a.count || b.year - a.year
  );
}

/**
 * When an event is over: its end time, else when attendance closes, else
 * three hours after it starts.
 */
export function eventEndMs(eventDate: string, endsAt?: string | null, closesAt?: string | null): number {
  const pick = [endsAt, closesAt].map((v) => (v ? new Date(v).getTime() : NaN)).find((n) => !isNaN(n));
  if (pick !== undefined) return pick;
  return new Date(eventDate).getTime() + 3 * 3600 * 1000;
}

export type EventPhase = "upcoming" | "live" | "past";

export function eventPhase(eventDate: string, endsAt?: string | null, closesAt?: string | null, now = Date.now()): EventPhase {
  const start = new Date(eventDate).getTime();
  if (isNaN(start)) return "upcoming";
  if (now >= eventEndMs(eventDate, endsAt, closesAt)) return "past";
  return now >= start ? "live" : "upcoming";
}

/** True for an online event ("Online", "Zoom", "Google Meet", …). */
export function isOnlineLocation(location: string | null | undefined): boolean {
  return /\b(online|virtual|zoom|google meet|meet\.google|teams|webinar|livestream|live stream|youtube)\b/i.test(location ?? "");
}

/**
 * A cover picture safe to show: an absolute http(s) URL, or a file on this
 * site ("/events/…"). Our own domain becomes a path, so previews load their
 * own copy.
 */
export function coverSrc(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  if (/^\/[^/\\]/.test(t)) return t;
  return safeUrl(t)?.replace(/^https:\/\/(www\.)?bmscealumni\.org(?=\/)/, "") ?? null;
}
