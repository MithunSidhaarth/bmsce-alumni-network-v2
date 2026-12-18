import { safeNextPath } from "@/lib/nav";

/**
 * The onboarding URL that keeps where the member was going, e.g.
 * "/onboarding?as=alumni&next=%2Fevents%2F…". `next` is re-validated with
 * safeNextPath, and a destination that is onboarding itself is dropped.
 */
export function onboardingPath(as?: string | null, next?: string | null): string {
  const params = new URLSearchParams();
  if (as === "student" || as === "alumni") params.set("as", as);
  const dest = safeNextPath(next);
  if (dest !== "/" && !dest.startsWith("/onboarding")) params.set("next", dest);
  const q = params.toString();
  return q ? `/onboarding?${q}` : "/onboarding";
}
