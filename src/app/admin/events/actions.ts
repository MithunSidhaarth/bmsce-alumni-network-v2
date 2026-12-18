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

const httpsUrl = (v: string) => {
  const t = v.trim();
  if (!t) return null;
  if (!/^https:\/\/[^\s]+$/i.test(t)) throw fail("Links must start with https://");
  return t;
};

function validateExtras(x: EventExtrasInput) {
  const slug = x.slug.trim().toLowerCase();
  if (slug && !/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    throw fail("The short link may use lowercase letters, numbers and hyphens only.");
  }
  if (x.checkinEnabled && !slug) throw fail("Check-in events need a short link (it is what the QR code points to).");
  const opens = x.checkinOpensAt ? new Date(x.checkinOpensAt) : null;
  const closes = x.checkinClosesAt ? new Date(x.checkinClosesAt) : null;
  if ((opens && isNaN(opens.getTime())) || (closes && isNaN(closes.getTime()))) throw fail("A check-in time is not valid.");
  if (opens && closes && opens >= closes) throw fail("Check-in must open before it closes.");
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
    slug: slug || null,
    featured: x.featured,
    checkin_enabled: x.checkinEnabled,
    checkin_opens_at: opens ? opens.toISOString() : null,
    checkin_closes_at: closes ? closes.toISOString() : null,
    subtitle: x.subtitle.trim().slice(0, 160) || null,
    register_url: httpsUrl(x.registerUrl),
    contact_email: email || null,
    programme: programme.length ? programme : null,
    people: people.length ? people : null,
  };
}

// The extra columns are written separately, so an event still saves on a
// database without migration 0052 when none of them is used.
async function saveExtras(
  supabase: Awaited<ReturnType<typeof createClient>>,
  id: string,
  x: EventExtrasInput | undefined
) {
  if (!x) return;
  const row = validateExtras(x);
  const { error } = await supabase.from("events").update(row).eq("id", id);
  if (!error) return;
  const unused =
    !row.slug && !row.featured && !row.checkin_enabled && !row.checkin_opens_at && !row.checkin_closes_at &&
    !row.subtitle && !row.register_url && !row.contact_email && !row.programme && !row.people;
  if (error.code === "42703" && unused) return;
  if (error.code === "23505") throw fail("That short link is already used by another event.");
  throw fail(error.message);
}

function validate(input: EventInput) {
  const title = input.title.trim();
  if (!title) throw fail("A title is required.");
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
    rsvp_url: input.rsvpUrl.trim() || null,
  };
}

export async function createEvent(input: EventInput) {
  const { supabase, user } = await requireAdmin();
  const row = validate(input);
  if (input.extras) validateExtras(input.extras);
  const { data, error } = await supabase
    .from("events")
    .insert({ ...row, created_by: user.id })
    .select("id")
    .single();
  if (error) throw fail(error.message);
  await saveExtras(supabase, data.id as string, input.extras);
  revalidatePath("/admin/events");
  revalidatePath("/events");
  return data.id as string;
}

export async function updateEvent(id: string, input: EventInput) {
  const { supabase } = await requireAdmin();
  const row = validate(input);
  if (input.extras) validateExtras(input.extras);
  const { error } = await supabase.from("events").update(row).eq("id", id);
  if (error) throw fail(error.message);
  await saveExtras(supabase, id, input.extras);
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
