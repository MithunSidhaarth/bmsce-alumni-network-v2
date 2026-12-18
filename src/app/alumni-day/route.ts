import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { onboardingPath } from "@/lib/onboarding";

// The link printed on the Alumni Day QR posters:
//   https://bmscealumni.org/alumni-day?src=qr
// Finds the Alumni Day event (by its slug, else the latest featured event)
// and sends the visitor to its check-in, through sign-in and onboarding when
// needed. Every hop keeps the destination.
export const dynamic = "force-dynamic";

const SLUG = "alumni-day-2026";

export async function GET(request: NextRequest) {
  // Only a short, plain tag survives (e.g. "qr", "poster-gate").
  const src = (request.nextUrl.searchParams.get("src") ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);

  const supabase = await createClient();
  let eventId: string | null = null;
  // Before migration 0052 these columns do not exist: the queries error and we
  // fall back to the events list instead of failing.
  const bySlug = await supabase.from("events").select("id").eq("slug", SLUG).maybeSingle<{ id: string }>();
  if (bySlug.data?.id) {
    eventId = bySlug.data.id;
  } else {
    const featured = await supabase
      .from("events")
      .select("id")
      .eq("featured", true)
      .order("event_date", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>();
    eventId = featured.data?.id ?? null;
  }

  const go = (path: string) => {
    const res = NextResponse.redirect(new URL(path, request.nextUrl.origin));
    res.headers.set("Cache-Control", "no-store");
    return res;
  };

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
