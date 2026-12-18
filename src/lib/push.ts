// Sending push notifications. Server only.
//
// Anything that tells a member something (a notification, a direct message)
// leaves a row in a database outbox. This collects the outbox, presenting the
// server secret, and delivers each row to that member's devices. Devices the
// push service reports as gone are removed.
import webpush from "web-push";
import { serverClient, serverSecret } from "@/lib/server/cron";

type Claimed = {
  endpoint: string; p256dh: string; auth_key: string; title: string; body: string | null; link: string | null;
  /** Added in migration 0058 (0051 in PR #32); absent before it. */
  user_id?: string; attempts?: number;
};

export function pushConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && serverSecret());
}

function vapid() {
  const subject = process.env.VAPID_SUBJECT || process.env.NEXT_PUBLIC_SITE_URL || "";
  webpush.setVapidDetails(/^(https:|mailto:)/.test(subject) ? subject : "https://bmsce-alumni-network-v2.vercel.app", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
}

// Real web-push services only. The endpoint is chosen by the browser, but a
// member can store any https URL through push_subscribe, and the server would
// then POST to it (blind SSRF, with our VAPID signature). Anything else is
// treated as gone, so it is pruned.
const PUSH_HOST =
  /^(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && !u.password && PUSH_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** Send one message to one device. Returns "gone" when the device no longer exists. */
export async function sendPush(
  device: { endpoint: string; p256dh: string; auth_key: string },
  message: { title: string; body?: string | null; link?: string | null }
): Promise<"sent" | "gone" | "failed"> {
  if (!isPushEndpoint(device.endpoint)) return "gone";
  vapid();
  try {
    await webpush.sendNotification(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth_key } },
      JSON.stringify({ title: message.title, body: message.body ?? "", link: message.link ?? "/notifications" }),
      // timeout: a push service that never answers must not hold the whole
      // batch (and every message behind it) until the function times out.
      { TTL: 3600, urgency: "normal", timeout: 8000 }
    );
    return "sent";
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
}

/**
 * Deliver everything waiting in the outbox. Safe to call often; never throws.
 *
 * Sends in small parallel batches rather than all at once. A device that
 * fails for a temporary reason gets the message again later (push_requeue
 * backs off and gives up after a few attempts); devices that are gone are
 * removed.
 */
export async function dispatchPush(): Promise<{ configured: boolean; sent: number; gone: number; failed: number; requeued: number }> {
  const result = { configured: pushConfigured(), sent: 0, gone: 0, failed: 0, requeued: 0 };
  if (!result.configured) return result;
  try {
    const supabase = serverClient();
    const secret = serverSecret()!;
    const { data, error } = await supabase.rpc("push_claim", { p_secret: secret, p_limit: 100 });
    if (error || !data) return result;
    const rows = data as Claimed[];
    const gone: string[] = [];
    const retry: Claimed[] = [];
    const BATCH = 10;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const outcomes = await Promise.all(batch.map((row) => sendPush(row, row)));
      outcomes.forEach((outcome, k) => {
        if (outcome === "sent") result.sent += 1;
        else if (outcome === "gone") gone.push(batch[k].endpoint);
        else {
          result.failed += 1;
          retry.push(batch[k]);
        }
      });
    }
    result.gone = gone.length;
    if (gone.length) await supabase.rpc("push_prune", { p_secret: secret, p_endpoints: [...new Set(gone)] });
    const requeue = retry.filter((r) => r.user_id);
    if (requeue.length) {
      const { data: n } = await supabase.rpc("push_requeue", {
        p_secret: secret,
        p_items: requeue.map((r) => ({
          user_id: r.user_id,
          endpoint: r.endpoint,
          title: r.title,
          body: r.body,
          link: r.link,
          attempts: r.attempts ?? 0,
        })),
      });
      result.requeued = typeof n === "number" ? n : 0;
    }
  } catch {
    // Delivery is best effort: the notification itself is already stored.
  }
  return result;
}
