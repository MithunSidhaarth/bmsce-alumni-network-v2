import type { SupabaseClient } from "@supabase/supabase-js";
import { fail } from "@/lib/fail";

/**
 * Postgres-backed fixed-window rate limit (check_rate_limit, last defined in
 * supabase/migrations/*_0055_v2_security_port.sql). The bucket must be
 * "<action>:<caller uid>" with <action> on the database's allowlist; anything
 * else is refused there. Throws a user-facing error when the bucket is over
 * its limit for the current window. Direct REST writes are capped separately
 * by the zz_rate_limit triggers.
 *
 * Fails CLOSED: if the limiter itself errors (an unknown bucket name, no
 * session, the database unreachable) the action is refused. A limit that
 * silently stops limiting is worse than a retry.
 */
export async function rateLimit(
  supabase: SupabaseClient,
  bucket: string,
  max: number,
  windowSeconds: number
): Promise<void> {
  const { data, error } = await supabase.rpc("check_rate_limit", {
    p_bucket: bucket,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    // A refused bucket name is a bug worth seeing in the logs.
    console.warn(`rateLimit(${bucket.split(":")[0]}) refused: ${error.message}`);
    throw fail("Something went wrong on our side. Please try again in a moment.");
  }
  if (data === false) {
    throw fail(
      "You're doing that a bit too fast, please wait a moment and try again."
    );
  }
}
