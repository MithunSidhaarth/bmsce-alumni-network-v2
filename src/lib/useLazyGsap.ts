"use client";

import { useEffect, type RefObject } from "react";
import { motionOK } from "@/lib/motion";

export type GsapKit = typeof import("@/lib/gsap");

/**
 * Loads GSAP only when a section is about to scroll into view, then runs
 * `setup` with it. The page's content never waits for this: every section is
 * fully drawn by the server and the motion is an extra on top. Nothing runs
 * for visitors who asked their device to reduce motion.
 *
 * `setup` may return a cleanup function. It runs once per mount.
 */
export function useLazyGsap(
  ref: RefObject<HTMLElement | null>,
  setup: (kit: GsapKit, el: HTMLElement) => void | (() => void),
  { margin = "50% 0px" }: { margin?: string } = {}
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !motionOK()) return;
    let dead = false;
    let cleanup: void | (() => void);
    const start = () => {
      import("@/lib/gsap")
        .then((kit) => {
          if (!dead) cleanup = setup(kit, el);
        })
        .catch(() => undefined);
    };
    let io: IntersectionObserver | null = null;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          io?.disconnect();
          start();
        },
        { rootMargin: margin }
      );
      io.observe(el);
    } else {
      start();
    }
    return () => {
      dead = true;
      io?.disconnect();
      if (typeof cleanup === "function") cleanup();
    };
    // Runs once per mount: `setup` is read when the section comes into view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
