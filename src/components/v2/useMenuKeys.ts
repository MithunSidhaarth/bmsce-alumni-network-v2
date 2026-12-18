"use client";

import { useEffect, type RefObject } from "react";

// Keyboard behaviour for a menu button (WAI-ARIA "menu button" pattern).
// `root` contains the trigger (button[aria-haspopup="menu"]) and, while open,
// the [role="menu"] with its [role="menuitem"] children. When the menu opens,
// focus moves to its first item; Arrow Up/Down, Home and End move between
// items; Escape closes and returns focus to the trigger; Tab closes.
export function useMenuKeys(root: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    const el = root.current;
    if (!open || !el) return;
    const items = () =>
      Array.from(el.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')).filter(
        (i) => !i.hasAttribute("disabled") && i.getAttribute("aria-disabled") !== "true"
      );
    const trigger = () => el.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    items()[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      const list = items();
      if (list.length === 0) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      const go = (i: number) => {
        e.preventDefault();
        list[(i + list.length) % list.length]?.focus();
      };
      if (e.key === "ArrowDown") go(at + 1);
      else if (e.key === "ArrowUp") go(at < 0 ? list.length - 1 : at - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(list.length - 1);
      else if (e.key === "Escape") {
        e.preventDefault();
        close();
        trigger()?.focus();
      } else if (e.key === "Tab") close();
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [root, open, close]);
}
