"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { verifyPath, type VerificationState } from "@/lib/verification";
import Icon from "@/components/v2/Icon";
import { useBackForwardReset } from "@/lib/useBackForwardReset";
import ProofUploader from "@/components/v2/ProofUploader";

// ---------------------------------------------------------------------------
// Two equal ways to show you're from BMSCE. Either one completes the step:
//   LinkedIn  - link the account (Supabase linkIdentity, linkedin_oidc);
//   Document  - a photo or PDF of a college ID, alumni card, degree
//               certificate or marks card, to the private bucket.
// An admin still approves the member afterwards.
//
// Contrast: every panel is a .sheet, which keeps daytime colours (dark ink
// on paper) in the night theme too, so nothing turns white on white. Muted
// text is ink/70 or stronger. Nothing waits for JS or an animation to show.
// ---------------------------------------------------------------------------

const LINKEDIN_BLUE = "#0A66C2"; // 5.4:1 on white

function friendlyLinkError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("manual linking")) {
    return "Linking LinkedIn is switched off on the site right now. Upload a document instead, it works just as well.";
  }
  if (m.includes("already") && (m.includes("linked") || m.includes("exists") || m.includes("registered"))) {
    return "That LinkedIn account is already used by another member of the Network. Upload a document instead, or sign in with that account.";
  }
  if (m.includes("cancel") || m.includes("access_denied") || m.includes("denied")) {
    return "LinkedIn was not linked: the request was cancelled. Try again, or upload a document instead.";
  }
  return `LinkedIn could not be linked (${raw}). Try again, or upload a document instead.`;
}

