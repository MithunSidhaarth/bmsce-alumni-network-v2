import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

type Row = { id: string; title: string; event_date: string; location: string | null };

/**
 * A strip of other events under an event page: what's coming up next, or,
 * when nothing is scheduled, the most recent ones.
 */
export default async function MoreEvents({ currentId }: { currentId: string }) {
  const supabase = await createClient();
  const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
  const [{ data: next }, { data: past }] = await Promise.all([
    supabase
      .from("events")
      .select("id, title, event_date, location")
      .neq("id", currentId)
      .gte("event_date", since)
      .order("event_date", { ascending: true })
      .limit(3)
      .returns<Row[]>(),
    supabase
      .from("events")
      .select("id, title, event_date, location")
      .neq("id", currentId)
      .lt("event_date", since)
      .order("event_date", { ascending: false })
      .limit(3)
      .returns<Row[]>(),
  ]);
  const upcoming = next ?? [];
  const list = upcoming.length ? upcoming : past ?? [];
  if (list.length === 0) return null;

  return (
    <section className="border-t border-ink/10">
      <div className="mx-auto max-w-6xl px-5 py-14 md:px-10 md:py-16">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-3xl leading-none text-ink md:text-4xl">
            {upcoming.length ? (
              <>
                Coming <span className="serif-accent">up next</span>
              </>
            ) : (
              <>
                Recent <span className="serif-accent">events</span>
              </>
            )}
          </h2>
          <Link href="/events" className="inline-flex min-h-11 items-center text-sm font-semibold text-blue underline underline-offset-4 hover:no-underline">
            All events
          </Link>
        </div>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((e) => {
            const d = new Date(e.event_date);
            const ok = !isNaN(d.getTime());
            return (
              <li key={e.id}>
                <Link
                  href={`/events/${e.id}`}
                  className="sheet group flex h-full items-start gap-4 p-4 text-ink transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                >
                  {ok && (
                    <span className="shrink-0 rounded-md bg-brand-ink px-3 py-2 text-center text-white">
                      <span className="block font-display text-2xl font-extrabold leading-none">
                        {d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric" })}
                      </span>
                      <span className="mt-1 block text-xs font-semibold">
                        {d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", month: "short", year: "2-digit" })}
                      </span>
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-bold leading-snug group-hover:underline [overflow-wrap:anywhere]">{e.title}</span>
                    {e.location && (
                      <span className="mt-1 block text-sm text-ink/80 [overflow-wrap:anywhere]">{e.location}</span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
