#!/usr/bin/env node
// Checks or applies the hosted Supabase Auth email setup (see
// supabase/templates/README.md).
//
//   SUPABASE_ACCESS_TOKEN=sbp_... node scripts/auth-emails.mjs check
//   SUPABASE_ACCESS_TOKEN=sbp_... node scripts/auth-emails.mjs apply
//
// `check` prints the settings the email links depend on (Site URL, redirect
// allow-list, Confirm email, SMTP sender, rate limit) and whether the branded
// templates are live. `apply` uploads supabase/templates/*.html and their
// subjects. The token is a personal access token from
// https://supabase.com/dashboard/account/tokens and is never printed.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF ?? "skijunsfrspxmhdbrbva";
const SITE = "https://bmscealumni.org";
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "templates");

// Supabase template key -> [file, subject]
const TEMPLATES = {
  confirmation: ["confirm-signup.html", "Confirm your email for BMSCE Alumni Network"],
  magic_link: ["magic-link.html", "Your BMSCE Alumni Network sign-in link"],
  recovery: ["reset-password.html", "Reset your BMSCE Alumni Network password"],
  invite: ["invite.html", "You are invited to BMSCE Alumni Network"],
  email_change: ["email-change.html", "Confirm your new email for BMSCE Alumni Network"],
};

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("Set SUPABASE_ACCESS_TOKEN (https://supabase.com/dashboard/account/tokens).");
  process.exit(1);
}
const api = `https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

async function getConfig() {
  const res = await fetch(api, { headers });
  if (!res.ok) throw new Error(`GET config/auth failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function check(c) {
  const allow = (c.uri_allow_list ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const has = (re) => allow.some((u) => re.test(u));
  const rows = [
    ["Site URL", c.site_url, c.site_url?.replace(/\/$/, "") === SITE],
    ["Allow-list: domain callback", allow.find((u) => u.startsWith(`${SITE}/auth/callback`)) ?? "missing", has(/^https:\/\/bmscealumni\.org\/auth\/callback\*\*$/)],
    ["Allow-list: domain confirm", allow.find((u) => u.startsWith(`${SITE}/auth/confirm`)) ?? "missing", has(/^https:\/\/bmscealumni\.org\/auth\/confirm\*\*$/)],
    // A wildcard over *.vercel.app lets any Vercel project receive sign-in
    // codes (security-2 C2). Previews belong on a separate Supabase project.
    ["Allow-list: no *.vercel.app wildcard", allow.find((u) => /\*[^/]*\.vercel\.app/.test(u)) ?? "none", !allow.some((u) => /\*[^/]*\.vercel\.app/.test(u))],
    ["Allow-list: no localhost in prod", allow.find((u) => u.includes("localhost")) ?? "none", !allow.some((u) => u.includes("localhost"))],
    ["Template links use /auth/confirm", (c.mailer_templates_magic_link_content ?? "").includes("/auth/confirm?token_hash=") ? "yes" : "no", (c.mailer_templates_magic_link_content ?? "").includes("/auth/confirm?token_hash=")],
    ["Confirm email", c.mailer_autoconfirm ? "OFF (autoconfirm on)" : "ON", !c.mailer_autoconfirm],
    ["Custom SMTP", c.smtp_host ? `${c.smtp_host} as ${c.smtp_admin_email ?? "?"}` : "built-in (rate limited)", Boolean(c.smtp_host)],
    ["Email rate limit / hour", c.rate_limit_email_sent, (c.rate_limit_email_sent ?? 0) >= 30],
    ...Object.entries(TEMPLATES).map(([k]) => [
      `Template: ${k}`,
      (c[`mailer_templates_${k}_content`] ?? "").includes("/brand/logo-white.png") ? "branded" : "default",
      (c[`mailer_templates_${k}_content`] ?? "").includes("/brand/logo-white.png"),
    ]),
  ];
  for (const [name, value, ok] of rows) console.log(`${ok ? "ok  " : "FIX "} ${name.padEnd(30)} ${value}`);
  console.log(`\nAll URLs in the allow-list:\n  ${allow.join("\n  ") || "(none)"}`);
}

async function apply() {
  const body = {};
  for (const [key, [file, subject]] of Object.entries(TEMPLATES)) {
    body[`mailer_subjects_${key}`] = subject;
    body[`mailer_templates_${key}_content`] = readFileSync(join(dir, file), "utf8");
  }
  const res = await fetch(api, { method: "PATCH", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`PATCH config/auth failed: ${res.status} ${await res.text()}`);
  console.log("Templates applied.\n");
}

const cmd = process.argv[2] ?? "check";
if (cmd === "apply") await apply();
else if (cmd !== "check") {
  console.error("Usage: node scripts/auth-emails.mjs [check|apply]");
  process.exit(1);
}
check(await getConfig());
