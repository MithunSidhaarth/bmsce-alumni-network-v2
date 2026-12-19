"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail } from "@/lib/fail";

async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw fail("You need to be signed in.");
  const { data: me } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (me?.role !== "admin") throw fail("Not authorised.");
  return { supabase, user };
}

export type EventExtrasInput = {
  slug: string;
  featured: boolean;
  checkinEnabled: boolean;
  checkinOpensAt: string; // ISO or ""
  checkinClosesAt: string; // ISO or ""
  subtitle: string;
  registerUrl: string;
  contactEmail: string;
  programme: { time: string; title: string; note: string }[];
  people: { role: string; name: string; title: string; photo_url: string }[];
  /** Migration 0059. */
  endsAt?: string; // ISO or ""
  requiresCode?: boolean;
  photosNeedApproval?: boolean;
};

export type EventInput = {
  title: string;
  description: string;
  eventDate: string; // ISO string
  location: string;
  country: string;
  state: string;
  coverImageUrl: string;
  rsvpUrl: string;
  /** Check-in and invitation fields (migration 0052). */
  extras?: EventExtrasInput;
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

const httpsUrl = (v: string) => {
  const t = v.trim();
  if (!t) return null;
  if (!/^https:\/\/[^\s]+$/i.test(t)) throw fail("Links must start with https://");
  return t;
};

function validateExtras(x: EventExtrasInput, eventDate: string) {
  const slug = x.slug.trim().toLowerCase().replace(/-+$/, "");
  if (slug && !/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    throw fail("The short link may use lowercase letters, numbers and hyphens only (at least 2).");
  }
  if (x.checkinEnabled && !slug) throw fail("Events with attendance need a short link (it is what the QR code points to).");
  const opens = x.checkinOpensAt ? new Date(x.checkinOpensAt) : null;
  const closes = x.checkinClosesAt ? new Date(x.checkinClosesAt) : null;
  if ((opens && isNaN(opens.getTime())) || (closes && isNaN(closes.getTime()))) throw fail("An attendance time is not valid.");
  if (opens && closes && opens >= closes) throw fail("Attendance must open before it closes.");
  const ends = x.endsAt ? new Date(x.endsAt) : null;
  if (ends && isNaN(ends.getTime())) throw fail("The end time is not valid.");
  if (ends && ends.getTime() <= new Date(eventDate).getTime()) throw fail("The event must end after it starts.");
  const email = x.contactEmail.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("The contact email does not look right.");
  const clip = (s: string, n: number) => s.trim().slice(0, n);
  const programme = x.programme
    .map((p) => ({ time: clip(p.time, 40), title: clip(p.title, 160), note: clip(p.note, 400) }))
    .filter((p) => p.title);
  const people = x.people
    .map((p) => ({ role: clip(p.role, 60), name: clip(p.name, 120), title: clip(p.title, 600), photo_url: httpsUrl(p.photo_url) ?? "" }))
    .filter((p) => p.name);
  return {
    row: {
      slug: slug || null,
      featured: x.featured,
      checkin_enabled: x.checkinEnabled,
      checkin_opens_at: opens ? opens.toISOString() : null,
      checkin_closes_at: closes ? closes.toISOString() : null,
      subtitle: x.subtitle.trim().slice(0, 160) || null,
      // One link field in the form: it is the event's rsvp_url. The older
      // register_url is cleared so the two never disagree.
      register_url: null as string | null,
      contact_email: email || null,
      programme: programme.length ? programme : null,
      people: people.length ? people : null,
    },
    row2: {
      ends_at: ends ? ends.toISOString() : null,
      checkin_requires_code: Boolean(x.requiresCode),
      photos_need_approval: Boolean(x.photosNeedApproval),
    },
  };
}

/**
 * A short link nobody else uses: `base`, or `base-2`, `base-3`… The event
 * itself (when editing) does not count as a clash.
 */
async function uniqueSlug(supabase: Supabase, base: string, exceptId: string | null): Promise<string> {
  const { data, error } = await supabase.from("events").select("id, slug").like("slug", `${base}%`).limit(200);
  if (error) return base;
  const taken = new Set(
    (data ?? []).filter((r: { id: string; slug: string | null }) => r.id !== exceptId).map((r: { slug: string | null }) => r.slug)
  );
  if (!taken.has(base)) return base;
  for (let n = 2; n < 200; n++) {
    const candidate = `${base.slice(0, 76)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 70)}-${Date.now().toString(36)}`;
}

const unusedExtras = (r: ReturnType<typeof validateExtras>["row"]) =>
  !r.slug && !r.featured && !r.checkin_enabled && !r.checkin_opens_at && !r.checkin_closes_at &&
  !r.subtitle && !r.contact_email && !r.programme && !r.people;
const unusedExtras2 = (r: ReturnType<typeof validateExtras>["row2"]) =>
  !r.ends_at && !r.checkin_requires_code && !r.photos_need_approval;

// Migration 0059's columns, written on their own so an event still saves
// on a database without them, as long as none of them is used.
async function saveExtras2(supabase: Supabase, id: string, row2: ReturnType<typeof validateExtras>["row2"]) {
  const { error } = await supabase.from("events").update(row2).eq("id", id);
  if (!error) return;
  if ((error.code === "42703" || error.code === "PGRST204") && unusedExtras2(row2)) return;
  if (error.code === "42703" || error.code === "PGRST204") throw fail("The end time and the new switches need migration 0059.");
  throw fail(error.message);
}

function validate(input: EventInput) {
  const title = input.title.trim();
  if (!title) throw fail("A title is required.");
  if (title.length < 3) throw fail("The title needs at least 3 characters.");
  if (!input.eventDate) throw fail("A date and time is required.");
  const d = new Date(input.eventDate);
  if (isNaN(d.getTime())) throw fail("That date doesn't look valid.");
  return {
    title,
    description: input.description.trim() || null,
    event_date: d.toISOString(),
    location: input.location.trim() || null,
    country: input.country.trim() || null,
    state: input.state.trim() || null,
    cover_image_url: input.coverImageUrl.trim() || null,
    rsvp_url: httpsUrl(input.rsvpUrl),
  };
}

export async function createEvent(input: EventInput) {
  const { supabase, user } = await requireAdmin();
  const row = validate(input);
  const x = input.extras ? validateExtras(input.extras, row.event_date) : null;
  if (x?.row.slug) x.row.slug = await uniqueSlug(supabase, x.row.slug, null);

  // One insert for the row and its extras, so a failure leaves nothing
  // behind and trying again cannot create a second copy.
  const insert = async (withExtras: boolean) =>
    supabase
      .from("events")
      .insert({ ...row, ...(withExtras && x ? x.row : {}), created_by: user.id })
      .select("id")
      .single();
  let { data, error } = await insert(true);
  if (error?.code === "42703" && x && unusedExtras(x.row)) ({ data, error } = await insert(false));
  if (error?.code === "23505" && x?.row.slug) {
    // Someone took the link a moment ago: take the next one.
    x.row.slug = await uniqueSlug(supabase, x.row.slug, null);
    ({ data, error } = await insert(true));
  }
  if (error || !data) throw fail(error?.message ?? "Could not save the event.");
  const id = data.id as string;
  if (x) await saveExtras2(supabase, id, x.row2);
  revalidatePath("/admin/events");
  revalidatePath("/events");
  return id;
}

export async function updateEvent(id: string, input: EventInput) {
  const { supabase } = await requireAdmin();
  const row = validate(input);
  const x = input.extras ? validateExtras(input.extras, row.event_date) : null;
  if (x?.row.slug) {
    const { data: current } = await supabase.from("events").select("slug").eq("id", id).maybeSingle<{ slug: string | null }>();
    if (current?.slug !== x.row.slug) {
      const free = await uniqueSlug(supabase, x.row.slug, id);
      // A link the admin typed over an existing one is not changed behind
      // their back; a new link (the event had none) gets a free suffix.
      if (free !== x.row.slug && current?.slug) throw fail(`The short link "${x.row.slug}" is used by another event. Try "${free}".`);
      x.row.slug = free;
    }
  }
  const { error } = await supabase.from("events").update({ ...row, ...(x ? x.row : {}) }).eq("id", id);
  if (error?.code === "42703" && x && unusedExtras(x.row)) {
    const retry = await supabase.from("events").update(row).eq("id", id);
    if (retry.error) throw fail(retry.error.message);
  } else if (error?.code === "23505") {
    throw fail("That short link is already used by another event.");
  } else if (error) {
    throw fail(error.message);
  }
  if (x) await saveExtras2(supabase, id, x.row2);
  revalidatePath("/admin/events");
  revalidatePath("/events");
  revalidatePath(`/events/${id}`);
}

export async function deleteEvent(id: string) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("events").delete().eq("id", id);
  if (error) throw fail(error.message);
  revalidatePath("/admin/events");
  revalidatePath("/events");
}

/** What deleting an event takes with it: check-ins, member photos, RSVPs. */
export async function eventDeleteImpact(id: string): Promise<{ checkins: number; photos: number; rsvps: number }> {
  const { supabase } = await requireAdmin();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { checkins: 0, photos: 0, rsvps: 0 };
  const [c, p, r] = await Promise.all([
    supabase.from("event_checkins").select("event_id", { count: "exact", head: true }).eq("event_id", id),
    supabase.from("gallery_photos").select("id", { count: "exact", head: true }).eq("event_id", id),
    supabase.from("event_rsvps").select("event_id", { count: "exact", head: true }).eq("event_id", id),
  ]);
  return { checkins: c.count ?? 0, photos: p.count ?? 0, rsvps: r.count ?? 0 };
}
