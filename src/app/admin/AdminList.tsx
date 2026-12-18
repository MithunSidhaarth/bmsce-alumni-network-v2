"use client";

import { useState, useTransition } from "react";
import type { Profile } from "@/lib/types";
import MemberPhoto from "@/components/MemberPhoto";
import { safeUrl } from "@/lib/url";
import {
  approveMember,
  rejectMember,
  resetMemberToPending,
  promoteToAdmin,
} from "./actions";
import { said } from "@/lib/fail";
import Icon from "@/components/v2/Icon";
import { PROOF_KIND_LABEL, type ProofKind } from "@/components/v2/ProofUploader";

type Tab = "pending" | "rejected" | "verified";

type Contact = { personal_email: string | null; college_email: string | null };
type Method = { provider: string; email: string | null; confirmed: boolean };

export type ProofDoc = {
  id: string;
  kind: ProofKind;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  /** Signed link, valid for 10 minutes from page load. */
  url: string | null;
};

const IMAGE_INLINE = new Set(["image/jpeg", "image/png", "image/webp"]);

// The documents a member sent to prove they studied at BMSCE. Links are signed
// and short-lived, so a stale page asks for a reload instead of failing oddly.
function ProofStrip({ docs, collegeEmail }: { docs: ProofDoc[]; collegeEmail: boolean }) {
  if (!docs.length) {
    if (collegeEmail) return null;
    return (
      <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-cloud px-3 py-1.5 font-sans text-xs text-ink/70">
        <Icon name="clock" className="h-3.5 w-3.5" /> No proof uploaded yet
      </p>
    );
  }
  return (
    <div className="mt-4">
      <p className="label-mono text-ink/70">Proof · {docs.length} file{docs.length === 1 ? "" : "s"}</p>
      <ul className="mt-2 flex flex-wrap gap-2.5">
        {docs.map((d) => (
          <li key={d.id}>
            <a
              href={d.url ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-disabled={!d.url}
              title={d.url ? `Open ${d.file_name}` : "Link expired: reload the page"}
              className="group flex w-44 items-center gap-2.5 rounded-xl border border-gold/30 bg-ivory/70 p-2 transition-all duration-200 hover:-translate-y-0.5 hover:border-oxblood/40 hover:shadow-[var(--shadow-sheet)] aria-disabled:pointer-events-none aria-disabled:opacity-50"
            >
              <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-ivory-dim">
                {d.url && IMAGE_INLINE.has(d.mime_type) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={d.url} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110" />
                ) : (
                  <span className="font-sans text-[0.625rem] font-bold uppercase tracking-wider text-oxblood">
                    {d.mime_type === "application/pdf" ? "PDF" : "HEIC"}
                  </span>
                )}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-sans text-xs font-semibold text-ink">{PROOF_KIND_LABEL[d.kind] ?? "Proof"}</span>
                <span className="block truncate font-sans text-[0.6875rem] text-ink/70">{d.file_name}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** From admin_verification_methods (0053). */
export type VerifyMethod = {
  method: "linkedin" | "document" | null;
  submitted_at: string | null;
  linkedin_linked: boolean;
  linkedin_name: string | null;
  linkedin_email: string | null;
  linkedin_picture: string | null;
};

// The verification step: LinkedIn linked (with what LinkedIn shared, to
// compare against the profile) or a document (shown in the proof strip).
// LinkedIn's sign-in has no profile URL, so the link to check is the one the
// member typed, plus a LinkedIn search for the name LinkedIn gave us.
function VerifyMethodBlock({ v, profileName, linkedinUrl }: { v?: VerifyMethod; profileName: string | null; linkedinUrl: string | null }) {
  if (!v || (!v.linkedin_linked && v.method !== "document")) {
    return (
      <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-cloud px-2.5 py-1 font-sans text-xs font-semibold text-ink">
        Verification step not done yet
      </p>
    );
  }
  const search = v.linkedin_name
    ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${v.linkedin_name} BMS College of Engineering`)}`
    : null;
  const nameDiffers =
    v.linkedin_name && profileName && v.linkedin_name.trim().toLowerCase() !== profileName.trim().toLowerCase();
  return (
    <div className="mt-3 flex flex-col gap-2">
      {v.linkedin_linked && (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-sans text-xs font-semibold text-white"
            style={{ background: "#0A66C2" }}
          >
            <span aria-hidden="true" className="font-bold">in</span> LinkedIn linked
          </span>
          {v.linkedin_name && (
            <span className="font-sans text-xs text-ink/80">
              as <span className="font-semibold text-ink">{v.linkedin_name}</span>
              {v.linkedin_email ? ` · ${v.linkedin_email}` : ""}
            </span>
          )}
          {nameDiffers && (
            <span className="rounded-full bg-pin px-2 py-0.5 font-sans text-xs font-semibold text-white">Name differs from profile</span>
          )}
          {linkedinUrl ? (
            <a
              href={linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="font-sans text-xs font-semibold text-ink underline underline-offset-2"
            >
              Open their LinkedIn
            </a>
          ) : search ? (
            <a
              href={search}
              target="_blank"
              rel="noopener noreferrer"
              className="font-sans text-xs font-semibold text-ink underline underline-offset-2"
            >
              Find them on LinkedIn
            </a>
          ) : null}
        </div>
      )}
      {v.method === "document" && !v.linkedin_linked && (
        <span
          className="inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 font-sans text-xs font-semibold text-white"
          style={{ background: "#212529" }}
        >
          Document sent{v.submitted_at ? ` ${new Date(v.submitted_at).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}` : ""}
        </span>
      )}
    </div>
  );
}

const METHOD_LABEL: Record<string, string> = { google: "Google", linkedin_oidc: "LinkedIn", email: "Email sign-up" };

// How the member signed up. Email sign-ups have no provider vouching for the
// name, so they are marked for a closer look; an unconfirmed address cannot
// sign in yet.
function MethodBadge({ method }: { method?: Method }) {
  if (!method) return null;
  const isEmail = method.provider === "email";
  return (
    <span className="mt-2 inline-flex flex-wrap items-center gap-1.5">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-sans text-[0.6875rem] font-semibold uppercase tracking-[0.1em] ${
          isEmail ? "bg-pin/10 text-pin" : "bg-blue/5 text-blue"
        }`}
      >
        {METHOD_LABEL[method.provider] ?? method.provider}
      </span>
      {method.email && <span className="font-sans text-xs text-ink/70">{method.email}</span>}
      {!method.confirmed && (
        <span className="rounded-full bg-cloud px-2 py-0.5 font-sans text-[0.6875rem] font-semibold text-ink/70">Email not confirmed</span>
      )}
      {isEmail && method.confirmed && (
        <span className="font-sans text-xs text-ink/70">Check the name, year and branch against college records.</span>
      )}
    </span>
  );
}

export default function AdminList({
  members,
  contacts,
  methods = {},
  proofs = {},
  verifyMethods,
  tab,
}: {
  members: Profile[];
  contacts: Record<string, Contact>;
  methods?: Record<string, Method>;
  proofs?: Record<string, ProofDoc[]>;
  /** Undefined before migration 0053, so nothing is shown. */
  verifyMethods?: Record<string, VerifyMethod>;
  tab: Tab;
}) {
  if (members.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-gold/40 bg-ivory-dim/40 px-6 py-16 text-center">
        <p className="font-display text-xl italic text-ink">
          {tab === "pending"
            ? "No one's waiting for review."
            : tab === "rejected"
            ? "No rejected members."
            : "No verified members yet."}
        </p>
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-4">
      {members.map((m) => (
        <MemberCard
          key={m.id}
          member={m}
          contact={contacts[m.id]}
          method={methods[m.id]}
          proofs={proofs[m.id] ?? []}
          verify={verifyMethods ? verifyMethods[m.id] ?? null : undefined}
          tab={tab}
        />
      ))}
    </ul>
  );
}

function MemberCard({
  member,
  contact,
  method,
  proofs,
  verify,
  tab,
}: {
  member: Profile;
  contact?: Contact;
  method?: Method;
  proofs: ProofDoc[];
  /** null: no row; undefined: not loaded (before 0053). */
  verify?: VerifyMethod | null;
  tab: Tab;
}) {
  const [pending, startTransition] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [confirmingAdmin, setConfirmingAdmin] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<void>) => {
    setError(null);
    startTransition(async () => {
      try {
        await fn();
      } catch (e) {
        setError(said(e) ?? "Something went wrong.");
      }
    });
  };

  const detail = [
    member.job_title,
    member.company,
  ]
    .filter(Boolean)
    .join(", ");
  const meta = [
    member.graduation_year ? `Class of ${member.graduation_year}` : null,
    member.branch,
    member.current_city,
  ]
    .filter(Boolean)
    .join(" · ");
  const linkedinHref = safeUrl(member.linkedin_url);

  return (
    <li className="rounded-2xl border border-gold/25 bg-ivory-dim/50 p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gold/40 font-display text-base italic text-oxblood">
            {member.photo_url ? (
              <MemberPhoto src={member.photo_url} />
            ) : (
              (member.full_name || "?").charAt(0).toUpperCase()
            )}
          </div>
          <div>
            <h3 className="font-display text-xl text-ink">
              {member.full_name || "Unnamed member"}
              {member.user_type === "student" && (
                <span className="ml-2 align-middle font-sans text-xs font-medium uppercase tracking-[0.12em] text-accent">
                  Student
                </span>
              )}
              {member.role === "admin" && (
                <span className="ml-2 align-middle font-sans text-xs font-medium uppercase tracking-[0.12em] text-brass-safe">
                  Admin
                </span>
              )}
            </h3>
            <MethodBadge method={method} />
            {detail && (
              <p className="mt-1 font-sans text-sm text-ink/70">{detail}</p>
            )}
            {meta && (
              <p className="mt-1 font-sans text-sm text-ink/70">{meta}</p>
            )}
            {member.bio && (
              <p className="mt-3 max-w-xl font-sans text-sm leading-relaxed text-ink/70">
                {member.bio}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-sans text-xs text-ink/70">
              {contact?.personal_email && (
                <span>{contact.personal_email}</span>
              )}
              {contact?.college_email && <span>{contact.college_email}</span>}
            </div>
            {linkedinHref && (
              <a
                href={linkedinHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-blue/30 bg-blue/5 px-3 py-1.5 font-sans text-xs font-semibold text-blue transition-colors hover:bg-blue/10"
              >
                <Icon name="link" className="h-3.5 w-3.5" /> Check LinkedIn for BMSCE
              </a>
            )}
            {tab !== "verified" && verify !== undefined && (
              <VerifyMethodBlock
                v={verify ?? undefined}
                profileName={member.full_name}
                linkedinUrl={linkedinHref}
              />
            )}
            {tab !== "verified" && (
              <ProofStrip
                docs={proofs}
                collegeEmail={Boolean(method?.email?.toLowerCase().endsWith("@bmsce.ac.in") || contact?.college_email)}
              />
            )}
            {member.rejection_reason && (
              <p className="mt-3 font-sans text-xs italic text-oxblood">
                Rejection note: {member.rejection_reason}
              </p>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex shrink-0 flex-col items-stretch gap-2">
          {tab !== "verified" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => approveMember(member.id))}
              className="rounded-sm bg-oxblood px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ivory transition-colors hover:bg-maroon disabled:opacity-60"
            >
              {tab === "rejected" ? "Approve anyway" : "Approve"}
            </button>
          )}
          {tab === "pending" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setRejecting((v) => !v)}
              className="rounded-sm border border-gold/50 px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ink/75 transition-colors hover:border-oxblood hover:text-oxblood disabled:opacity-60"
            >
              Reject
            </button>
          )}
          {tab === "verified" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => run(() => resetMemberToPending(member.id))}
              className="rounded-sm border border-gold/50 px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ink/75 transition-colors hover:border-oxblood hover:text-oxblood disabled:opacity-60"
            >
              Move to pending
            </button>
          )}
          {tab === "verified" && member.role !== "admin" && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setConfirmingAdmin((v) => !v)}
              className="rounded-sm border border-brass/50 px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-brass-safe transition-colors hover:border-brass hover:bg-brass/10 disabled:opacity-60"
            >
              Make admin
            </button>
          )}
        </div>
      </div>

      {rejecting && tab === "pending" && (
        <div className="mt-4 flex flex-col gap-3 border-t border-gold/20 pt-4 sm:flex-row">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason, shown to the member: e.g. the ID card photo is unreadable, please upload a clearer one"
            className="flex-1 rounded-xl border border-gold/40 bg-ivory/60 px-4 py-2.5 font-sans text-sm text-ink placeholder:text-ink/70 focus:border-gold focus:outline-none"
          />
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(async () => {
                await rejectMember(member.id, reason);
                setRejecting(false);
                setReason("");
              })
            }
            className="rounded-sm bg-oxblood px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ivory transition-colors hover:bg-maroon disabled:opacity-60"
          >
            Confirm reject
          </button>
        </div>
      )}

      {confirmingAdmin && tab === "verified" && member.role !== "admin" && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-gold/20 pt-4">
          <p className="font-sans text-sm text-ink/70">
            Give {member.full_name || "this member"} full admin access to this
            dashboard?
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(async () => {
                await promoteToAdmin(member.id);
                setConfirmingAdmin(false);
              })
            }
            className="rounded-sm bg-brass px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-brand-ink transition-colors hover:bg-brass-light disabled:opacity-60"
          >
            Confirm make admin
          </button>
          <button
            type="button"
            onClick={() => setConfirmingAdmin(false)}
            className="font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ink/70 hover:text-ink/75"
          >
            Cancel
          </button>
        </div>
      )}

      {tab !== "verified" && proofs.length > 0 && (
        <p className="mt-4 font-sans text-[0.6875rem] text-ink/70">
          Approving deletes their proof files. Rejecting keeps them so they can add a better one.
        </p>
      )}
      {error && (
        <p className="mt-3 font-sans text-sm text-oxblood">{error}</p>
      )}
    </li>
  );
}
