import { longDate } from "@/lib/format";
import type { Metadata } from "next";
import Link from "next/link";
import ReportActions from "./ReportActions";
import { requireAdminPage } from "@/lib/staff";

export const metadata: Metadata = {
  title: "Reports · Admin",
};

export const dynamic = "force-dynamic";

type TargetType = "posting" | "profile" | "mentor" | "post" | "comment" | "message";

type ContextMessage = { id: number; sender_id: string; sender: string | null; body: string; created_at: string; reported: boolean };

type ReportRow = {
  id: string;
  reporter_id: string | null;
  target_type: TargetType;
  target_id: string;
  subject_id: string | null;
  reason: string | null;
  context: ContextMessage[] | null;
  created_at: string;
};

const TYPE_LABEL: Record<TargetType, string> = {
  posting: "Job posting",
  profile: "Member",
  mentor: "Mentor",
  post: "Post",
  comment: "Comment",
  message: "Direct message",
};

const snippet = (s: string | null | undefined, n = 90) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

export default async function AdminReportsPage() {
  const { supabase } = await requireAdminPage("/admin/reports");

  const { data: reports } = await supabase
    .from("reports")
    .select("id, reporter_id, target_type, target_id, subject_id, reason, context, created_at")
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .returns<ReportRow[]>();

  const list = reports ?? [];
  const ids = (t: TargetType) => [...new Set(list.filter((r) => r.target_type === t).map((r) => r.target_id))];

  const profileIds = new Set<string>();
  for (const r of list) {
    if (r.reporter_id) profileIds.add(r.reporter_id);
    if (r.subject_id) profileIds.add(r.subject_id);
    if (r.target_type === "profile" || r.target_type === "mentor") profileIds.add(r.target_id);
  }

  const nameById = new Map<string, string>();
  const postingById = new Map<string, string>();
  const postById = new Map<string, string>();
  const commentById = new Map<string, { postId: string; text: string }>();
  const [postingIds, postIds, commentIds] = [ids("posting"), ids("post"), ids("comment")];
  await Promise.all([
    postIds.length
      ? supabase
          .from("posts")
          .select("id, title, body")
          .in("id", postIds)
          .then(({ data }) => {
            for (const p of data ?? []) postById.set(p.id as string, snippet((p.title as string) || (p.body as string)));
          })
      : Promise.resolve(),
    commentIds.length
      ? supabase
          .from("post_comments")
          .select("id, post_id, body")
          .in("id", commentIds)
          .then(({ data }) => {
            for (const c of data ?? []) commentById.set(c.id as string, { postId: c.post_id as string, text: snippet(c.body as string) });
          })
      : Promise.resolve(),
    postingIds.length
      ? supabase
          .from("job_postings")
          .select("id, title, company")
          .in("id", postingIds)
          .then(({ data }) => {
            for (const p of data ?? []) postingById.set(p.id as string, `${p.title as string} · ${p.company as string}`);
          })
      : Promise.resolve(),
  ]);
  if (profileIds.size) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", [...profileIds]);
    for (const p of data ?? []) nameById.set(p.id as string, (p.full_name as string) ?? "");
  }

  const targetHref = (r: ReportRow): string | null => {
    if (r.target_type === "posting") return `/careers/openings/${r.target_id}`;
    if (r.target_type === "post") return `/community/${r.target_id}`;
    if (r.target_type === "comment") return `/community/${commentById.get(r.target_id)?.postId ?? ""}`;
    if (r.target_type === "message") return r.subject_id ? `/directory/${r.subject_id}` : null;
    return `/directory/${r.target_id}`;
  };
  const targetLabel = (r: ReportRow) => {
    if (r.target_type === "posting") return postingById.get(r.target_id) ?? "Job posting";
    if (r.target_type === "post") return postById.get(r.target_id) ? `“${postById.get(r.target_id)}”` : "Post";
    if (r.target_type === "comment") {
      const c = commentById.get(r.target_id);
      return c ? `“${c.text}”` : "Comment";
    }
    if (r.target_type === "message") {
      const m = r.context?.find((x) => x.reported);
      return m ? `“${snippet(m.body)}” from ${nameById.get(r.subject_id ?? "") || m.sender || "a member"}` : "Direct message";
    }
    return nameById.get(r.target_id) || "Member profile";
  };

  return (
    <>
      <h1 className="slash font-display text-[clamp(2rem,5vw,3rem)] leading-[1.02] tracking-tight text-ink">
        Flagged content.
      </h1>
      <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/70">
        Open reports from members. Check the item, then choose one outcome: dismiss it, note that you reviewed it, hide the
        post or reply, warn the member, suspend them or ban them. Every outcome is saved with your note and shows in the audit log.
      </p>

      {list.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-gold/40 bg-ivory-dim/40 px-6 py-16 text-center">
          <p className="font-display text-xl italic text-ink">Nothing flagged. All clear.</p>
        </div>
      ) : (
        <ul className="mt-10 flex flex-col gap-4">
          {list.map((r) => {
            const href = targetHref(r);
            const canActOnMember = r.target_type !== "message" || Boolean(r.subject_id);
            return (
              <li
                key={r.id}
                className="flex flex-col gap-4 rounded-2xl border border-gold/25 bg-ivory-dim/50 p-6 lg:flex-row lg:items-start lg:justify-between"
              >
                <div className="min-w-0">
                  <span className="rounded-full border border-oxblood/40 px-3 py-1 font-sans text-xs font-medium uppercase tracking-[0.12em] text-oxblood">
                    {TYPE_LABEL[r.target_type] ?? r.target_type}
                  </span>
                  {href ? (
                    <Link href={href} className="mt-3 block font-display text-xl text-ink underline underline-offset-4 hover:decoration-accent">
                      {r.target_type === "message" ? "Open the sender’s profile" : targetLabel(r)}
                    </Link>
                  ) : (
                    <p className="mt-3 font-display text-xl text-ink">{targetLabel(r)}</p>
                  )}
                  {r.target_type === "message" && <p className="mt-1 text-sm text-ink/75">{targetLabel(r)}</p>}
                  {r.reason && (
                    <p className="mt-2 max-w-xl font-sans text-sm leading-relaxed text-ink/75">&ldquo;{r.reason}&rdquo;</p>
                  )}
                  {r.target_type === "message" && r.context && r.context.length > 0 && (
                    <div className="mt-3 max-w-xl rounded-xl border border-ink/10 bg-paper p-3">
                      <p className="label-mono mb-2 text-ink/70">Conversation as it was when reported</p>
                      <ol className="flex flex-col gap-1.5 text-sm">
                        {r.context.map((m) => (
                          <li
                            key={m.id}
                            className={`whitespace-pre-wrap break-words rounded-md px-2.5 py-1.5 ${
                              m.reported ? "border border-oxblood/50 bg-oxblood/5" : "bg-ink/[0.04]"
                            }`}
                          >
                            <span className="font-semibold">{m.sender ?? "Member"}</span>
                            <span className="text-xs text-ink/70"> · {longDate(m.created_at)}</span>
                            {m.reported && <span className="ml-2 text-xs font-semibold text-oxblood">Reported</span>}
                            <span className="mt-0.5 block">{m.body}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                  <p className="mt-2 font-sans text-xs text-ink/70">
                    Reported by {r.reporter_id ? nameById.get(r.reporter_id) || "a member" : "a former member"} · {longDate(r.created_at)}
                  </p>
                </div>
                <ReportActions id={r.id} canActOnMember={canActOnMember} canHide={r.target_type === "post" || r.target_type === "comment"} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
