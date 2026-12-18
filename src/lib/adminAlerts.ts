// Admin alert emails. Server only.
//
// Database triggers (migration 0054) leave rows in an admin email outbox. This
// collects what is due with the server secret and sends it through Resend:
//   * security alerts (role changes, bans): one email each, straight away;
//   * everything else: one digest per admin, at most every ten minutes (the
//     database decides what is due, so calling this often is safe and cheap).
import { serverClient, serverSecret } from "@/lib/server/cron";
import { mailerConfigured, siteUrl } from "@/lib/newsletter";
import { dispatchMemberEmails } from "@/lib/memberEmail";

type Claimed = {
  admin: string;
  email: string;
  admin_name: string | null;
  alert_kind: string;
  alert_category: string;
  alert_title: string;
  alert_body: string | null;
  alert_link: string | null;
  alert_urgent: boolean;
  alert_at: string;
};

export const ALERT_CATEGORIES = [
  { key: "signups", label: "Sign-ups" },
  { key: "verification", label: "Verification queue" },
  { key: "decisions", label: "Verification decisions" },
  { key: "safety", label: "Reports and safety" },
  { key: "events", label: "Events and photos" },
  { key: "system", label: "System" },
] as const;

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Subjects are one line: no CR/LF (header injection), and not too long. */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);

