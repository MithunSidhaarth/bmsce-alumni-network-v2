import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { onboardingPath } from "@/lib/onboarding";
import { cleanCode, parseStatus } from "@/lib/eventCheckin";

/**
 * Where a printed QR code lands: the event's check-in, through sign-in and
 * onboarding when needed. Used by /e/<slug> and the /alumni-day alias.
 * With `fallbackFeatured`, an unknown slug falls back to the latest featured
 * event. No event at all: the events list.
 */
export async function eventCheckinRedirect(
  request: NextRequest,
  slug: string,
  { fallbackFeatured = false }: { fallbackFeatured?: boolean } = {}
) {
  // Only a short, plain tag survives (e.g. "qr", "poster-gate").
  const src = (request.nextUrl.searchParams.get("src") ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  // The rotating code from the venue screen's QR (migration 0059).
  const code = cleanCode(request.nextUrl.searchParams.get("c"));

  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, request.nextUrl.origin));
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

  const supabase = await createClient();
  let eventId: string | null = null;
  // Before migration 0052 these columns do not exist: the queries error and
  // the visitor goes to the events list instead of an error page.
  if (/^[a-z0-9][a-z0-9-]{1,80}$/.test(slug)) {
    const bySlug = await supabase.from("events").select("id").eq("slug", slug).maybeSingle<{ id: string }>();
    eventId = bySlug.data?.id ?? null;
  }
  if (!eventId && fallbackFeatured) {
    const featured = await supabase
      .from("events")
      .select("id")
      .eq("featured", true)
      .order("event_date", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();
    eventId = featured.data?.id ?? null;
  }
  if (!eventId) return go("/events");

  const params = new URLSearchParams({ checkin: "1" });
  if (src) params.set("src", src);
  if (code) params.set("c", code);
  const dest = `/events/${eventId}?${params.toString()}`;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // Only ask a visitor to sign in when they can check in right now. Before
    // check-in opens, after it closes, or when it is off, show the event page
    // (it has its own "Sign in" button).
    const { data: raw } = await supabase.rpc("event_checkin_status", { p_event: eventId });
    const status = parseStatus(raw);
    const enabled = Boolean(raw && typeof raw === "object" && (raw as { enabled?: unknown }).enabled === true);
    const now = Date.now();
    const open =
      status !== null && enabled && now >= new Date(status.opensAt).getTime() && now < new Date(status.closesAt).getTime();
    if (!open) return go(`/events/${eventId}`);
    return go(`/login?next=${encodeURIComponent(dest)}`);
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarded, banned_at")
    .eq("id", user.id)
    .maybeSingle<{ onboarded: boolean | null; banned_at: string | null }>();
  if (profile?.banned_at) return go("/banned");
  if (!profile?.onboarded) return go(onboardingPath(null, dest));
  return go(dest);
}

/**
 * The title of the event a sign-in is for, when `next` is a check-in from a
 * QR code (/events/<id>?checkin=1, /e/<slug> or /alumni-day); otherwise
 * null. Used by the login and join pages to say "Sign in to check in to …".
 * Never throws.
 */
export async function checkinEventTitle(next: string | null | undefined): Promise<string | null> {
  if (!next) return null;
  try {
    const supabase = await createClient();
    const byId = /^\/events\/([0-9a-f-]{36})\?(?:[^#]*&)?checkin=1(?:[&#]|$)/i.exec(next);
    const bySlug = /^\/e\/([a-z0-9][a-z0-9-]{1,80})(?:[?#]|$)/.exec(next);
    const alias = /^\/alumni-day(?:[?#]|$)/.test(next);
    if (!byId && !bySlug && !alias) return null;
    const query = supabase.from("events").select("title");
    const { data } = byId
      ? await query.eq("id", byId[1]).maybeSingle<{ title: string }>()
      : await query.eq("slug", bySlug ? bySlug[1] : "alumni-day-2026").maybeSingle<{ title: string }>();
    return data?.title?.trim() || (alias ? "Alumni Day" : null);
  } catch {
    return null;
  }
}
