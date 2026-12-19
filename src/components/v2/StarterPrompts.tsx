"use client";

import type { PostKind } from "@/lib/types";
import Icon, { type IconName } from "./Icon";

const PROMPTS: { label: string; icon: IconName; kind: PostKind; body: string; photo?: boolean }[] = [
  { label: "Where are you now?", icon: "map", kind: "post", body: "These days I'm in " },
  { label: "Share a batch photo", icon: "image", kind: "memory", body: "From our batch: ", photo: true },
  { label: "Ask the Network", icon: "comment", kind: "ask", body: "Can anyone help with " },
];

/** Ways to start, for an empty feed. Each one fills in the composer above. */
export default function StarterPrompts() {
  const start = (p: (typeof PROMPTS)[number]) => {
    window.dispatchEvent(new CustomEvent("composer:prefill", { detail: { kind: p.kind, body: p.body, photo: p.photo } }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  return (
    <ul className="mt-5 flex flex-wrap justify-center gap-2">
      {PROMPTS.map((p) => (
        <li key={p.label}>
          <button type="button" onClick={() => start(p)} className="chip">
            <Icon name={p.icon} className="h-4 w-4" />
            {p.label}
          </button>
        </li>
      ))}
    </ul>
  );
}