export default function VerifyChoice({
  userId,
  firstName,
  next,
  initial,
  signedInWithLinkedIn,
  linkedinError,
  rejectionReason = null,
}: {
  userId: string;
  firstName: string | null;
  next: string;
  initial: VerificationState;
  signedInWithLinkedIn: boolean;
  linkedinError: string | null;
  /** Why an admin did not approve the last attempt, if they said. */
  rejectionReason?: string | null;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const linked = initial.linkedin_linked || signedInWithLinkedIn;
  const [docOpen, setDocOpen] = useState(initial.document_status !== "none" || initial.verification_status === "rejected");
  // Null until the uploader has loaded the member's files.
  const [docCount, setDocCount] = useState<number | null>(null);
  const [linking, setLinking] = useState(false);
  // Back from LinkedIn (cancel) restores the page from bfcache mid-"Opening
  // LinkedIn…"; let them try again.
  useBackForwardReset(() => setLinking(false));
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(linkedinError ? friendlyLinkError(linkedinError) : null);

  // After a rejection only a new upload counts: the old documents and an
  // already linked LinkedIn were what the admin turned down.
  const rejected = initial.verification_status === "rejected";
  const [baseline, setBaseline] = useState<number | null>(null);
  const newUpload = docCount !== null && baseline !== null && docCount > baseline;
  const docsSent = rejected ? newUpload : docCount === null ? initial.document_status !== "none" : docCount > 0;
  const done = rejected ? newUpload : linked || docsSent || initial.verification_status === "verified";
  const goingSomewhere = next !== "/";
  const onCount = useCallback((n: number) => {
    setDocCount(n);
    setBaseline((b) => (b === null ? n : b));
  }, []);
  const reason = rejectionReason?.trim().replace(/[.!\s]+$/, "") || null;

  // Busy buttons use aria-disabled, not disabled: .btn:disabled fades to 50%
  // and the "Opening…" text would drop under 4.5:1.
  const linkLinkedIn = async () => {
    if (linking) return;
    setLinking(true);
    setError(null);
    try {
      const { error: err } = await supabase.auth.linkIdentity({
        provider: "linkedin_oidc",
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(verifyPath(next))}`,
        },
      });
      if (err) throw err;
      // On success the browser is already on its way to LinkedIn.
    } catch (e) {
      setError(friendlyLinkError(e instanceof Error ? e.message : String(e)));
      setLinking(false);
    }
  };

  const go = () => {
    if (leaving) return;
    setLeaving(true);
    router.push(next);
    router.refresh();
  };

  const continueLabel = goingSomewhere ? "Continue where I was going" : "Go to my feed";

  return (
    <div className="mx-auto max-w-[920px]">
      <p className="label-mono text-accent">{done ? (rejected ? "Sent again" : "Step complete") : rejected ? "Not approved yet" : "Last step"}</p>
      <h1 className="mt-3 font-display text-[clamp(2.1rem,6.5vw,3.5rem)] leading-[0.98] tracking-tight text-ink">
        {done ? (
          rejected ? (
            <>Thanks{firstName ? `, ${firstName}` : ""}. We&rsquo;ll look again.</>
          ) : (
            <>You&rsquo;re all set{firstName ? `, ${firstName}` : ""}.</>
          )
        ) : rejected ? (
          <>Your document wasn&rsquo;t accepted{firstName ? `, ${firstName}` : ""}.</>
        ) : (
          <>Show us you&rsquo;re from BMSCE{firstName ? `, ${firstName}` : ""}.</>
        )}
      </h1>
      <p className="mt-4 max-w-2xl text-[1.0625rem] leading-relaxed text-ink/80">
        {done
          ? "An admin will check it and approve you, usually within a day. You can use the Network in the meantime."
          : rejected
            ? "Please upload a different document below: a clearer photo, or another of the documents listed. An admin will review it again."
            : "Pick one. Either is enough, and an admin then approves you. It keeps the Network to real BMSCE people."}
      </p>
      {rejected && reason && !done && (
        <p className="sheet mt-5 max-w-2xl px-4 py-3 text-[0.9375rem]">
          <strong>The admin&rsquo;s note:</strong> {reason}.
        </p>
      )}

      {error && (
        <p role="alert" className="sheet mt-6 border-pin/40 px-4 py-3 text-sm font-medium text-pin">
          {error}
        </p>
      )}

      {/* The two options, side by side from tablet width up. */}
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {/* LinkedIn */}
        <section aria-labelledby="opt-linkedin" className="sheet flex flex-col p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <span
              aria-hidden="true"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-lg text-xl font-bold text-white"
              style={{ background: LINKEDIN_BLUE }}
            >
              in
            </span>
            {linked ? <DoneChip>Linked</DoneChip> : <span className="label-mono text-ink/70">About 10 seconds</span>}
          </div>
          <h2 id="opt-linkedin" className="mt-4 font-display text-2xl leading-tight text-ink">
            Verify with LinkedIn
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/80">
            {linked
              ? signedInWithLinkedIn && !initial.linkedin_linked
                ? "You signed in with LinkedIn, so this is done. An admin checks your LinkedIn for BMSCE."
                : "Your LinkedIn account is linked. An admin checks it for BMSCE and approves you."
              : "Link your LinkedIn account in one tap. We receive your name, photo and email from LinkedIn, nothing else, and never post anything."}
          </p>
          {!linked && (
            <button
              type="button"
              onClick={linkLinkedIn}
              aria-disabled={linking}
              aria-busy={linking}
              className="btn mt-5 w-full justify-center"
            >
              {linking ? (
                <>
                  <span className="ob-spinner" aria-hidden="true" /> Opening LinkedIn…
                </>
              ) : (
                <>
                  Continue with LinkedIn <Icon name="arrow" className="h-4 w-4" />
                </>
              )}
            </button>
          )}
        </section>

        {/* Document */}
        <section aria-labelledby="opt-doc" className="sheet flex flex-col p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-ink text-paper">
              <Icon name="book" className="h-6 w-6" />
            </span>
            {docsSent ? <DoneChip>Sent for review</DoneChip> : <span className="label-mono text-ink/75">{rejected ? "Upload another" : "About a minute"}</span>}
          </div>
          <h2 id="opt-doc" className="mt-4 font-display text-2xl leading-tight text-ink">
            Upload a supporting document
          </h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/80">
            A college ID or alumni card, a degree certificate or a marks card. A phone photo is fine. Only admins can open it,
            and it is deleted once you are approved.
          </p>
          {!docOpen && (
            <button
              type="button"
              onClick={() => setDocOpen(true)}
              aria-expanded={docOpen}
              aria-controls="doc-upload"
              className="btn mt-5 w-full justify-center"
            >
              Upload a document <Icon name="plus" className="h-4 w-4" />
            </button>
          )}
        </section>
      </div>

      {docOpen && (
        <section id="doc-upload" aria-label="Upload a supporting document" className="sheet mt-4 p-5 sm:p-6">
          <ProofUploader userId={userId} onCountChange={onCount} />
        </section>
      )}

      {/* Moving on */}
      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
        {done ? (
          <button type="button" className="btn justify-center" onClick={go} aria-busy={leaving}>
            {leaving ? "Opening…" : continueLabel} <Icon name="arrow" className="h-4 w-4" />
          </button>
        ) : (
          <p className="text-sm font-medium text-ink/80" role="status">
            Link LinkedIn or upload a document to continue.
          </p>
        )}
        {!done && !initial.required && (
          <button type="button" className="btn btn-ghost justify-center border-ink/70 sm:ml-auto" onClick={go}>
            Do this later
          </button>
        )}
      </div>
      {!done && !initial.required && (
        <p className="mt-3 text-xs text-ink/80">
          You can use the Network now. We&rsquo;ll remind you on your home page, and an admin approves you once one of these is done.
        </p>
      )}
      {goingSomewhere && !done && initial.required && (
        <p className="mt-3 text-sm text-ink/80">Once it&rsquo;s done, we&rsquo;ll take you straight to where you were going.</p>
      )}
    </div>
  );
}

function DoneChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-forest px-2.5 py-1 text-xs font-semibold text-white">
      <Icon name="check" className="h-3.5 w-3.5" /> {children}
    </span>
  );
}
