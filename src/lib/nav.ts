/**
 * Sanitize a post-login `next` destination. Only same-origin relative paths
 * (e.g. "/chapters") are allowed — anything that could redirect off-site
 * ("//evil.com", "/\\evil.com", "/\t/evil.com", "https://…", or a non-path)
 * falls back to "/".
 *
 * Browsers and the WHATWG URL parser silently drop tab/CR/LF (and trim
 * leading/trailing C0 controls and spaces), so "/\t/evil.com" is read as
 * "//evil.com". We therefore strip every control and whitespace character
 * first, require a single leading "/" followed by something other than "/"
 * or "\", and finally confirm with the real URL parser that the result stays
 * on a dummy origin.
 */
const DUMMY_ORIGIN = "http://next.invalid";

export function safeNextPath(next: string | null | undefined): string {
  if (!next || typeof next !== "string") return "/";

  // Remove C0/C1 control characters and all Unicode whitespace.
  // eslint-disable-next-line no-control-regex
  const cleaned = next.replace(/[\u0000-\u001F\u007F-\u009F\s]/g, "");

  if (cleaned === "/") return "/";
  if (!/^\/[^/\\]/.test(cleaned)) return "/";

  let url: URL;
  try {
    url = new URL(cleaned, DUMMY_ORIGIN);
  } catch {
    return "/";
  }
  if (url.origin !== DUMMY_ORIGIN) return "/";

  const out = `${url.pathname}${url.search}${url.hash}`;
  // Belt and braces: the normalised path must still be a single-slash path.
  if (!out.startsWith("/") || out.startsWith("//") || out.startsWith("/\\")) {
    return "/";
  }
  return out;
}

/** Why a sign-in attempt came back to /login. */
export type SignInError = "cancelled" | "expired" | "auth";

export function signInError(value: string | null | undefined): SignInError | null {
  if (!value) return null;
  return value === "cancelled" || value === "expired" ? value : "auth";
}

/**
 * "/login?error=…&as=…&next=…": back to sign-in after a failed attempt,
 * keeping where the member was going (e.g. a QR check-in) and the
 * student/alumni choice.
 */
export function loginErrorPath(error: SignInError, next?: string | null, as?: string | null): string {
  const params = new URLSearchParams({ error });
  if (as === "student" || as === "alumni") params.set("as", as);
  const dest = safeNextPath(next);
  if (dest !== "/" && !dest.startsWith("/login")) params.set("next", dest);
  return `/login?${params.toString()}`;
}
