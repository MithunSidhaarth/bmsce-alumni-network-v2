// Shared by /auth/callback and /auth/confirm: the public base URL that
// post-login redirects should land on.
//
// Behind a proxy (Vercel/Netlify/etc.) the request `origin` can be an internal
// host or http. Honour X-Forwarded-Host so redirects land on the real public
// domain, but only when it is on the allowlist (it is attacker-controllable),
// and only honour X-Forwarded-Proto when it is exactly "http" or "https" —
// anything else ("javascript", "https://evil.com#", …) falls back to https.

// Hosts allowed to appear in the redirect base, checked against the parsed
// X-Forwarded-Host with any port stripped — never a substring/prefix match on
// the raw header, so lookalikes like "evil.vercel.app.attacker.com" or
// "notvercel.app" can't slip through.
const ALLOWED_HOSTS = [
  new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").hostname,
  // Add the production custom domain here once one is configured.
];

function isAllowedHost(host: string) {
  // Preview deploys use generated *.vercel.app subdomains — block them and
  // login breaks on every preview branch.
  return ALLOWED_HOSTS.includes(host) || host.endsWith(".vercel.app");
}

/** "http" or "https" from X-Forwarded-Proto (first value only); https otherwise. */
export function forwardedProto(request: Request): "http" | "https" {
  const raw = (request.headers.get("x-forwarded-proto") ?? "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return raw === "http" ? "http" : "https";
}

export function publicBase(request: Request): string {
  const { origin } = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocal = process.env.NODE_ENV === "development";

  const originHost = new URL(origin).hostname;
  let forwardedHostname: string | null = null;
  let forwardedHostPort: string | null = null;
  if (forwardedHost) {
    try {
      const parsed = new URL(`http://${forwardedHost}`);
      forwardedHostname = parsed.hostname;
      forwardedHostPort = parsed.host; // hostname[:port], normalised
    } catch {
      forwardedHostname = null;
    }
  }
  const trusted =
    forwardedHostname &&
    forwardedHostPort &&
    (forwardedHostname === originHost || isAllowedHost(forwardedHostname))
      ? forwardedHostPort
      : null;

  return !isLocal && trusted ? `${forwardedProto(request)}://${trusted}` : origin;
}
