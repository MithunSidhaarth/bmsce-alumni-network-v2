import { useEffect, useRef } from "react";

/**
 * Run `reset` when the page is shown again from the back/forward cache
 * (iOS Safari keeps the page frozen exactly as it was, so a button left on
 * "Taking you there…" after leaving for Google stays disabled on Back).
 */
export function useBackForwardReset(reset: () => void) {
  const ref = useRef(reset);
  useEffect(() => {
    ref.current = reset;
  });
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) ref.current();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
}
