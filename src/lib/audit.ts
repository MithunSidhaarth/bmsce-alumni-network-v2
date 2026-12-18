import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Record an admin or verifier action in `admin_audit_log` (shown on
 * /admin/activity).
 *
 * Writes go through the `staff_audit` SECURITY DEFINER function (0062), which
 * re-checks the caller is staff and only accepts short dotted action names
 * ("member.ban", "gallery.delete"). Before 0062 it falls back to the older
 * `log_admin_action`. Decisions in the verification queue and event changes
 * are logged by the database itself.
 *
 * Best effort: a logging failure must never undo an action that already
 * happened, so this never throws.
 */
export async function logAdminAction(
  supabase: SupabaseClient,
  action: string,
  target: string | null,
  details?: Record<string, unknown>
): Promise<void> {
  try {
    const { error } = await supabase.rpc("staff_audit", {
      p_action: action,
      p_target: target,
      p_details: details ?? null,
    });
    if (error && /staff_audit|function|schema cache/i.test(error.message)) {
      await supabase.rpc("log_admin_action", { p_action: action, p_target: target });
    }
  } catch {
    // Auditing is observability, not a control — never let it break the action.
  }
}
