// Batch size for both the initial server-rendered gallery page and every
// subsequent infinite-scroll fetch. Lives outside GalleryGrid.tsx (a "use
// client" file) on purpose: a server component importing a plain constant
// from a client module can get the client reference proxy instead of the
// real value (it evaluated to `undefined` here, turning `.range(0,
// GALLERY_PAGE_SIZE - 1)` into `.range(0, NaN)` and silently returning zero
// rows) — keeping shared constants in a plain module sidesteps that.
export const GALLERY_PAGE_SIZE = 40;

// Gallery rows with the year of the event a photo belongs to, when it is
// linked to one. uploaded_at is when the photo was added, not when it was
// taken, so it is never shown as a date; only an event's date is.
export const GALLERY_SELECT = "id, image_url, thumbnail_url, caption, uploaded_by, uploaded_at, event:events(event_date)";
export const GALLERY_SELECT_PLAIN = "id, image_url, thumbnail_url, caption, uploaded_by, uploaded_at";

type EventDate = { event_date: string | null };
export type GalleryRow = {
  id: string;
  image_url: string;
  thumbnail_url: string;
  caption: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
  event?: EventDate | EventDate[] | null;
};

/** Plain gallery photos, each with `year` set from its event when there is one. */
export function withYear(rows: GalleryRow[]) {
  return rows.map(({ event, ...p }) => {
    const ev = Array.isArray(event) ? event[0] : event;
    const y = ev?.event_date ? new Date(ev.event_date).getUTCFullYear() : null;
    return { ...p, year: y && Number.isFinite(y) ? y : null };
  });
}

/** The year to print beside a caption: only when the data has one and the caption does not already say it. */
export function photoYearLabel(p: { caption: string | null; year?: number | null }): string | null {
  if (!p.year) return null;
  const y = String(p.year);
  return p.caption?.includes(y) ? null : y;
}
