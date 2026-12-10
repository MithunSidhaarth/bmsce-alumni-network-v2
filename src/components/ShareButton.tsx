"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/v2/Icon";

type Props = {
  /** A path on this site ("/p/…") or a full URL. */
  href: string;
  title: string;
  /** The words that go with the link in the share sheet. */
  text?: string;
  /** Shown to screen readers and as the label when `label` is true. */
  name: string;
  /** "button" is a labelled pill; "icon" is a round icon-only button. */
  variant?: "button" | "icon";
  className?: string;
};

/**
 * Opens the phone's or browser's own share sheet where there is one
 * (WhatsApp, Instagram, Gmail and the rest are listed there), and otherwise
 * copies the link. The preview people see in those apps is the page's Open
 * Graph card, not anything drawn here.
 */
export default function ShareButton({ href, title, text, name, variant = "button", className = "" }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const say = (msg: string) => {
    setNote(msg);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), 2400);
  };

  const share = async () => {
    const url = href.startsWith("/") ? `${window.location.origin}${href}` : href;
    const data = { title, text, url };
    try {
      if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare(data))) {
        await navigator.share(data);
        return;
      }
    } catch (e) {
      // Closing the share sheet is not an error.
      if (e instanceof DOMException && e.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(text ? `${text}\n${url}` : url);
      say("Link copied");
    } catch {
      // Clipboard blocked (an insecure page, or a strict browser): select-and-copy by hand.
      window.prompt("Copy this link", url);
    }
  };

  const base =
    variant === "icon"
      ? "inline-flex h-9 w-9 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-ink/[0.07] hover:text-ink"
      : "btn btn-ghost btn-sm";

  return (
    <span className="relative inline-flex">
      <button type="button" onClick={share} aria-label={variant === "icon" ? name : undefined} title={variant === "icon" ? name : undefined} className={`${base} ${className}`}>
        <Icon name="share" className="h-4 w-4" />
        {variant === "button" && name}
      </button>
      <span role="status" aria-live="polite" className={note ? "absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-3 py-1 text-xs font-medium text-ivory shadow-lg" : "sr-only"}>
        {note}
      </span>
    </span>
  );
}