const firstName = (name: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there";

/** Only links into this site: a relative path, made absolute. */
function absolute(link: string | null): string {
  const base = siteUrl();
  if (!link || !link.startsWith("/") || link.startsWith("//")) return `${base}/admin`;
  return `${base}${link}`;
}

function shell(title: string, preheader: string, inner: string) {
  const base = siteUrl();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f3f5f8;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(preheader.slice(0, 120))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;"><tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dadde2;">
    <tr><td style="padding:18px 32px;background:#212529;font:bold 13px/1 Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#ffffff;">
      BMSCE Alumni Network &middot; Admin
    </td></tr>
    ${inner}
    <tr><td style="padding:20px 32px 26px;border-top:1px solid #dadde2;font:400 12px/1.6 Helvetica,Arial,sans-serif;color:#50555b;">
      You get this because you are an admin. Choose what reaches you by email in
      <a href="${base}/admin/settings#admin-alerts" style="color:#016ed2;">Admin alerts</a>. Security alerts always email.
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

function item(a: Claimed) {
  const href = absolute(a.alert_link);
  return `<tr><td style="padding:10px 0;border-bottom:1px solid #eef0f3;">
    <a href="${esc(href)}" style="font:bold 15px/1.4 Helvetica,Arial,sans-serif;color:#212529;text-decoration:none;">${esc(a.alert_title)}</a>
    ${a.alert_body ? `<div style="margin-top:3px;font:400 14px/1.5 Helvetica,Arial,sans-serif;color:#50555b;">${esc(a.alert_body)}</div>` : ""}
    <div style="margin-top:3px;font:400 13px/1.4 Helvetica,Arial,sans-serif;"><a href="${esc(href)}" style="color:#016ed2;">Open</a></div>
  </td></tr>`;
}

export function renderDigest(name: string | null, items: Claimed[]) {
  const subject = oneLine(
    items.length === 1 ? `Admin: ${items[0].alert_title}` : `Admin: ${items.length} updates on the alumni network`
  );
  const groups: { label: string; rows: Claimed[] }[] = ALERT_CATEGORIES.map((c) => ({
    label: c.label as string,
    rows: items.filter((i) => i.alert_category === c.key),
  })).filter((g) => g.rows.length > 0);
  const other = items.filter((i) => !ALERT_CATEGORIES.some((c) => c.key === i.alert_category));
  if (other.length) groups.push({ label: "Other", rows: other });

  const inner = `<tr><td style="padding:26px 32px 6px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#212529;">
      Hi ${esc(firstName(name))}, here is what happened since the last update.
    </td></tr>
    ${groups
      .map(
        (g) => `<tr><td style="padding:16px 32px 0;">
      <div style="font:bold 12px/1 Helvetica,Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#50555b;">${esc(g.label)} (${g.rows.length})</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${g.rows.map(item).join("")}</table>
    </td></tr>`
      )
      .join("")}
    <tr><td style="padding:22px 32px 28px;">
      <a href="${siteUrl()}/admin/review" style="display:inline-block;padding:12px 22px;background:#016ed2;color:#ffffff;font:bold 15px/1 Helvetica,Arial,sans-serif;text-decoration:none;border-radius:999px;">Open the verification queue</a>
    </td></tr>`;

  const text = [
    `Hi ${firstName(name)}, here is what happened since the last update.`,
    "",
    ...groups.flatMap((g) => [
      `${g.label.toUpperCase()} (${g.rows.length})`,
      ...g.rows.map((r) => `- ${r.alert_title}${r.alert_body ? ` — ${r.alert_body}` : ""}\n  ${absolute(r.alert_link)}`),
      "",
    ]),
    `Admin alerts settings: ${siteUrl()}/admin/settings#admin-alerts`,
  ].join("\n");

  return { subject, html: shell(subject, items[0]?.alert_title ?? "", inner), text };
}

export function renderSecurity(name: string | null, a: Claimed) {
  const subject = oneLine(`Security alert: ${a.alert_title}`);
  const inner = `<tr><td style="padding:26px 32px 6px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#212529;">
      Hi ${esc(firstName(name))}, a security-relevant change was just made.
    </td></tr>
    <tr><td style="padding:12px 32px 0;">
      <div style="border-left:4px solid #c8312c;padding:12px 16px;background:#f3f5f8;">
        <div style="font:bold 16px/1.4 Helvetica,Arial,sans-serif;color:#212529;">${esc(a.alert_title)}</div>
        ${a.alert_body ? `<div style="margin-top:6px;font:400 14px/1.5 Helvetica,Arial,sans-serif;color:#50555b;">${esc(a.alert_body)}</div>` : ""}
      </div>
    </td></tr>
    <tr><td style="padding:22px 32px 28px;">
      <a href="${esc(absolute(a.alert_link))}" style="display:inline-block;padding:12px 22px;background:#c8312c;color:#ffffff;font:bold 15px/1 Helvetica,Arial,sans-serif;text-decoration:none;border-radius:999px;">Review now</a>
    </td></tr>`;
  const text = [
    `Hi ${firstName(name)}, a security-relevant change was just made.`,
    "",
    a.alert_title,
    a.alert_body ?? "",
    "",
    `Review: ${absolute(a.alert_link)}`,
  ].join("\n");
  return { subject, html: shell(subject, a.alert_title, inner), text };
}

async function send(to: string, mail: { subject: string; html: string; text: string }): Promise<boolean> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.NEWSLETTER_FROM, to: [to], ...mail }),
      signal: AbortSignal.timeout(15000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

let lastRun = 0;

/**
 * Send every admin alert email that is due. Never throws. Within one server
 * instance it runs at most every 30 seconds (it is called on app opens too).
 */
export async function dispatchAdminAlerts(opts: { force?: boolean } = {}): Promise<{
  configured: boolean;
  sent: number;
  failed: number;
}> {
  const secret = serverSecret();
  const result = { configured: Boolean(secret && mailerConfigured()), sent: 0, failed: 0 };
  if (!result.configured) return result;
  const now = Date.now();
  if (!opts.force && now - lastRun < 30_000) return result;
  lastRun = now;
  // Members' verification emails (0062) ride on every admin-alerts run.
  await dispatchMemberEmails({ force: opts.force });
  try {
    const { data, error } = await serverClient().rpc("admin_alerts_claim", { p_secret: secret, p_limit: 300 });
    if (error || !data) return result;
    const rows = data as Claimed[];
    const byAdmin = new Map<string, Claimed[]>();
    for (const r of rows) {
      const list = byAdmin.get(r.admin) ?? [];
      list.push(r);
      byAdmin.set(r.admin, list);
    }
    const jobs: Promise<boolean>[] = [];
    for (const list of Array.from(byAdmin.values())) {
      const { email, admin_name } = list[0];
      for (const a of list.filter((r) => r.alert_urgent)) jobs.push(send(email, renderSecurity(admin_name, a)));
      const digest = list.filter((r) => !r.alert_urgent);
      if (digest.length) jobs.push(send(email, renderDigest(admin_name, digest)));
    }
    const outcomes = await Promise.all(jobs);
    result.sent = outcomes.filter(Boolean).length;
    result.failed = outcomes.length - result.sent;
  } catch {
    // Best effort: every alert is already in the admins' notifications.
  }
  return result;
}
