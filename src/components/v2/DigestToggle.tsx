"use client";

import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";

// Members get the article digest by default. This switch is how they turn it
// off (or back on); every email also carries a one-click unsubscribe link.
export default function DigestToggle({ initialOn }: { initialOn: boolean }) {
  const [on, setOn] = useState(initialOn);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const change = (next: boolean) =>
    start(async () => {
      setError("");
      const { error } = await createClient().rpc("digest_set_mine", { p_on: next });
      if (error) setError(error.message);
      else setOn(next);
    });

  return (
    <section aria-labelledby="digest-title" className="sheet mt-8 px-5 py-6 sm:px-7">
      <h2 id="digest-title" className="font-display text-2xl">
        Email digest
      </h2>
      <label className="mt-4 flex items-start gap-3">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => change(e.target.checked)}
          className="mt-1 h-4 w-4"
        />
        <span className="text-sm">
          Send me the digest of new Blog &amp; Insights articles
          <span className="block text-xs text-ink/70">
            Sent to your sign-in email address. Every email also has a one-click unsubscribe link.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-2 text-sm text-pin">
          {error}
        </p>
      )}
    </section>
  );
}
