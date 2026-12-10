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

type Tab = "pending" | "rejected" | "verified";

type Contact = { personal_email: string | null; college_email: string | null };
type Method = { provider: string; email: string | null; confirmed: boolean };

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
          isEmail ? "bg-pin/10 text-pin" : "bg-blue/10 text-blue"
        }`}
      >
        {METHOD_LABEL[method.provider] ?? method.provider}
      </span>
      {method.email && <span className="font-sans text-xs text-ink/70">{method.email}</span>}
      {!method.confirmed && (
        <span className="rounded-full bg-cloud px-2 py-0.5 font-sans text-[0.6875rem] font-semibold text-ink/70">Email not confirmed</span>
      )}
      {isEmail && method.confirmed && (
        <span className="font-sans text-xs text-ink/60">Check the name, year and branch against college records.</span>
      )}
    </span>
  );
}

export default function AdminList({
  members,
  contacts,
  methods = {},
  tab,
}: {
  members: Profile[];
  contacts: Record<string, Contact>;
  methods?: Record<string, Method>;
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
  tab,
}: {
  member: Profile;
  contact?: Contact;
  method?: Method;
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
                <span className="ml-2 align-middle font-sans text-xs font-medium uppercase tracking-[0.12em] text-brass">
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
              {linkedinHref && (
                <a
                  href={linkedinHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-oxblood underline decoration-accent underline-offset-2"
                >
                  LinkedIn
                </a>
              )}
            </div>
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
              className="rounded-sm border border-brass/50 px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-brass transition-colors hover:border-brass hover:bg-brass/10 disabled:opacity-60"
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
            placeholder="Optional reason (shown to the member)…"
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
            className="rounded-sm bg-brass px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ink transition-colors hover:bg-brass-light disabled:opacity-60"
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

      {error && (
        <p className="mt-3 font-sans text-sm text-oxblood">{error}</p>
      )}
    </li>
  );
}
