import type { Metadata } from "next";
import Link from "next/link";
import { AdminHeader } from "@/components/v2/admin/ui";
import { requireStaff } from "@/lib/staff";
import VerificationQueue, { type QueueDoc, type QueueRow, type QueueView } from "./VerificationQueue";

export const metadata: Metadata = { title: "Verification queue · Admin" };
export const dynamic = "force-dynamic";

const PAGE = 50;

const VIEWS: { key: QueueView; label: string; hint: string }[] = [
  { key: "ready", label: "Ready to review", hint: "LinkedIn linked or a document sent. Oldest first." },
  { key: "not_done", label: "Step not done", hint: "Signed up but has not linked LinkedIn or sent a document yet. Oldest first." },
  { key: "rejected", label: "Rejected", hint: "Most recent first. A rejected member who uploads again moves back to Ready." },
  { key: "verified", label: "Verified", hint: "Verified alumni, most recent first." },
];

export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, me, isAdmin } = await requireStaff("/admin/review");
  // Old links used ?tab=pending: that is "Ready to review" now.
  const view = (VIEWS.find((v) => v.key === sp.tab)?.key ?? "ready") as QueueView;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number(sp.page) || 1));

  const [countsRes, queueRes] = await Promise.all([
    supabase.rpc("admin_verification_counts"),
    supabase.rpc("admin_verification_queue", { p_view: view, p_q: q || null, p_offset: (page - 1) * PAGE, p_limit: PAGE }),
  ]);
  const counts = (countsRes.data ?? {}) as Partial<Record<QueueView, number>>;
  const rows = (queueRes.data ?? []) as QueueRow[];
  const total = rows[0]?.total ?? 0;

  // Proof files: listed here; each opens through /admin/review/proof/<id>,
  // which logs the view and hands out a link valid for one minute.
  const docs: Record<string, QueueDoc[]> = {};
  if (rows.length && view !== "verified") {
    const { data } = await supabase
      .from("verification_documents")
      .select("id, member_id, kind, file_name, mime_type, size_bytes, created_at")
      .in("member_id", rows.map((r) => r.id))
      .order("created_at", { ascending: true });
    for (const d of (data ?? []) as (QueueDoc & { member_id: string })[]) (docs[d.member_id] ??= []).push(d);
  }

  const qs = (patch: Record<string, string | undefined>) => {
    const next: Record<string, string | undefined> = { tab: view, q: q || undefined, ...patch };
    const s = Object.entries(next)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
      .join("&");
    return `/admin/review${s ? `?${s}` : ""}`;
  };
  const active = VIEWS.find((v) => v.key === view)!;

  return (
    <>
      <AdminHeader
        title="Verification queue"
        lead="Members who did not sign up with a college address. Check what they sent, then approve or reject. Approving adds them to the directory and deletes their proof files; rejecting needs a reason, which the member sees. Every member is told by notification and email."
      />

      <nav aria-label="Queue" className="mb-4 flex flex-wrap gap-1.5">
        {VIEWS.map((v) => (
          <Link key={v.key} href={qs({ tab: v.key, page: undefined })} data-active={view === v.key} aria-current={view === v.key ? "page" : undefined} className="chip">
            {v.label}
            <span className="ml-1.5 font-mono text-xs">{counts[v.key] ?? 0}</span>
          </Link>
        ))}
      </nav>
      <p className="mb-4 text-sm text-ink/75">{active.hint}</p>

      <form action="/admin/review" className="mb-5 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value={view} />
        <label className="min-w-[14rem] flex-1">
          <span className="field-label">Search by name, email or USN</span>
          <input name="q" defaultValue={q} className="field" maxLength={80} />
        </label>
        <button className="btn btn-sm h-11">Search</button>
        {q && (
          <Link href={qs({ q: undefined, page: undefined })} className="btn btn-ghost btn-sm h-11">
            Clear
          </Link>
        )}
      </form>

      {queueRes.error ? (
        <p role="alert" className="rounded-md border border-ink/15 bg-paper px-5 py-4 text-sm text-pin">
          The queue could not be loaded: {queueRes.error.message}
        </p>
      ) : (
        <VerificationQueue key={`${view}:${q}:${page}`} rows={rows} docs={docs} view={view} isAdmin={isAdmin} meId={me.id} />
      )}

      {total > PAGE && (
        <nav aria-label="Pages" className="mt-6 flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link href={qs({ page: String(page - 1) })} className="btn btn-ghost btn-sm">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-ink/75">
            Page {page} of {Math.ceil(total / PAGE)} · {total} member{total === 1 ? "" : "s"}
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
