"use client";

import { useRef, useState } from "react";
import Icon from "@/components/v2/Icon";
import { alumLine, passedAwayLine } from "@/lib/alumniLine";

export type CarouselTestimonial = {
  quote: string;
  name: string;
  batch: string | null;
  dept?: string | null;
  passedAway?: string;
  initials: string;
  tilt: string; // resting angle of the letter, e.g. "0.6deg"
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Member testimonials as a small pile of letters, one on top at a time.
 *
 * Every letter sits in the same grid cell, so the pile is as tall as the
 * longest letter and nothing jumps when you change it. Move through them
 * with the arrow buttons, the initials (one per writer), the left and right
 * arrow keys while a control has focus, or a sideways swipe on a touch
 * screen. Nothing moves on its own. Without scripts every letter is listed.
 */
export default function TestimonialCarousel({ items }: { items: CarouselTestimonial[] }) {
  const [active, setActive] = useState(0);
  const n = items.length;
  const go = (i: number) => setActive(((i % n) + n) % n);

  // A sideways swipe on a touch screen turns the letter. Vertical movement
  // still scrolls the page (touch-action: pan-y on the pile).
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) go(active + (dx < 0 ? 1 : -1));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(active + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(active - 1);
    }
  };

  const current = items[active];
  const arrow =
    "flex h-12 w-12 items-center justify-center rounded-full border border-ink/30 text-ink transition-colors hover:border-ink hover:bg-ink hover:text-ivory";

  return (
    <div role="region" aria-roledescription="carousel" aria-label="Letters from members" className="tm min-w-0">
      <div
        className="tm-pile relative touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          swipe.current = null;
        }}
      >
        <span className="tm-under tm-under-1 sheet" aria-hidden="true" />
        <span className="tm-under tm-under-2 sheet" aria-hidden="true" />

        <div className="tm-stack relative">
          {items.map((t, i) => {
            const line = alumLine(t);
            const gone = passedAwayLine(t.passedAway);
            return (
              <figure
                key={t.name}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${n}`}
                data-active={i === active ? "true" : "false"}
                className="tm-slide sheet flex flex-col pb-7 pl-10 pr-6 pt-10 sm:pb-9 sm:pl-[4.5rem] sm:pr-10 sm:pt-12"
                style={{ ["--tilt" as string]: t.tilt }}
              >
                <span className={`tape ${i % 2 ? "tape-right tape-lime" : "tape-left"}`} aria-hidden="true" />
                <span className="tm-mark font-serif text-tangerine" aria-hidden="true">
                  &ldquo;
                </span>
                <blockquote className="font-serif text-[1.125rem] leading-[1.7] text-ink sm:text-[1.25rem] md:text-[1.375rem] md:leading-[1.65]">
                  <p>{t.quote}</p>
                </blockquote>
                <figcaption className="mt-auto flex items-center gap-4 pt-8">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-dusk font-mono text-sm font-medium tracking-[0.08em] text-white"
                    aria-hidden="true"
                  >
                    {t.initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-base font-semibold leading-tight text-ink">{t.name}</span>
                    {line && <span className="label-mono mt-1.5 block leading-relaxed text-ink/75">{line}</span>}
                    {gone && <span className="label-mono mt-1 block leading-relaxed text-ink/75">{gone}</span>}
                  </span>
                </figcaption>
              </figure>
            );
          })}
        </div>
      </div>

      <div className="tm-controls mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-5" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2" role="group" aria-label="Choose a letter">
          {items.map((t, i) => (
            <button
              key={t.name}
              type="button"
              onClick={() => go(i)}
              aria-label={`Letter from ${t.name}`}
              aria-current={i === active ? "true" : undefined}
              className={`flex h-11 w-11 items-center justify-center rounded-full border font-mono text-[0.8125rem] font-medium tracking-[0.06em] transition-colors ${
                i === active
                  ? "border-blue bg-blue text-white"
                  : "border-ink/30 text-ink hover:border-ink"
              }`}
            >
              {t.initials}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <p className="label-mono mr-1 tabular-nums text-ink/80" aria-hidden="true">
            <span className="text-ink">{pad(active + 1)}</span> / {pad(n)}
          </p>
          <button type="button" onClick={() => go(active - 1)} aria-label="Previous letter" className={arrow}>
            <Icon name="back" />
          </button>
          <button type="button" onClick={() => go(active + 1)} aria-label="Next letter" className={arrow}>
            <Icon name="arrow" />
          </button>
        </div>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {`Letter ${active + 1} of ${n}, from ${current?.name ?? ""}`}
      </p>
    </div>
  );
}
