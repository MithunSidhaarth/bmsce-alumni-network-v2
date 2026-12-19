"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { said } from "@/lib/fail";
import { PROFILE_COLUMNS } from "@/lib/types";
import { profileRows } from "@/lib/profileRows";

export default function AccountManagement({ userId }: { userId: string }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [confirmText, setConfirmText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Pull together everything this member owns and download it as JSON.
  const exportData = async () => {
    setExporting(true);
    setError(null);
    try {
      const supabase = createClient();
      // Everything this member owns. Row-level security already limits each
      // of these reads to the member's own rows, so a plain select is enough.
      // The profile itself goes through profile_rows(), since migration 0056
      // hides several columns from a direct `profiles` select.
      // If any one query fails we stop and say so, rather than quietly writing
      // an empty section and calling it a complete copy.
      const run = async <T,>(label: string, q: PromiseLike<{ data: T; error: { message: string } | null }>) => {
        const { data, error } = await q;
        if (error) throw new Error(`${label}: ${error.message}`);
        return data;
      };
      const [
        profile,
        contact,
        mentorship,
        postings,
        applications,
        posts,
        replies,
        postReactions,
        commentReactions,
        pollVotes,
        threads,
        messages,
        notifications,
        chapters,
        education,
        rsvps,
        blocks,
      ] = await Promise.all([
        run("profile", profileRows(supabase).eq("id", userId).select(PROFILE_COLUMNS).maybeSingle()),
        run("contact", supabase.from("member_contacts").select("*").eq("member_id", userId).maybeSingle()),
        run("mentorship", supabase.from("mentorship_requests").select("*").or(`mentee_id.eq.${userId},mentor_id.eq.${userId}`)),
        run("postings", supabase.from("job_postings").select("*").eq("posted_by", userId)),
        run("applications", supabase.from("job_applications").select("*").eq("applicant_id", userId)),
        run("posts", supabase.from("posts").select("*").eq("author_id", userId)),
        run("replies", supabase.from("post_comments").select("*").eq("author_id", userId)),
        run("post_reactions", supabase.from("post_reactions").select("*").eq("user_id", userId)),
        run("comment_reactions", supabase.from("comment_reactions").select("*").eq("user_id", userId)),
        run("poll_votes", supabase.from("poll_votes").select("*").eq("user_id", userId)),
        run("threads", supabase.from("dm_threads").select("*").or(`user_a.eq.${userId},user_b.eq.${userId}`)),
        run("messages", supabase.from("dm_messages").select("*").eq("sender_id", userId)),
        run("notifications", supabase.from("notifications").select("*").eq("user_id", userId)),
        run("chapters", supabase.from("chapter_members").select("*").eq("profile_id", userId)),
        run("education", supabase.from("education_entries").select("*").eq("profile_id", userId)),
        run("rsvps", supabase.from("event_rsvps").select("*").eq("profile_id", userId)),
        run("blocks", supabase.from("user_blocks").select("*").eq("blocker_id", userId)),
      ]);

      const payload = {
        exported_at: new Date().toISOString(),
        profile: profile ?? null,
        contact: contact ?? null,
        mentorship_requests: mentorship ?? [],
        job_postings: postings ?? [],
        job_applications: applications ?? [],
        posts: posts ?? [],
        replies: replies ?? [],
        post_reactions: postReactions ?? [],
        comment_reactions: commentReactions ?? [],
        poll_votes: pollVotes ?? [],
        message_threads: threads ?? [],
        messages_sent: messages ?? [],
        notifications: notifications ?? [],
        chapter_memberships: chapters ?? [],
        education: education ?? [],
        event_rsvps: rsvps ?? [],
        blocked_members: blocks ?? [],
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `bms-alumni-data-${userId.slice(0, 8)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Some browsers cancel the download if the URL is revoked immediately.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(said(e) ?? "Could not export.");
    } finally {
      setExporting(false);
    }
  };

  const deleteAccount = () => {
    setError(null);
    startTransition(async () => {
      try {
        const supabase = createClient();
        // Remove the member's own ID documents while they still have a session
        // (the database can't delete storage objects itself). Anything left is
        // queued by delete_my_account and swept by the daily job.
        const { data: proofs } = await supabase.storage.from("verification-proofs").list(userId, { limit: 100 });
        if (proofs?.length) {
          await supabase.storage.from("verification-proofs").remove(proofs.map((f) => `${userId}/${f.name}`));
        }
        const { error } = await supabase.rpc("delete_my_account");
        if (error) throw new Error(error.message);
        await supabase.auth.signOut();
        router.push("/");
        router.refresh();
      } catch (e) {
        setError(said(e) ?? "Could not delete account.");
      }
    });
  };

  return (
    <div className="mt-16 border-t border-gold/25 pt-10">
      <h2 className="font-display text-2xl text-ink">Your data and account</h2>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={exportData}
          disabled={exporting}
          className="rounded-sm border border-gold/50 px-6 py-3 font-sans text-sm font-medium text-ink/75 transition-colors hover:border-oxblood hover:text-oxblood disabled:opacity-60"
        >
          {exporting ? "Preparing…" : "Download my data (JSON)"}
        </button>
        <p className="font-sans text-sm text-ink/70">
          Everything you own: your profile and contact details, posts and replies, reactions and poll votes, messages you sent and your conversations, notifications, chapter memberships, education, event RSVPs and your block list.
        </p>
      </div>

      <div className="mt-10 rounded-2xl border border-oxblood/25 bg-paper p-6">
        <h3 className="font-sans text-sm font-medium text-oxblood">
          Delete account
        </h3>
        <p className="mt-2 max-w-xl font-sans text-sm leading-relaxed text-ink/70">
          Permanently deletes your profile, posts and replies, messages,
          chapter memberships, mentorship requests, job postings and
          applications, and everything else tied to your account. Replies you
          left on others&rsquo; posts stay, shown as from a former member. This{" "}
          <strong>cannot be undone</strong>.
        </p>

        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="mt-5 rounded-sm border border-oxblood/40 px-6 py-2.5 font-sans text-sm font-medium text-oxblood transition-colors hover:border-oxblood hover:bg-oxblood hover:text-ivory"
          >
            Delete my account
          </button>
        ) : (
          <div className="mt-5 flex flex-col gap-3">
            <label className="font-sans text-sm text-ink/70">
              Type <span className="font-semibold text-oxblood">DELETE</span> to
              confirm:
              <input
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                className="mt-2 block w-full max-w-xs rounded-xl border border-gold/40 bg-ivory/70 px-4 py-2.5 font-sans text-sm text-ink focus:border-gold focus:outline-none"
                placeholder="DELETE"
              />
            </label>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={busy || confirmText !== "DELETE"}
                onClick={deleteAccount}
                className="rounded-sm bg-oxblood px-6 py-2.5 font-sans text-sm font-medium text-ivory transition-colors hover:bg-maroon disabled:opacity-50"
              >
                {busy ? "Deleting…" : "Permanently delete"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(false);
                  setConfirmText("");
                }}
                className="rounded-sm border border-gold/50 px-6 py-2.5 font-sans text-sm font-medium text-ink/70 hover:text-oxblood disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {error && <p className="mt-4 font-sans text-sm text-oxblood">{error}</p>}
      </div>
    </div>
  );
}
