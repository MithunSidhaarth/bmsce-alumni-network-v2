import type { SupabaseClient, User } from "@supabase/supabase-js";
import { safeNextPath } from "@/lib/nav";

/**
 * The verification step after sign-in: a member who is not verified links
 * LinkedIn or uploads one supporting document. Either completes the step; an
 * admin still approves them. See migration 0053.
 */
export type DocumentStatus = "none" | "pending" | "approved" | "rejected";

export type VerificationState = {
  linkedin_linked: boolean;
  document_status: DocumentStatus;
  verification_status: string;
  /** Verified, or LinkedIn linked, or a document sent. */
  done: boolean;
  /** The admin switch: when false the step can be put off. */
  required: boolean;
};

export const VERIFY_PATH = "/onboarding/verify";

/** "/onboarding/verify?next=…", keeping where the member was going. */
export function verifyPath(next?: string | null): string {
  const dest = safeNextPath(next);
  if (dest === "/" || dest.startsWith("/onboarding")) return VERIFY_PATH;
  return `${VERIFY_PATH}?next=${encodeURIComponent(dest)}`;
}

/**
 * The member's state. Uses my_verification_state() (0053) and falls back to
 * reading the same facts directly, so the step works before the migration is
 * applied.
 */
export async function getVerificationState(
  supabase: SupabaseClient,
  user: User,
): Promise<VerificationState> {
  try {
    const { data, error } = await supabase.rpc("my_verification_state");
    if (!error && data && typeof data === "object") {
      const d = data as Partial<VerificationState>;
      return {
        linkedin_linked: d.linkedin_linked === true,
        document_status: (d.document_status as DocumentStatus) ?? "none",
        verification_status: d.verification_status ?? "unverified",
        done: d.done === true,
        required: d.required !== false,
      };
    }
  } catch {
    // fall through
  }

  const linked = (user.identities ?? []).some((i) => i.provider === "linkedin_oidc");
  const [{ data: profile }, { count }, required] = await Promise.all([
    supabase.from("profiles").select("verification_status").eq("id", user.id).maybeSingle(),
    supabase
      .from("verification_documents")
      .select("id", { count: "exact", head: true })
      .eq("member_id", user.id),
    readStepRequired(supabase),
  ]);
  const vs = (profile?.verification_status as string | undefined) ?? "unverified";
  const docs = count ?? 0;
  return {
    linkedin_linked: linked,
    document_status: docs === 0 ? "none" : vs === "verified" ? "approved" : vs === "rejected" ? "rejected" : "pending",
    verification_status: vs,
    done: vs === "verified" || linked || docs > 0,
    required,
  };
}

/** site_settings.verification_step_required; on by default. */
export async function readStepRequired(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await supabase
      .from("site_settings")
      .select("verification_step_required")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return true;
    return (data as { verification_step_required?: boolean }).verification_step_required !== false;
  } catch {
    return true;
  }
}

/**
 * Where a signed-in, onboarded member should go instead of `next`, if the
 * step is required and not done yet; otherwise null. Never throws.
 */
/**
 * True when `next` is an event check-in (a QR scan at the venue). The
 * verification step never blocks those: check-in is open to every signed-in,
 * onboarded member, and nobody should be stuck at the gate uploading an ID.
 * They are reminded to verify afterwards.
 */
export function isCheckinDestination(next: string | null | undefined): boolean {
  if (!next) return false;
  return /^\/events\/[^/?#]+\?(?:[^#]*&)?checkin=1(?:[&#]|$)/.test(next) ||
    /^\/(?:e\/[^/?#]+|alumni-day)(?:[?#]|$)/.test(next);
}

export async function verificationGate(
  supabase: SupabaseClient,
  user: User,
  next: string,
): Promise<string | null> {
  try {
    if (next.startsWith(VERIFY_PATH)) return null;
    if (isCheckinDestination(next)) return null;
    const state = await getVerificationState(supabase, user);
    if (state.done || !state.required) return null;
    return verifyPath(next);
  } catch {
    return null;
  }
}
