"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import TransitionLink from "./vt/TransitionLink";

/**
 * A post's text, cut to six lines in a list, with "Read the rest" whenever
 * anything is actually cut: a long paragraph on a narrow phone as well as a
 * short list of many lines. The server guesses from the text so the link is
 * there from the first paint; the browser then measures and corrects it.
 */
export default function ClampedBody({
  children,
  href,
  vtName,
  guess,
  className = "",
}: {
  children: ReactNode;
  href: string;
  vtName: string;
  /** The server's guess at whether six lines will cut the text. */
  guess: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const [clipped, setClipped] = useState(guess);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 2);
    measure();
    if (!("ResizeObserver" in window)) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <>
      <p ref={ref} className={`line-clamp-6 ${className}`}>
        {children}
      </p>
      {clipped && (
        <TransitionLink href={href} vtName={vtName} source="article" className="mt-1 inline-flex min-h-11 items-center text-base font-semibold text-forest underline">
          Read the rest
        </TransitionLink>
      )}
    </>
  );
}
