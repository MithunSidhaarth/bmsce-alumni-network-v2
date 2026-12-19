// Shared by /auth/callback and /auth/confirm: the public base URL that
// post-login redirects land on.
//
// Production builds the base from NEXT_PUBLIC_SITE_URL and never from request
// headers: X-Forwarded-Host / X-Forwarded-Proto are attacker-controllable
// behind any proxy that doesn't overwrite them, and trusting "*.vercel.app"
// would trust every Vercel project in the world.
//
// Vercel preview deployments (VERCEL_ENV=preview) may use their own
// deployment or branch URL (VERCEL_URL / VERCEL_BRANCH_URL), and nothing else.
// Local development uses the request's own origin.

function siteOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return null;
    return u.origin;
  } catch {
    return null;
  }
}

function hostOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(`https://${value.split(",")[0].trim()}`).host.toLowerCase();
  } catch {
    return null;
  }
}

/** The hosts a preview deployment may redirect to: its own URLs only. */
function previewHosts(): string[] {
  return [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]
    .map((h) => hostOf(h))
    .filter((h): h is string => Boolean(h && h.endsWith(".vercel.app")));
}

export function publicBase(request: Request): string {
  const { origin } = new URL(request.url);

  if (process.env.NODE_ENV === "development") return origin;

  if (process.env.VERCEL_ENV === "preview") {
    const allowed = previewHosts();
    const asked = hostOf(request.headers.get("x-forwarded-host")) ?? hostOf(new URL(request.url).host);
    if (asked && allowed.includes(asked)) return `https://${asked}`;
    if (allowed[0]) return `https://${allowed[0]}`;
  }

  const site = siteOrigin();
  if (!site) return origin;
  // The www / apex twin of the site is served by the same deployment; stay on
  // the host the visitor used so the session cookie just written applies.
  const siteHost = new URL(site).hostname;
  const here = new URL(origin).hostname;
  if (here !== siteHost && (here === `www.${siteHost}` || `www.${here}` === siteHost)) {
    return `https://${here}`;
  }
  return site;
}
