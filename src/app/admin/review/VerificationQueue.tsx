"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import MemberPhoto from "@/components/MemberPhoto";
import { safeUrl } from "@/lib/url";
import { said } from "@/lib/fail";
import { shortDate } from "@/lib/format";
import { PROOF_KIND_LABEL, type ProofKind } from "@/components/v2/ProofUploader";
import { useConfirm } from "@/components/admin/ConfirmDialog";
import { decideVerification, promoteToAdmin } from "../actions";

export type QueueView = "ready" | "not_done" | "rejected" | "verified";

/** One row of admin_verification_queue (0062). */
export type QueueRow = {
  id: string;
  full_name: string | null;
  photo_url: string | null;
  user_type: string;
  role: string;
  verification_status: string;
  graduation_year: number | null;
  branch: string | null;
  current_city: string | null;
  company: string | null;
  job_title: string | null;
  bio: string | null;
  linkedin_url: string | null;
  usn: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  personal_email: string | null;
  college_email: string | null;
  provider: string;
  signin_email: string | null;
  email_confirmed: boolean;
  method: "linkedin" | "document" | null;
  submitted_at: string | null;
  linkedin_linked: boolean;
  linkedin_name: string | null;
  linkedin_email: string | null;
  doc_count: number;
  ready: boolean;
  total: number;
};

export type QueueDoc = {
  id: string;
  kind: ProofKind;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

const METHOD_LABEL: Record<string, string> = { google: "Google", linkedin_oidc: "LinkedIn", email: "Email sign-up" };
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function VerificationQueue({
  rows,
  docs,
  view,
  isAdmin,
  meId,
}: {
  rows: QueueRow[];
  docs: Record<string, QueueDoc[]>;
  view: QueueView;
  isAdmin: boolean;
  meId: string;
}) {
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const [busy, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Reject flow: which members, and the shared reason.
  const [rejecting, setRejecting] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ ok?: string; error?: string } | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (rejecting) reasonRef.current?.focus();
  }, [rejecting]);

  // Who can be decided on from here: never your own account; verifiers never
  // touch admins (the database refuses both anyway).
  const actionable = rows.filter((r) => r.id !== meId && (isAdmin || r.role !== "admin"));
  const canDecide = view !== "verified";
  const allOnPage = actionable.length > 0 && actionable.every((r) => selected.has(r.id));

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = (ids: string[], status: "verified" | "rejected" | "unverified", note: string, after?: () => void) => {
    setMessage(null);
    startTransition(async () => {
      try {
        const r = await decideVerification(ids, status, note);
        const verb = status === "verified" ? "Approved" : status === "rejected" ? "Rejected" : "Moved to pending";
        const parts = [`${verb} ${plural(r.done, "member")}.`];
        if (r.skipped) parts.push(`${plural(r.skipped, "member")} skipped (already decided, your own account, or not yours to decide).`);
        if (r.proofsKept) parts.push("Some proof files could not be deleted yet; they will be removed on the next approval.");
        if (status !== "unverified" && r.done) parts.push("They have been notified.");
        setMessage({ ok: parts.join(" ") });
        setSelected(new Set());
        after?.();
        router.refresh();
      } catch (e) {
        setMessage({ error: said(e) ?? "Could not save that decision." });
      }
    });
  };

  const approve = async (ids: string[]) => {
    const files = ids.reduce((n, id) => n + (docs[id]?.length ?? 0), 0);
    const who = ids.length === 1 ? rows.find((r) => r.id === ids[0])?.full_name || "this member" : plural(ids.length, "member");
    const ok = await confirm({
      title: `Approve ${who}?`,
      body: (
        <>
          <p>They join the directory straight away and are told by notification and email.</p>
          <p className="mt-2 font-semibold">
            {files > 0
              ? `Their ${plural(files, "proof file")} will be permanently deleted. This cannot be undone.`
              : "Any proof files they sent will be permanently deleted. This cannot be undone."}
          </p>
        </>
      ),
      confirmLabel: ids.length === 1 ? "Approve" : `Approve ${ids.length}`,
      tone: "danger",
    });
    if (ok) run(ids, "verified", "");
  };

  const startReject = (ids: string[]) => {
    setMessage(null);
    setRejecting(ids);
  };

  const submitReject = () => {
    if (!rejecting) return;
    if (reason.trim().length < 5) {
      setMessage({ error: "Give a reason for the rejection (at least a few words). The member sees it." });
      return;
    }
    run(rejecting, "rejected", reason, () => {
      setRejecting(null);
      setReason("");
    });
  };

  const moveToPending = async (r: QueueRow) => {
    const ok = await confirm({
      title: `Move ${r.full_name || "this member"} back to pending?`,
      body: "They disappear from the directory at once and go back to the queue.",
      confirmLabel: "Move to pending",
      tone: "danger",
    });
    if (ok) run([r.id], "unverified", "");
  };

  const makeAdmin = async (r: QueueRow) => {
    const ok = await confirm({
      title: `Make ${r.full_name || "this member"} an admin?`,
      body: "They get full access to this console, including members' contact details. Every admin is told.",
      confirmLabel: "Make admin",
      tone: "danger",
    });
    if (!ok) return;
    setMessage(null);
    startTransition(async () => {
      try {
        await promoteToAdmin(r.id);
        setMessage({ ok: `${r.full_name || "The member"} is now an admin.` });
        router.refresh();
      } catch (e) {
        setMessage({ error: said(e) ?? "Could not make them an admin." });
      }
    });
  };

  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-ink/25 px-5 py-10 text-center text-sm text-ink/75">
        {view === "ready"
          ? "Nobody is waiting for review."
          : view === "not_done"
          ? "Everyone pending has done the verification step."
          : view === "rejected"
          ? "No rejected members."
          : "No verified members match."}
      </p>
    );
  }

  const chosen: string[] = Array.from(selected);

  return (
    <div>
      {canDecide && (
        <div className="keep-day sticky top-[calc(var(--topbar)+0.5rem)] z-10 mb-4 flex flex-wrap items-center gap-3 rounded-md border border-ink/15 bg-paper px-4 py-3 text-ink shadow-sm">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={allOnPage}
              disabled={busy || actionable.length === 0}
              onChange={() => setSelected(allOnPage ? new Set() : new Set(actionable.map((r) => r.id)))}
            />
            Select all on this page
          </label>
          <span className="text-sm text-ink/75" aria-live="polite">
            {chosen.length ? `${chosen.length} selected` : "None selected"}
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" disabled={busy || !chosen.length} onClick={() => approve(chosen)}>
              Approve selected
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !chosen.length} onClick={() => startReject(chosen)}>
              Reject selected
            </button>
          </span>
        </div>
      )}

      {rejecting && (
        <div className="keep-day mb-4 rounded-md border border-ink/15 bg-paper p-4 text-ink">
          <label className="block">
            <span className="field-label">
              Reason for rejecting {rejecting.length === 1 ? rows.find((r) => r.id === rejecting[0])?.full_name || "this member" : plural(rejecting.length, "member")} (required, shown to {rejecting.length === 1 ? "them" : "each of them"})
            </span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              ref={reasonRef}
              className="field"
              placeholder="e.g. The ID card photo is unreadable. Please upload a clearer one."
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={submitReject}>
              {busy ? "Working" : rejecting.length === 1 ? "Reject" : `Reject ${rejecting.length}`}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                setRejecting(null);
                setReason("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {message && (
        <p
          role={message.error ? "alert" : "status"}
          className={`mb-4 rounded-md border px-4 py-3 text-sm font-semibold ${
            message.error ? "border-pin/40 text-pin" : "border-ink/15 text-ink"
          }`}
        >
          {message.error ?? message.ok}
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <MemberCard
            key={r.id}
            r={r}
            docs={docs[r.id] ?? []}
            view={view}
            isAdmin={isAdmin}
            self={r.id === meId}
            selectable={canDecide && actionable.some((a) => a.id === r.id)}
            selected={selected.has(r.id)}
            busy={busy}
            onToggle={() => toggle(r.id)}
            onApprove={() => approve([r.id])}
            onReject={() => startReject([r.id])}
            onPending={() => moveToPending(r)}
            onMakeAdmin={() => makeAdmin(r)}
          />
        ))}
      </ul>
      {dialog}
    </div>
  );
}

