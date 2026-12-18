import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { onboardingPath } from "@/lib/onboarding";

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
  const dest = `/events/${eventId}?${params.toString()}`;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return go(`/login?next=${encodeURIComponent(dest)}`);

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarded, banned_at")
    .eq("id", user.id)
    .maybeSingle<{ onboarded: boolean | null; banned_at: string | null }>();
  if (profile?.banned_at) return go("/banned");
  if (!profile?.onboarded) return go(onboardingPath(null, dest));
  return go(dest);
}
