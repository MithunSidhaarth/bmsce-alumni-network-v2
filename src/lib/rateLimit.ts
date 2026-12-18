import type { SupabaseClient } from "@supabase/supabase-js";
import { fail } from "@/lib/fail";

/**
 * Postgres-backed fixed-window rate limit (check_rate_limit, last defined in
 * supabase/migrations/*_0048_v2_security_hardening.sql). The bucket must be
 * "<action>:<caller uid>" with <action> on the database's allowlist; anything
 * else is refused there. Throws a user-facing error when the bucket is over
 * its limit for the current window. Direct REST writes are capped separately
 * by the zz_rate_limit triggers.
 *
 * Fails OPEN if the limiter itself errors, so a limiter outage never locks
 * legitimate users out — brute-forceable auth is covered separately by
 * Supabase Auth's built-in rate limits.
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
    // Fail open, but say so: a refused bucket name is a bug worth seeing.
    console.warn(`rateLimit(${bucket.split(":")[0]}) failed open: ${error.message}`);
    return;
  }
  if (data === false) {
    throw fail(
      "You're doing that a bit too fast, please wait a moment and try again."
    );
  }
}
