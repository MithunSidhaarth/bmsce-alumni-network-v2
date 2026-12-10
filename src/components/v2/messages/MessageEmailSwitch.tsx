"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import Switch from "../Switch";

// "Email me about new messages", at the foot of the inbox.
export default function MessageEmailSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    createClient()
      .rpc("message_email_mine")
      .then(({ data }) => {
        if (live) setOn(data !== false);
      });
    return () => {
      live = false;
    };
  }, []);

  const change = (next: boolean) => {
    const before = on;
    setOn(next);
    setNote(null);
    start(async () => {
      const { error } = await createClient().rpc("message_email_set", { p_on: next });
      if (error) {
        setOn(before);
        setNote({ tone: "error", text: error.message });
      } else {
        setNote({ tone: "ok", text: next ? "We will email you." : "No more message emails." });
      }
    });
  };

  return (
    <div className="border-t border-ink/10 px-4 py-3">
      <Switch
        id="message-email"
        checked={on ?? true}
        disabled={on === null}
        busy={pending}
        onChange={change}
        label="Email me about new messages"
        hint="At most once every few hours for each conversation, and never once you have read it."
      />
      <p
        role={note?.tone === "error" ? "alert" : "status"}
        className={`overflow-hidden pl-14 text-xs transition-all duration-300 ease-[var(--ease-settle)] ${
          note ? "mt-1.5 max-h-8 opacity-100" : "max-h-0 opacity-0"
        } ${note?.tone === "error" ? "text-pin" : "text-forest"}`}
      >
        {note?.text}
      </p>
    </div>
  );
}
