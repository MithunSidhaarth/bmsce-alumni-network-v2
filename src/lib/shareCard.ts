import { classOf } from "@/lib/dept";
import { serverClient } from "@/lib/server/cron";

export type ProfileShare = { name: string; headline: string | null; klass: string | null };

/**
 * The little a shared profile link may show to anyone holding it. Read through
 * a database function that returns only a name, a headline and a class, and
 * only for verified, active members who have not hidden their work.
 * Null when the profile is not shareable, or the function is not there yet.
 */
export async function getProfileShare(id: string): Promise<ProfileShare | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const { data, error } = await serverClient().rpc("profile_share_card", { p_id: id });
    const row = Array.isArray(data) ? data[0] : null;
    if (error || !row?.full_name) return null;
    return { name: row.full_name, headline: row.headline ?? null, klass: classOf(row) };
  } catch {
    return null;
  }
}
