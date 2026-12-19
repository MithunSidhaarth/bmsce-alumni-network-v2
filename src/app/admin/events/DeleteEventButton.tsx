"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteEvent, eventDeleteImpact } from "./actions";
import { said } from "@/lib/fail";

export default function DeleteEventButton({
  id,
  title,
}: {
  id: string;
  title: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [impact, setImpact] = useState<{ checkins: number; photos: number; rsvps: number } | null>(null);

  const ask = () => {
    setConfirming(true);
    setImpact(null);
    eventDeleteImpact(id)
      .then(setImpact)
      .catch(() => setImpact(null));
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      try {
        await deleteEvent(id);
        router.refresh();
      } catch (e) {
        setError(said(e) ?? "Could not delete.");
      }
    });
  };

  if (!confirming) {
    return (
      <button
        type="button"
        onClick={ask}
        className="rounded-sm border border-oxblood/40 px-5 py-2.5 font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-oxblood transition-colors hover:border-oxblood hover:bg-oxblood hover:text-ivory"
      >
        Delete
      </button>
    );
  }

  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      <span className="font-sans text-sm text-ink">
        Delete “{title}”?{" "}
        {impact === null
          ? "Counting what goes with it…"
          : impact.checkins + impact.rsvps === 0 && impact.photos === 0
            ? "Nothing else is attached to it."
            : `This deletes ${impact.checkins} attendance ${impact.checkins === 1 ? "record" : "records"} and ${impact.rsvps} ${impact.rsvps === 1 ? "RSVP" : "RSVPs"}${impact.photos ? `; ${impact.photos} ${impact.photos === 1 ? "photo stays" : "photos stay"} in the Gallery without an event` : ""}. This can't be undone.`}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={remove}
        className="rounded-sm bg-oxblood px-4 py-2 font-sans text-xs font-medium uppercase tracking-[0.12em] text-ivory transition-colors hover:bg-maroon disabled:opacity-60"
      >
        {busy ? "Deleting…" : "Yes, delete"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => setConfirming(false)}
        className="rounded-sm border border-gold/50 px-4 py-2 font-sans text-xs font-medium uppercase tracking-[0.12em] text-ink/70 hover:text-oxblood disabled:opacity-60"
      >
        No
      </button>
      {error && <span className="font-sans text-xs text-oxblood">{error}</span>}
    </div>
  );
}
