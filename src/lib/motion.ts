// Whether animation should run: false on the server and for visitors who
// asked their device to reduce motion. Everyone else gets the full motion.
export function motionOK(): boolean {
  if (typeof window === "undefined") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
