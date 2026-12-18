import type { NextRequest } from "next/server";
import { eventCheckinRedirect } from "@/lib/eventRedirect";

// The QR target for any event: https://bmscealumni.org/e/<slug>?src=qr
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return eventCheckinRedirect(request, slug.toLowerCase());
}
