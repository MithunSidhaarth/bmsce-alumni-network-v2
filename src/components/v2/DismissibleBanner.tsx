"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "./Icon";

/** A slim announcement strip. Closing it is remembered on this device. */
export default function DismissibleBanner({
  storageKey,
  href,
  stamp,
  title,
  action,
  note,
}: {
  storageKey: string;
  href: string;
  stamp: string;
  title: string;
  action: string;
  note: string;
}) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(storageKey) === "1") setHidden(true);
    } catch {
      /* storage unavailable */
    }
  }, [storageKey]);
  if (hidden) return null;

  const close = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <div className="board text-white" role="region" aria-label="Announcement">
      <div className="mx-auto flex max-w-[1180px] items-center gap-3 px-4 py-3 md:px-8">
        <span className="stamp hidden shrink-0 bg-white text-red sm:inline-flex">{stamp}</span>
        <Link href={href} className="group flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="font-display text-lg font-bold leading-tight">{title}</span>
          <span className="text-sm text-white/85">{note}</span>
          <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-brand-ink">
            {action} <Icon name="arrow" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
        <button
          type="button"
          onClick={close}
          aria-label="Dismiss"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 hover:bg-white/10 hover:text-white"
        >
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
