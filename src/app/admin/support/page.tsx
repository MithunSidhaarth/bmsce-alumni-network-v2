import type { Metadata } from "next";
import Link from "next/link";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { AdminHeader, Empty, Pill, table } from "@/components/v2/admin/ui";
import { requireAdmin } from "@/lib/me";
import { shortDate } from "@/lib/format";
import { SUPPORT_STATUSES, isSupportStatus, supportKindLabel } from "@/lib/support";
import { updateSupportOffer } from "./actions";

export const metadata: Metadata = { title: "Support offers · Admin" };
export const dynamic = "force-dynamic";

type Row = {
  id: string;
  profile_id: string;
  kind: string;
  organisation: string | null;
  details: string;
  contact_note: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
};

const TONE: Record<string, "neutral" | "good" | "warn" | "bad"> = {
  new: "warn",
  in_progress: "neutral",
  done: "good",
  declined: "neutral",
};

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: raw } = await searchParams;
  const filter = raw && isSupportStatus(raw) ? raw : raw === "all" ? "all" : "open";
  const { supabase } = await requireAdmin();

  let query = supabase
    .from("support_offers")
    .select("id, profile_id, kind, organisation, details, contact_note, status, admin_note, created_at, updated_at");
  if (filter === "open") query = query.in("status", ["new", "in_progress"]);
  else if (filter !== "all") query = query.eq("status", filter);
  const { data, error } = await query.order("created_at", { ascending: false }).limit(200);
  const rows = (data ?? []) as Row[];

  // Names from profiles, emails from member_contacts (admins may read both).
  const ids = [...new Set(rows.map((r) => r.profile_id))];
  const names: Record<string, string | null> = {};
  const emails: Record<string, string | null> = {};
  if (ids.length) {
    const [{ data: people }, { data: contacts }] = await Promise.all([
      supabase.from("profiles").select("id, full_name").in("id", ids),
      supabase.from("member_contacts").select("member_id, personal_email, college_email").in("member_id", ids),
    ]);
    for (const p of people ?? []) names[p.id as string] = (p.full_name as string | null) ?? null;
    for (const c of contacts ?? [])
      emails[c.member_id as string] = ((c.personal_email as string | null) || (c.college_email as string | null)) ?? null;
  }

  const tabs: { key: string; label: string }[] = [
    { key: "open", label: "Open" },
    ...SUPPORT_STATUSES.map((s) => ({ key: s.value as string, label: s.label })),
    { key: "all", label: "All" },
  ];

  return (
    <>
      <AdminHeader
        title="Support offers"
        lead="Offers sent from the public Give Back page: event sponsorship, internships, guest lectures, scholarship pledges and mentoring. Reply to the member by email, then record what happened here."
      />

      <nav aria-label="Filter offers" className="mb-5 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.key === "open" ? "/admin/support" : `/admin/support?status=${t.key}`}
            aria-current={filter === t.key ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${
              filter === t.key ? "border-ink bg-ink/[0.08] text-ink" : "border-ink/20 text-ink/75 hover:border-ink"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {error && <Empty>Could not load offers. If migration 0061 has not been applied yet, apply it first.</Empty>}
      {!error && !rows.length && <Empty>No offers here yet.</Empty>}

      {rows.length > 0 && (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>Received</th>
                <th className={table.th}>Member</th>
                <th className={table.th}>Offer</th>
                <th className={table.th}>Follow-up</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const email = emails[r.profile_id];
                return (
                  <tr key={r.id}>
                    <td className={`${table.td} whitespace-nowrap`}>{shortDate(r.created_at)}</td>
                    <td className={table.td}>
                      <Link href={`/directory/${r.profile_id}`} className="font-semibold text-ink underline underline-offset-4">
                        {names[r.profile_id] ?? "Member"}
                      </Link>
                      {email && (
                        <a href={`mailto:${email}?subject=${encodeURIComponent("Your offer to the BMSCE Alumni Network")}`} className="mt-1 block break-all text-ink/75 underline">
                          {email}
                        </a>
                      )}
                      {r.contact_note && <p className="mt-1 text-ink/75">{r.contact_note}</p>}
                    </td>
                    <td className={`${table.td} max-w-md`}>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{supportKindLabel(r.kind)}</span>
                        <Pill tone={TONE[r.status] ?? "neutral"}>{SUPPORT_STATUSES.find((s) => s.value === r.status)?.label ?? r.status}</Pill>
                      </p>
                      {r.organisation && <p className="mt-1 text-ink/75">{r.organisation}</p>}
                      <p className="mt-2 whitespace-pre-line text-ink/85">{r.details}</p>
                    </td>
                    <td className={`${table.td} min-w-[15rem]`}>
                      <AdminForm action={updateSupportOffer} hidden={{ id: r.id }} className="flex flex-col gap-2">
                        <label>
                          <span className="field-label">Status</span>
                          <select name="status" defaultValue={r.status} className="field">
                            {SUPPORT_STATUSES.map((s) => (
                              <option key={s.value} value={s.value}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          <span className="field-label">Note (admins only)</span>
                          <textarea name="admin_note" defaultValue={r.admin_note ?? ""} rows={2} maxLength={1000} className="field" />
                        </label>
                        <Submit>Save</Submit>
                      </AdminForm>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
