import DeviceSetup from "@/components/v2/DeviceSetup";
import type { Metadata } from "next";
import Link from "next/link";
import Footer from "@/components/Footer";
import Avatar from "@/components/v2/Avatar";
import EmptyState from "@/components/v2/EmptyState";
import { markAllRead } from "./actions";
import { requireMember } from "@/lib/me";
import { timeAgo } from "@/lib/format";

export const metadata: Metadata = {
  title: "Notifications: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const { supabase, me, isAdmin } = await requireMember("/notifications");
  const select = "id, type, title, body, link, read_at, created_at, actor:profiles!notifications_actor_id_fkey(full_name, photo_url)";
  const [{ data }, adminRes] = await Promise.all([
    supabase
      .from("notifications")
      .select(select)
      .eq("user_id", me.id)
      .not("type", "like", "admin_%")
      .order("created_at", { ascending: false })
      .limit(60),
    // Admin alerts (migration 0054) are listed on their own, above the rest.
    isAdmin
      ? supabase
          .from("notifications")
          .select(select)
          .eq("user_id", me.id)
          .like("type", "admin_%")
          .order("created_at", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: null }),
  ]);
  const rows = data ?? [];
  const adminRows = adminRes.data ?? [];
  const unread = rows.filter((n) => !n.read_at).length + adminRows.filter((n) => !n.read_at).length;
  // Opening the page counts as seeing them. This render still highlights
  // what was new; the bell is clear from the next navigation on.
  if (unread > 0) {
    await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", me.id)
      .is("read_at", null);
  }

  return (
    <>
      <main className="mx-auto max-w-[720px] px-4 pb-16 pt-6 md:px-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="font-display text-[clamp(2rem,6vw,3rem)] leading-none">Notifications</h1>
          {unread > 0 && (
            <form action={markAllRead}>
              <button className="chip">Mark all as read</button>
            </form>
          )}
        </header>
        <div className="mt-6">
          <DeviceSetup />
        </div>
        {adminRows.length > 0 && (
          <section aria-labelledby="admin-alerts-heading" className="mt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="admin-alerts-heading" className="font-display text-xl font-bold">
                Admin alerts
              </h2>
              <Link href="/admin#admin-alerts" className="text-sm font-semibold underline">
                Choose what reaches you
              </Link>
            </div>
            <ul className="sheet mt-3 divide-y divide-ink/10 border-l-4 border-l-brand-ink">
              {adminRows.map((n) => (
                <li key={n.id}>
                  <Link
                    href={n.link ?? "/admin"}
                    className={`flex gap-3 px-4 py-3.5 transition-colors hover:bg-lime/25 sm:px-5 ${n.read_at ? "" : "bg-lime/20"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-bold text-white ${
                            n.type === "admin_security" ? "bg-red" : "bg-brand-ink"
                          }`}
                        >
                          {n.type === "admin_security" ? "Admin · Security" : "Admin"}
                        </span>
                        <span className={`text-[0.9375rem] leading-snug ${n.read_at ? "" : "font-semibold"}`}>{n.title}</span>
                      </span>
                      {n.body && <span className="mt-0.5 line-clamp-2 block text-sm text-ink/75">{n.body}</span>}
                      <time dateTime={n.created_at} className="mt-1 block text-xs text-ink/75">
                        {timeAgo(n.created_at)}
                      </time>
                    </span>
                    {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-tangerine" aria-label="Unread" />}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {adminRows.length > 0 && rows.length > 0 && (
          <h2 className="mt-8 font-display text-xl font-bold">Your notifications</h2>
        )}
        {rows.length === 0 ? (
          adminRows.length > 0 ? null : <EmptyState
            title="All quiet"
            body="Replies to conversations you follow, reactions to your posts, chapter approvals and membership updates show up here."
          />
        ) : (
          <ul className="sheet mt-6 divide-y divide-ink/10">
            {rows.map((n) => {
              const actor = Array.isArray(n.actor) ? n.actor[0] : n.actor;
              return (
                <li key={n.id}>
                  <Link
                    href={n.link ?? "/"}
                    className={`flex gap-3 px-4 py-3.5 transition-colors hover:bg-lime/25 sm:px-5 ${n.read_at ? "" : "bg-lime/20"}`}
                  >
                    <Avatar name={actor?.full_name ?? "BMSCE"} src={actor?.photo_url} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[0.9375rem] leading-snug ${n.read_at ? "" : "font-semibold"}`}>{n.title}</span>
                      {n.body && <span className="mt-0.5 line-clamp-2 text-sm text-ink/70">{n.body}</span>}
                      <time dateTime={n.created_at} className="mt-1 block text-xs text-ink/70">
                        {timeAgo(n.created_at)}
                      </time>
                    </span>
                    {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-tangerine" aria-label="Unread" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </main>
      <Footer />
    </>
  );
}
