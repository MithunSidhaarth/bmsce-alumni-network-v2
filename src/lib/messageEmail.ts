// "You have a new message" emails. Server only.
//
// A trigger leaves one waiting row per member and conversation; this collects
// them with the server secret and sends each through Resend. The database
// decides what is due (unread, not throttled, member not mid-conversation),
// so calling this often is safe and cheap.
import { serverClient, serverSecret } from "@/lib/server/cron";
import { mailerConfigured, siteUrl } from "@/lib/newsletter";

type Claimed = {
  email: string;
  recipient_name: string | null;
  sender_name: string;
  sender_photo: string | null;
  preview: string | null;
  unread: number;
  thread_id: string;
  unsubscribe_token: string;
  /** Earlier failed attempts (0051); absent before that migration. */
  attempts?: number;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A display name is member-controlled. Strip control characters (CR/LF could
// otherwise be abused wherever the subject is turned into a header), collapse
// whitespace and cap the length.
const cleanName = (name: string | null | undefined, max = 60) => {
  // eslint-disable-next-line no-control-regex
  const s = (name ?? "").replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim();
  return (s.length > max ? `${s.slice(0, max - 1).trimEnd()}\u2026` : s) || "A member";
};

// Only load avatars from our own Supabase Storage public bucket: an arbitrary
// https URL would let a member track who opens the email (and from where).
function safeAvatar(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const storage = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://invalid.supabase.co");
    if (u.protocol !== "https:" || u.username || u.password) return null;
    if (u.host !== storage.host) return null;
    if (!u.pathname.startsWith("/storage/v1/object/public/")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const firstName = (name: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there";

export function renderMessageEmail(m: Claimed) {
  const base = siteUrl();
  const open = `${base}/messages/${m.thread_id}`;
  const unsubscribe = `${base}/unsubscribe/messages?token=${m.unsubscribe_token}`;
  const more = m.unread > 1 ? `${m.unread} new messages` : "a new message";
  const sender = cleanName(m.sender_name);
  const subject = `New message from ${sender} on the BMSCE Alumni Network`;
  const initial = esc((sender[0] ?? "A").toUpperCase());
  const photo = safeAvatar(m.sender_photo);
  const avatar = photo
    ? `<img src="${esc(photo)}" alt="" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:999px;border:0;object-fit:cover;">`
    : `<div style="width:48px;height:48px;border-radius:999px;background:#016ed2;color:#ffffff;font:bold 20px/48px Helvetica,Arial,sans-serif;text-align:center;">${initial}</div>`;
  const preview = (m.preview ?? "").trim();

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f5f8;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preview.slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;"><tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dadde2;">
    <tr><td style="padding:22px 32px;background:#016ed2;">
      <a href="${base}"><img src="${base}/brand/logo-white.png" alt="BMSCE Alumni Network" width="170" height="60" style="display:block;border:0;width:170px;height:60px;"></a>
    </td></tr>
    <tr><td style="padding:30px 32px 8px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#212529;">
      Hi ${esc(firstName(m.recipient_name))}, you have ${more} on the BMSCE Alumni Network.
    </td></tr>
    <tr><td style="padding:16px 32px 4px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dadde2;border-radius:14px;">
        <tr><td style="padding:18px 20px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td valign="top" style="padding-right:14px;">${avatar}</td>
            <td valign="top">
              <div style="font:bold 16px/1.3 Helvetica,Arial,sans-serif;color:#212529;">${esc(sender)}</div>
              ${preview ? `<div style="margin-top:6px;font:400 15px/1.55 Helvetica,Arial,sans-serif;color:#50555b;white-space:pre-line;">${esc(preview)}</div>` : ""}
            </td>
          </tr></table>
        </td></tr>
      </table>
    </td></tr>
    <tr><td style="padding:22px 32px 30px;">
      <a href="${open}" style="display:inline-block;padding:13px 24px;background:#016ed2;color:#ffffff;font:bold 15px/1 Helvetica,Arial,sans-serif;text-decoration:none;border-radius:999px;">Reply</a>
    </td></tr>
    <tr><td style="padding:20px 32px 26px;border-top:1px solid #dadde2;font:400 12px/1.6 Helvetica,Arial,sans-serif;color:#50555b;">
      The message above was written by a member, not by the BMSCE Alumni Network team. We will never ask for your password or for payment by email.<br><br>
      You're getting this because you're a member of the BMSCE Alumni Network and someone sent you a message. Messages are private between the two of you. We email at most once every few hours per conversation, and not once you have read it.<br>
      <a href="${unsubscribe}" style="color:#016ed2;">Stop emailing me about new messages</a>
    </td></tr>
  </table>
</td></tr></table></body></html>`;

  const text = [
    `Hi ${firstName(m.recipient_name)}, you have ${more} on the BMSCE Alumni Network.`,
    "",
    `${sender}:`,
    preview,
    "",
    `Reply: ${open}`,
    "",
    "The message above was written by a member, not by the BMSCE Alumni Network team. We will never ask for your password or for payment by email.",
    "You're getting this because you're a member of the BMSCE Alumni Network and someone sent you a message.",
    `Stop these emails: ${unsubscribe}`,
  ].join("\n");

  return { subject, html, text, unsubscribe };
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** The RFC 8058 one-click endpoint (POST); a GET there opens the confirm page. */
export function messageOneClickUrl(token: string) {
  return `${siteUrl()}/api/unsubscribe/messages?token=${encodeURIComponent(token)}`;
}

type SendOutcome = "sent" | "retry" | "dropped";

async function sendMessageEmail(m: Claimed): Promise<SendOutcome> {
  const { subject, html, text } = renderMessageEmail(m);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.NEWSLETTER_FROM,
        to: [m.email],
        subject,
        html,
        text,
        headers: {
          "List-Unsubscribe": `<${messageOneClickUrl(m.unsubscribe_token)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return "sent";
    // Rate limited or a provider/server error: try again later. Anything else
    // (invalid address, rejected content) will not get better by retrying.
    return res.status === 429 || res.status >= 500 ? "retry" : "dropped";
  } catch {
    return "retry"; // network error or timeout
  }
}

/**
 * Send every message email that is due. Never throws.
 *
 * Claims a small number at a time and sends them in pairs with a pause in
 * between, which keeps inside Resend's default rate limit. Anything that
 * fails for a temporary reason, or that this call had no time left for, goes
 * back to the outbox with message_email_requeue, which backs off and gives up
 * after a few attempts.
 */
export async function dispatchMessageEmails(): Promise<{ configured: boolean; sent: number; failed: number; requeued: number }> {
  const secret = serverSecret();
  const result = { configured: Boolean(secret && mailerConfigured()), sent: 0, failed: 0, requeued: 0 };
  if (!result.configured) return result;
  const supabase = serverClient();
  const BATCH = 2;
  const PAUSE_MS = 1100;
  const BUDGET_MS = 40_000;
  const started = Date.now();
  try {
    const { data, error } = await supabase.rpc("message_email_claim", { p_secret: secret, p_limit: 20 });
    if (error || !data) return result;
    const rows = data as Claimed[];
    const retry: Claimed[] = [];
    let i = 0;
    for (; i < rows.length; i += BATCH) {
      if (Date.now() - started > BUDGET_MS) break;
      const batch = rows.slice(i, i + BATCH);
      const outcomes = await Promise.all(batch.map((m) => sendMessageEmail(m)));
      outcomes.forEach((o, k) => {
        if (o === "sent") result.sent += 1;
        else {
          result.failed += 1;
          if (o === "retry") retry.push(batch[k]);
        }
      });
      if (i + BATCH < rows.length) await sleep(PAUSE_MS);
    }
    // Claimed but not attempted (out of time): hand back without counting
    // an attempt against them.
    const untried = rows.slice(i).map((m) => ({ ...m, attempts: Math.max(0, (m.attempts ?? 0) - 1) }));
    const back = [...retry, ...untried];
    if (back.length) {
      const { data: n } = await supabase.rpc("message_email_requeue", {
        p_secret: secret,
        p_items: back.map((m) => ({ thread_id: m.thread_id, token: m.unsubscribe_token, attempts: m.attempts ?? 0 })),
      });
      result.requeued = typeof n === "number" ? n : 0;
    }
  } catch {
    // Best effort: the message itself is already delivered in the app.
  }
  return result;
}
