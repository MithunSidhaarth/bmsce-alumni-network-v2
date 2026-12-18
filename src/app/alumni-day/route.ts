import type { NextRequest } from "next/server";
import { eventCheckinRedirect } from "@/lib/eventRedirect";

// The link on the first Alumni Day posters: https://bmscealumni.org/alumni-day?src=qr
// An alias for /e/alumni-day-2026, falling back to the latest featured event.
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return eventCheckinRedirect(request, "alumni-day-2026", { fallbackFeatured: true });
}
