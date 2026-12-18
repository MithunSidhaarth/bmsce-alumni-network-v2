"use client";

import { useEffect, useState } from "react";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import Avatar from "@/components/v2/Avatar";
import { addWalkIn, searchMembersForCheckin, type MemberHit } from "./attendanceActions";

/** Find a member by name and check them in by hand. */
export default function WalkIn({ eventId, checkedIn }: { eventId: string; checkedIn: string[] }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<MemberHit[]>([]);
  const [loading, setLoading] = useState(false);
  const here = new Set(checkedIn);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const t = window.setTimeout(async () => {
      setLoading(true);
      try {
        const rows = await searchMembersForCheckin(term);
        if (live) setHits(rows);
      } catch {
        if (live) setHits([]);
      } finally {
        if (live) setLoading(false);
      }
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);

  return (
    <section className="rounded-box border border-ink/15 bg-paper p-4 sm:p-5">
      <h2 className="font-display text-xl text-ink">Walk-in check-in</h2>
      <p className="mt-1 text-sm text-ink/75">For someone at the desk whose phone won&rsquo;t cooperate. Recorded as &ldquo;Desk&rdquo; and logged.</p>
      <label className="mt-3 block">
        <span className="sr-only">Member name</span>
        <input
          className="field"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Type a name"
          autoComplete="off"
        />
      </label>
      {loading && <p className="mt-2 text-sm text-ink/75">Searching…</p>}
      {!loading && q.trim().length >= 2 && hits.length === 0 && (
        <p className="mt-2 text-sm text-ink/75">No member by that name. They need to sign up first (it takes a minute).</p>
      )}
      {hits.length > 0 && (
        <ul className="mt-3 divide-y divide-ink/10">
          {hits.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <Avatar name={m.full_name} src={m.photo_url} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">{m.full_name || "Unnamed member"}</span>
                <span className="block text-sm text-ink/75">
                  {[m.branch, m.graduation_year ? `Class of ${m.graduation_year}` : null].filter(Boolean).join(" · ") || "No batch yet"}
                </span>
              </span>
              {here.has(m.id) ? (
                <span className="text-sm font-semibold text-forest">Checked in</span>
              ) : (
                <AdminForm action={addWalkIn} hidden={{ event: eventId, member: m.id }}>
                  <Submit className="btn btn-sm min-h-10">Check in</Submit>
                </AdminForm>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
