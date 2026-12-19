import type { SupabaseClient } from "@supabase/supabase-js";
import DismissibleBanner from "./DismissibleBanner";

/**
 * "Alumni Day is today: check in". Shown on the home feed and the public home
 * page only when a featured event falls today or tomorrow (IST). Renders
 * nothing on a database without migration 0052.
 */
export default async function AlumniDayBanner({ supabase }: { supabase: SupabaseClient }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const start = new Date(`${today}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 2 * 24 * 3600 * 1000);
  const { data, error } = await supabase
    .from("events")
    .select("id, title, event_date, slug, checkin_enabled")
    .eq("featured", true)
    .gte("event_date", start.toISOString())
    .lt("event_date", end.toISOString())
    .order("event_date", { ascending: true })
    .limit(1)
    .maybeSingle<{ id: string; title: string; event_date: string; slug: string | null; checkin_enabled: boolean | null }>();
  if (error || !data) return null;

  const day = new Date(data.event_date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const isToday = day === today;
  const checkin = Boolean(data.checkin_enabled && data.slug);
  const href = checkin ? `/e/${data.slug}?src=banner` : `/events/${data.id}`;
  return (
    <DismissibleBanner
      storageKey={`banner:${data.id}:${today}`}
      href={href}
      stamp={isToday ? "Today" : "Tomorrow"}
      title={`${data.title} is ${isToday ? "today" : "tomorrow"}`}
      action={isToday && checkin ? "Mark attendance" : "See the details"}
      note={
        checkin
          ? isToday
            ? "There? Tap to mark your attendance."
            : "Scan the QR at the venue, or mark your attendance here on the day."
          : "Everything you need to know, in one place."
      }
    />
  );
}
