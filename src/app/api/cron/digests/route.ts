import { NextResponse } from "next/server";
import { sendDigest } from "@/lib/newsletter";
import { dispatchPush } from "@/lib/push";
import { dispatchMessageEmails } from "@/lib/messageEmail";
import { dispatchAdminAlerts } from "@/lib/adminAlerts";
import { isCronRequest, serverClient, serverSecret } from "@/lib/server/cron";

// Sends email digests whose scheduled time has passed. Runs daily from
// vercel.json; each run drains every digest that is due, and resumes any
// digest an earlier run left part-sent. Digests get a shared time budget that
// ends well before maxDuration, leaving room for push and message emails; a
// digest still going when it runs out is paused and continued next run.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const secret = serverSecret();
  if (!secret) {
    return NextResponse.json({ error: "APP_SERVER_SECRET is not set" }, { status: 500 });
  }
  const supabase = serverClient();
  const outcomes: unknown[] = [];
  const deadline = Date.now() + 230_000;
  try {
    for (let i = 0; i < 5; i++) {
      if (Date.now() > deadline - 50_000) break;
      const outcome = await sendDigest(supabase, { secret, digestId: null, deadline });
      if (!outcome.sent && outcome.reason === "Nothing to send.") break;
      outcomes.push(outcome);
      if (outcome.sent && outcome.paused) break;
    }
    const push = await dispatchPush();
    const messageEmails = await dispatchMessageEmails();
    const adminAlerts = await dispatchAdminAlerts({ force: true });
    return NextResponse.json({ processed: outcomes.length, outcomes, push, messageEmails, adminAlerts });
  } catch (e) {
    console.error("[cron/digests]", e);
    return NextResponse.json({ error: "failed", outcomes }, { status: 500 });
  }
}
