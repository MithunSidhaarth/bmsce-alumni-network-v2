/**
 * LinkedIn profile URL handling, shared by the profile form and by anything
 * that renders the link.
 *
 * Accepted: linkedin.com/in/<handle> on linkedin.com or any of its country
 * subdomains (www., in., uk., ...), with or without the scheme. Anything else
 * (other hosts, company pages, javascript: and friends) is rejected rather
 * than repaired, so a stored value is always a plain https profile link.
 */
const HOST_RE = /^([a-z]{2,3}\.|www\.)?linkedin\.com$/;
const HANDLE_RE = /^[\p{L}\p{N}\-_%.]{3,100}$/u;

export const LINKEDIN_URL_MAX = 300;

export type LinkedInResult = { ok: true; url: string | null } | { ok: false; error: string };

export function normalizeLinkedInUrl(raw: string | null | undefined): LinkedInResult {
  const input = (raw ?? "").trim();
  if (!input) return { ok: true, url: null };
  const bad = (error: string): LinkedInResult => ({ ok: false, error });
  if (input.length > LINKEDIN_URL_MAX) return bad("That link is too long.");

  // Allow "linkedin.com/in/you" and "www.linkedin.com/in/you" without a scheme.
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return bad("Enter a valid link, like https://linkedin.com/in/your-name.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return bad("Enter a valid link, like https://linkedin.com/in/your-name.");
  }
  if (!HOST_RE.test(u.hostname.toLowerCase())) {
    return bad("This must be a linkedin.com link.");
  }
  const parts = u.pathname.split("/").filter(Boolean);
  if (parts[0]?.toLowerCase() !== "in" || !parts[1]) {
    return bad("Use your personal profile link, like https://linkedin.com/in/your-name.");
  }
  let handle = parts[1];
  try {
    handle = decodeURIComponent(handle);
  } catch {
    return bad("That profile link looks malformed.");
  }
  if (!HANDLE_RE.test(handle)) return bad("That profile link looks malformed.");

  // Canonical form: https, no query string, no fragment, no trailing slash.
  return { ok: true, url: `https://${u.hostname.toLowerCase()}/in/${parts[1]}` };
}
