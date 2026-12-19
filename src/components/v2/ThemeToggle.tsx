"use client";

import { useSyncExternalStore } from "react";
import Icon from "./Icon";

const DAY_BAR = "#ffffff";
const NIGHT_BAR = "#212529";

// Every switch on the page (header, pinned header, phone menu, footer) reads
// the same thing, the theme on <html>, so they can never disagree.
function subscribe(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
}
const isNight = () => document.documentElement.dataset.theme === "night";

/**
 * Light or dark. The choice is kept in a cookie so the server sends the right
 * theme with the page and nothing flashes on load. Until someone chooses, the
 * page follows the device's own setting.
 */
export default function ThemeToggle({ className = "", label = false }: { className?: string; label?: boolean }) {
  const night = useSyncExternalStore(subscribe, isNight, () => false);

  const flip = () => {
    const next = !isNight();
    if (next) document.documentElement.dataset.theme = "night";
    else delete document.documentElement.dataset.theme;
    document.cookie = `theme=${next ? "night" : "day"}; path=/; max-age=31536000; samesite=lax`;
    // The browser bar follows too.
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      m.content = next ? NIGHT_BAR : DAY_BAR;
    });
  };

  return (
    <button
      type="button"
      onClick={flip}
      aria-pressed={night}
      aria-label="Dark mode"
      title={night ? "Dark mode is on" : "Dark mode is off"}
      className={className}
    >
      <Icon name={night ? "sun" : "moon"} />
      {label && <span>Dark mode{night ? ": on" : ": off"}</span>}
    </button>
  );
}
