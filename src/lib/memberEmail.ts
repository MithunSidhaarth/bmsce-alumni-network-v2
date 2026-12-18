// "You're verified" / "Not approved" emails to members. Server only.
//
// A trigger (migration 0062) leaves one waiting row per member when an admin
// or verifier decides on them; this collects them with the server secret and
// sends each through Resend. The database only hands back decisions that
// still stand, so a quick change of mind never sends the wrong email.
// Called after each decision and with every admin-alerts run.
import { serverClient, serverSecret } from "@/lib/server/cron";
import { mailerConfigured, siteUrl } from "@/lib/newsletter";

type Claimed = {
  member: string;
  email: string;
  full_name: string | null;
  kind: "verified" | "rejected";
  note: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const firstName = (name: string | null) => (name ?? "").trim().split(/\s+/)[0] || "there";

export function renderMemberEmail(m: Claimed) {
  const base = siteUrl();
  const approved = m.kind === "verified";
  const subject = approved
    ? "You're verified on the BMSCE Alumni Network"
    : "Your BMSCE Alumni Network verification needs another look";
  const cta = approved ? { href: `${base}/directory`, label: "Open the directory" } : { href: `${base}/profile`, label: "Update your proof" };
  const note = (m.note ?? "").trim();
  const lines = approved
    ? [
        "Your account has been checked and approved.",
        "The alumni directory, messages, chapters and events are open to you now.",
      ]
    : [
        "We could not verify your account from what you sent.",
        note ? `Reason: ${note}` : "",
        "Upload a clearer document (college ID, marks card, degree certificate or alumni card) or link your LinkedIn account, and your account goes straight back to the review queue.",
      ].filter(Boolean);

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f5f8;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(lines[0])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;"><tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #dadde2;">
    <tr><td style="padding:22px 32px;background:#016ed2;">
      <a href="${base}"><img src="${base}/brand/logo-white.png" alt="BMSCE Alumni Network" width="170" height="60" style="display:block;border:0;width:170px;height:60px;"></a>
    </td></tr>
    <tr><td style="padding:30px 32px 8px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#212529;">
      Hi ${esc(firstName(m.full_name))},
    </td></tr>
    ${lines
      .map(
        (l) =>
          `<tr><td style="padding:6px 32px;font:400 16px/1.6 Helvetica,Arial,sans-serif;color:#212529;">${esc(l)}</td></tr>`
      )
      .join("")}
    <tr><td style="padding:22px 32px 30px;">
      <a href="${cta.href}" style="display:inline-block;padding:13px 24px;background:#016ed2;color:#ffffff;font:bold 15px/1 Helvetica,Arial,sans-serif;text-decoration:none;border-radius:999px;">${esc(cta.label)}</a>
    </td></tr>
    <tr><td style="padding:20px 32px 26px;border-top:1px solid #dadde2;font:400 12px/1.6 Helvetica,Arial,sans-serif;color:#50555b;">
      You get this email because you signed up to the BMSCE Alumni Network and asked to be verified. Questions? Contact the alumni office: ${esc(base)}/about#contact
    </td></tr>
  </table>
</td></tr></table></body></html>`;

  const text = [`Hi ${firstName(m.full_name)},`, "", ...lines, "", `${cta.label}: ${cta.href}`].join("\n");
  return { subject, html, text };
}

let lastRun = 0;

/** Send every verification email that is waiting. Never throws. */
export async function dispatchMemberEmails(opts: { force?: boolean } = {}): Promise<{ configured: boolean; sent: number; failed: number }> {
  const secret = serverSecret();
  const result = { configured: Boolean(secret && mailerConfigured()), sent: 0, failed: 0 };
  if (!result.configured) return result;
  const now = Date.now();
  if (!opts.force && now - lastRun < 5_000) return result;
  lastRun = now;
  try {
    const { data, error } = await serverClient().rpc("member_emails_claim", { p_secret: secret, p_limit: 50 });
    if (error || !data) return result;
    await Promise.all(
      (data as Claimed[]).map(async (m) => {
        const mail = renderMemberEmail(m);
        try {
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({ from: process.env.NEWSLETTER_FROM, to: [m.email], ...mail }),
            signal: AbortSignal.timeout(15000),
          });
          if (res.ok) result.sent += 1;
          else result.failed += 1;
        } catch {
          result.failed += 1;
        }
      })
    );
  } catch {
    // Best effort: the member already has the in-app notification.
  }
  return result;
}