function MemberCard({
  r,
  docs,
  view,
  isAdmin,
  self,
  selectable,
  selected,
  busy,
  onToggle,
  onApprove,
  onReject,
  onPending,
  onMakeAdmin,
}: {
  r: QueueRow;
  docs: QueueDoc[];
  view: QueueView;
  isAdmin: boolean;
  self: boolean;
  selectable: boolean;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onApprove: () => void;
  onReject: () => void;
  onPending: () => void;
  onMakeAdmin: () => void;
}) {
  const name = r.full_name || "Unnamed member";
  const detail = [r.job_title, r.company].filter(Boolean).join(", ");
  const meta = [r.graduation_year ? `Class of ${r.graduation_year}` : null, r.branch, r.current_city, r.usn ? `USN ${r.usn}` : null]
    .filter(Boolean)
    .join(" · ");
  const linkedinHref = safeUrl(r.linkedin_url);
  const emails = Array.from(new Set([r.signin_email, r.personal_email, r.college_email].filter((e): e is string => Boolean(e))));
  const nameDiffers =
    r.linkedin_name && r.full_name && r.linkedin_name.trim().toLowerCase() !== r.full_name.trim().toLowerCase();
  const search = r.linkedin_name
    ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${r.linkedin_name} BMS College of Engineering`)}`
    : null;
  const checkboxId = `pick-${r.id}`;

  return (
    <li className={`keep-day rounded-md border bg-paper p-4 text-ink sm:p-5 ${selected ? "border-blue" : "border-ink/15"}`}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          {selectable && (
            <input
              id={checkboxId}
              type="checkbox"
              className="mt-1.5 h-4 w-4 shrink-0"
              checked={selected}
              disabled={busy}
              onChange={onToggle}
              aria-label={`Select ${name}`}
            />
          )}
          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-ink/15 font-display text-base font-bold text-ink">
            {r.photo_url ? <MemberPhoto src={r.photo_url} /> : name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold">
              {name}
              {r.user_type === "student" && <span className="ml-2 align-middle text-xs font-semibold uppercase tracking-[0.1em] text-ink/75">Student</span>}
              {r.role === "admin" && <span className="ml-2 align-middle text-xs font-semibold uppercase tracking-[0.1em] text-ink/75">Admin</span>}
              {self && <span className="ml-2 align-middle text-xs font-semibold text-ink/75">(you)</span>}
            </h3>
            {detail && <p className="mt-0.5 text-sm text-ink/75">{detail}</p>}
            {meta && <p className="mt-0.5 text-sm text-ink/75">{meta}</p>}

            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <span className={`rounded-full px-2.5 py-1 font-semibold ${r.provider === "email" ? "bg-red text-white" : "bg-ink/[0.07] text-ink"}`}>
                {METHOD_LABEL[r.provider] ?? r.provider}
              </span>
              {!r.email_confirmed && <span className="rounded-full bg-ink/[0.07] px-2.5 py-1 font-semibold text-ink">Email not confirmed</span>}
              {emails.map((e) => (
                <span key={e} className="text-ink/75">{e}</span>
              ))}
            </div>
            {r.provider === "email" && r.email_confirmed && (
              <p className="mt-1 text-xs text-ink/75">Email sign-up: check the name, year and branch against college records.</p>
            )}

            {r.bio && <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink/75">{r.bio}</p>}

            {view !== "verified" && (
              <div className="mt-3 flex flex-col gap-2">
                {r.linkedin_linked ? (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0A66C2] px-2.5 py-1 font-semibold text-white">
                      <span aria-hidden="true" className="font-bold">in</span> LinkedIn linked
                    </span>
                    {r.linkedin_name && (
                      <span className="text-ink/80">
                        as <span className="font-semibold text-ink">{r.linkedin_name}</span>
                        {r.linkedin_email ? ` · ${r.linkedin_email}` : ""}
                      </span>
                    )}
                    {nameDiffers && <span className="rounded-full bg-red px-2 py-0.5 font-semibold text-white">Name differs from profile</span>}
                    {linkedinHref ? (
                      <a href={linkedinHref} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-2">
                        Open their LinkedIn
                      </a>
                    ) : search ? (
                      <a href={search} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-2">
                        Find them on LinkedIn
                      </a>
                    ) : null}
                  </div>
                ) : linkedinHref ? (
                  <a href={linkedinHref} target="_blank" rel="noopener noreferrer" className="w-fit text-xs font-semibold text-ink underline underline-offset-2">
                    LinkedIn they typed (not linked)
                  </a>
                ) : null}
                {!r.ready && <span className="w-fit rounded-full bg-ink/[0.07] px-2.5 py-1 text-xs font-semibold text-ink">Verification step not done yet</span>}
                {r.submitted_at && <span className="text-xs text-ink/75">Step done {shortDate(r.submitted_at)} · signed up {shortDate(r.created_at)}</span>}
                {!r.submitted_at && <span className="text-xs text-ink/75">Signed up {shortDate(r.created_at)}</span>}
              </div>
            )}

            {docs.length > 0 && (
              <div className="mt-3">
                <p className="label-mono text-ink/75">Proof · {plural(docs.length, "file")}</p>
                <ul className="mt-1.5 flex flex-wrap gap-2">
                  {docs.map((d) => (
                    <li key={d.id}>
                      <a
                        href={`/admin/review/proof/${d.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-52 items-center gap-2.5 rounded-md border border-ink/15 px-2.5 py-2 hover:border-ink"
                      >
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded bg-ink/[0.07] text-[0.625rem] font-bold uppercase text-ink">
                          {d.mime_type === "application/pdf" ? "PDF" : d.mime_type.startsWith("image/heic") || d.mime_type.startsWith("image/heif") ? "HEIC" : "IMG"}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-semibold">{PROOF_KIND_LABEL[d.kind] ?? "Proof"}</span>
                          <span className="block truncate text-xs text-ink/75">
                            {d.file_name} · {kb(d.size_bytes)}
                          </span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-ink/75">Opening a file is recorded in Activity.</p>
              </div>
            )}

            {r.rejection_reason && (
              <p className="mt-2 text-sm text-ink/80">
                <span className="font-semibold">{view === "rejected" ? "Rejected:" : "Earlier rejection:"}</span> {r.rejection_reason}
              </p>
            )}
          </div>
        </div>

        {!self && (
          <div className="flex shrink-0 flex-row flex-wrap gap-2 sm:flex-col sm:items-stretch">
            {view !== "verified" && selectable && (
              <>
                <button type="button" className="btn btn-sm" disabled={busy} onClick={onApprove}>
                  {view === "rejected" ? "Approve anyway" : "Approve"}
                </button>
                {view !== "rejected" && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onReject}>
                    Reject
                  </button>
                )}
              </>
            )}
            {view === "verified" && isAdmin && (
              <>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onPending}>
                  Move to pending
                </button>
                {r.role !== "admin" && (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onMakeAdmin}>
                    Make admin
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
