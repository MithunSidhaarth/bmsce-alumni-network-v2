"use client";

import { useEffect, useRef, type ElementType, type ReactNode } from "react";

type RevealProps = {
  children: ReactNode;
  as?: ElementType;
  delay?: number;
  className?: string;
};

/**
 * Fades its children up as they scroll into view.
 *
 * The content is visible in the server HTML: it is only hidden, by
 * `reveal-pending`, once this script has run, motion is allowed and the
 * element is still below the fold. So nothing stays hidden without
 * JavaScript, with reduced motion, if the script fails, or in a full-page
 * capture, and what is already on screen never blinks out and back.
 */
export default function Reveal({
  children,
  as: Tag = "div",
  delay = 0,
  className = "",
}: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // On screen already: leave it as it is.
    const box = node.getBoundingClientRect();
    if (box.top < window.innerHeight && box.bottom > 0) return;

    node.classList.add("reveal-pending");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            node.classList.remove("reveal-pending");
            node.classList.add("is-visible");
            observer.unobserve(node);
          }
        });
      },
      // Triggers well before the element reaches the viewport edge and
      // needs only a sliver visible — call sites pass delay values tuned
      // for the old, slower reveal; halving it here (one place) keeps
      // every staggered list snappy without touching each call site.
      { threshold: 0.01, rootMargin: "0px 0px 15% 0px" }
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
      node.classList.remove("reveal-pending");
    };
  }, []);

  return (
    <Tag
      ref={ref}
      className={`reveal ${className}`}
      style={{ animationDelay: delay ? `${delay * 0.5}ms` : undefined }}
    >
      {children}
    </Tag>
  );
}
