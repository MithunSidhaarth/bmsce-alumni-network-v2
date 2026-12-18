import { NextResponse } from "next/server";
import { dispatchAdminAlerts } from "@/lib/adminAlerts";
import { dispatchPush } from "@/lib/push";
import { isCronRequest, serverSecret } from "@/lib/server/cron";

// Admin alert emails (migration 0054) and any waiting push notifications.
// Vercel Hobby runs crons once a day, so this route is also called by the
// daily digests cron, after app opens (flushPush), and can be hit every ten
// minutes by any external scheduler with `Authorization: Bearer $CRON_SECRET`.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!serverSecret()) {
    return NextResponse.json({ error: "APP_SERVER_SECRET is not set" }, { status: 500 });
  }
  const [alerts, push] = await Promise.all([dispatchAdminAlerts({ force: true }), dispatchPush()]);
  return NextResponse.json({ alerts, push });
}
