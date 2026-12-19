import type { Metadata } from "next";
import Link from "next/link";
import { AdminHeader, Empty, Pill, table } from "@/components/v2/admin/ui";
import { requireAdminPage } from "@/lib/staff";
import { clockTime, shortDate } from "@/lib/format";

export const metadata: Metadata = { title: "Activity · Admin" };
export const dynamic = "force-dynamic";

const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The first part of each action name ("member.ban" -> "member").
const TYPES: { key: string; label: string }[] = [
  { key: "verification", label: "Verification decisions" },
  { key: "member", label: "Members: roles, bans, edits" },
  { key: "report", label: "Reports" },
  { key: "post", label: "Posts" },
  { key: "comment", label: "Replies" },
  { key: "event", label: "Events" },
  { key: "event_photo", label: "Event photos" },
  { key: "gallery", label: "Gallery" },
  { key: "notice", label: "The Wall" },
  { key: "instagram", label: "Instagram" },
  { key: "social", label: "Instagram posts by hand" },
  { key: "article", label: "Blog articles" },
  { key: "digest", label: "Email digests" },
  { key: "subscriber", label: "Subscribers" },
  { key: "newsletter", label: "PDF archive" },
  { key: "happening", label: "Campus updates" },
  { key: "chapter", label: "Chapters" },
  { key: "membership", label: "Student to alumni" },
  { key: "lifecycle", label: "Lifecycle job" },
  { key: "settings", label: "Settings" },
];

type Entry = {
  id: number;
  admin_id: string | null;
  action: string;
  target: string | null;
  details?: Record<string, unknown> | null;
  created_at: string;
  admin: { full_name: string | null } | { full_name: string | null }[] | null;
};

const nameOf = (v: Entry["admin"]) => (Array.isArray(v) ? v[0]?.full_name : v?.full_name) ?? null;

function describeDetails(d: Record<string, unknown> | null | undefined): string {
  if (!d) return "";
  return Object.entries(d)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ")
    .slice(0, 240);
}

export default async function ActivityAdmin({
  searchParams,
}: {
  searchParams: Promise<{ admin?: string; type?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const { supabase } = await requireAdminPage("/admin/activity");
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));
  const adminFilter = sp.admin && UUID.test(sp.admin) ? sp.admin : null;
  const typeFilter = TYPES.some((t) => t.key === sp.type) ? sp.type! : null;

  // Everyone who can act in the console: admins and verifiers.
  const [{ data: admins }, { data: verifiers }] = await Promise.all([
    supabase.from("profiles").select("id, full_name").eq("role", "admin").order("full_name"),
    supabase.from("admin_roles").select("profile_id, profile:profiles!admin_roles_profile_id_fkey(id, full_name)"),
  ]);
  const people = new Map<string, string>();
  for (const a of admins ?? []) people.set(a.id as string, (a.full_name as string) || "Unnamed admin");
  for (const v of (verifiers ?? []) as { profile_id: string; profile: { full_name: string | null } | { full_name: string | null }[] | null }[]) {
    const n = Array.isArray(v.profile) ? v.profile[0]?.full_name : v.profile?.full_name;
    if (!people.has(v.profile_id)) people.set(v.profile_id, `${n || "Unnamed"} (verifier)`);
  }

  let query = supabase
    .from("admin_audit_log")
    .select("*, admin:profiles!admin_audit_log_admin_id_fkey(full_name)", { count: "exact" })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (adminFilter) query = query.eq("admin_id", adminFilter);
  if (typeFilter) query = query.like("action", `${typeFilter}.%`);
  const { data, count, error } = await query;
  const rows = (data ?? []) as Entry[];
  const total = count ?? 0;

  // Most targets are member ids: show their names.
  const targetIds = Array.from(new Set(rows.map((r) => r.target).filter((t): t is string => Boolean(t && UUID.test(t)))));
  const targetNames = new Map<string, string>();
  if (targetIds.length) {
    const { data: found } = await supabase.from("profiles").select("id, full_name").in("id", targetIds);
    for (const p of found ?? []) targetNames.set(p.id as string, (p.full_name as string) || "Unnamed member");
  }

  const qs = (patch: Record<string, string | undefined>) => {
    const next: Record<string, string | undefined> = { admin: adminFilter ?? undefined, type: typeFilter ?? undefined, ...patch };
    const s = Object.entries(next)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
      .join("&");
    return s ? `/admin/activity?${s}` : "/admin/activity";
  };
  const typeLabel = (action: string) => TYPES.find((t) => t.key === action.split(".")[0])?.label ?? action.split(".")[0];

  return (
    <>
      <AdminHeader
        title="Activity"
        lead="Every recorded admin and verifier action, newest first: who did what, to what, and when. Entries cannot be edited or deleted from here."
      />

      <form className="mb-5 flex flex-wrap items-end gap-3" action="/admin/activity">
        <label>
          <span className="field-label">Who</span>
          <select name="admin" defaultValue={adminFilter ?? ""} className="field">
            <option value="">Everyone</option>
            {Array.from(people.entries()).map(([id, n]) => (
              <option key={id} value={id}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="field-label">Type</span>
          <select name="type" defaultValue={typeFilter ?? ""} className="field">
            <option value="">Any</option>
            {TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-sm h-11">Filter</button>
        <Link href="/admin/activity" className="btn btn-ghost btn-sm h-11">
          Reset
        </Link>
      </form>

      <p className="mb-3 text-sm text-ink/75" role="status">
        {error ? `Could not load the activity: ${error.message}` : `${total} entr${total === 1 ? "y" : "ies"}`}
      </p>

      {rows.length === 0 ? (
        <Empty>Nothing recorded for these filters.</Empty>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>When</th>
                <th className={table.th}>Who</th>
                <th className={table.th}>What</th>
                <th className={table.th}>Target</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const who = nameOf(r.admin) ?? (r.admin_id ? "Former admin" : "System");
                const target = r.target ? targetNames.get(r.target) ?? r.target : "";
                const extra = describeDetails(r.details);
                return (
                  <tr key={r.id}>
                    <td className={`${table.td} whitespace-nowrap`}>{shortDate(r.created_at)}, {clockTime(r.created_at)}</td>
                    <td className={table.td}>
                      {r.admin_id ? (
                        <Link href={qs({ admin: r.admin_id, page: undefined })} className="font-semibold underline">
                          {who}
                        </Link>
                      ) : (
                        who
                      )}
                    </td>
                    <td className={table.td}>
                      <span className="font-mono text-xs">{r.action}</span>
                      <span className="mt-1 block">
                        <Pill>{typeLabel(r.action)}</Pill>
                      </span>
                      {extra && <p className="mt-1 max-w-md break-words text-xs text-ink/75">{extra}</p>}
                    </td>
                    <td className={`${table.td} max-w-[16rem] break-words`}>{target}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {total > PAGE && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link href={qs({ page: String(page - 1) })} className="btn btn-ghost btn-sm">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink/75">
            Page {page} of {Math.ceil(total / PAGE)}
          </span>
          {page * PAGE < total ? (
            <Link href={qs({ page: String(page + 1) })} className="btn btn-ghost btn-sm">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
