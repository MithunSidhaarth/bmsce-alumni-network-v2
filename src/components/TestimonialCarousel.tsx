"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "@/components/v2/Icon";
import { alumLine, passedAwayLine } from "@/lib/alumniLine";

export type CarouselTestimonial = {
  quote: string;
  name: string;
  batch: string | null;
  dept?: string | null;
  passedAway?: string;
  tilt: string; // resting angle of the paper, e.g. "1.2deg"
};

/**
 * Testimonials as taped notes you move through one at a time, with the
 * neighbours peeking in at the sides.
 *
 * It is a native scroll-snap row, so touch swipe, trackpads and momentum are
 * the browser's own. On top of that: arrow buttons, dots, click-a-neighbour,
 * mouse drag, and the arrow / Home / End keys when the row has focus.
 * Nothing moves on its own, so there is nothing to pause.
 */
export default function TestimonialCarousel({ items }: { items: CarouselTestimonial[] }) {
  const track = useRef<HTMLUListElement | null>(null);
  const [active, setActive] = useState(0);
  const last = items.length - 1;

  const slideWidth = () => track.current?.querySelector<HTMLElement>("li[data-slide]")?.offsetWidth ?? 0;

  // With a spacer of (row - slide) / 2 on each side, slide i is centred
  // exactly when scrollLeft === i * slideWidth.
  const indexFromScroll = useCallback(() => {
    const el = track.current;
    const w = slideWidth();
    if (!el || !w) return 0;
    return Math.min(last, Math.max(0, Math.round(el.scrollLeft / w)));
  }, [last]);

  const goTo = useCallback(
    (i: number, behavior: ScrollBehavior = "smooth") => {
      const el = track.current;
      const w = slideWidth();
      if (!el || !w) return;
      const n = Math.min(last, Math.max(0, i));
      el.scrollTo({ left: n * w, behavior });
    },
    [last]
  );

  // Follow the scroll position, one update per frame.
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setActive(indexFromScroll()));
  };

  // Keep the same note centred when the row is resized or rotated.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let current = 0;
    const remember = () => {
      current = indexFromScroll();
    };
    el.addEventListener("scroll", remember, { passive: true });
    const ro = new ResizeObserver(() => goTo(current, "auto"));
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", remember);
      ro.disconnect();
      cancelAnimationFrame(frame.current);
    };
  }, [goTo, indexFromScroll]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next: Record<string, number> = {
      ArrowRight: active + 1,
      ArrowLeft: active - 1,
      Home: 0,
      End: last,
    };
    if (e.key in next) {
      e.preventDefault();
      goTo(next[e.key]);
    }
  };

  // Mouse drag. Touch and pen already scroll natively, so only the mouse is
  // handled here. Dragging only begins after a few pixels of sideways
  // movement, so selecting a quote or clicking a button still works.
  const drag = useRef<{ x: number; left: number; from: number; on: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (e: React.PointerEvent<HTMLUListElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, from: active, on: false };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLUListElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.on) {
      if (Math.abs(dx) < 6) return;
      d.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.style.scrollSnapType = "none";
      setDragging(true);
      window.getSelection()?.removeAllRanges();
    }
    e.currentTarget.scrollLeft = d.left - dx;
  };
  const endDrag = (e: React.PointerEvent<HTMLUListElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    const el = e.currentTarget;
    const dx = e.clientX - d.x;
    // A short flick moves one note; a long drag lands on the nearest.
    const nearest = indexFromScroll();
    const target = nearest === d.from && Math.abs(dx) > 40 ? d.from + (dx < 0 ? 1 : -1) : nearest;
    setDragging(false);
    el.style.scrollSnapType = "";
    goTo(target);
  };

  const status = `Testimonial ${active + 1} of ${items.length}`;

  return (
    <div role="region" aria-roledescription="carousel" aria-label="Alumni testimonials" className="mt-10 md:mt-14">
      <ul
        ref={track}
        tabIndex={0}
        aria-label="Testimonials. Use the left and right arrow keys to move between them."
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={`no-scrollbar -mx-5 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain px-0 pb-14 pt-10 [--sw:88%] before:shrink-0 before:basis-[calc((100%-var(--sw))/2)] before:content-[''] after:shrink-0 after:basis-[calc((100%-var(--sw))/2)] after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-tangerine md:-mx-10 md:[--sw:72%] lg:[--sw:56%] xl:[--sw:50%] ${
          dragging ? "cursor-grabbing select-none" : "md:cursor-grab"
        }`}
      >
        {items.map((t, i) => {
          const isActive = i === active;
          return (
            <li
              key={t.name}
              data-slide
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${items.length}`}
              onClick={() => !isActive && !dragging && goTo(i)}
              className={`flex w-[var(--sw)] shrink-0 snap-center px-2 transition-[opacity,transform] duration-500 ease-out md:px-4 ${
                isActive ? "opacity-100" : "scale-[0.94] cursor-pointer opacity-45 hover:opacity-70"
              }`}
            >
              <figure
                className="pinned sheet relative flex w-full flex-col px-6 pb-7 pt-10 sm:px-9 md:px-12 md:pb-9"
                style={{ ["--tilt" as string]: t.tilt }}
              >
                <span className={`tape ${i % 2 ? "tape-right tape-lime" : "tape-left"}`} aria-hidden="true" />
                <span className="font-serif text-7xl leading-[0.6] text-tangerine" aria-hidden="true">
                  &ldquo;
                </span>
                <blockquote className="mt-2 font-serif text-[1.12rem] leading-[1.55] mb-7 text-ink/90 sm:text-[1.25rem] md:text-[1.3rem] md:leading-[1.5]">
                  {t.quote}
                </blockquote>
                <figcaption className="mt-auto flex items-end justify-between gap-4 border-t border-dashed border-ink/25 pt-5">
                  <span>
                    <span className="hand block text-[1.8rem] leading-none text-forest md:text-[2rem]">{t.name}</span>
                    {alumLine(t) && <span className="label-mono mt-2 block text-ink/70">{alumLine(t)}</span>}
                    {passedAwayLine(t.passedAway) && (
                      <span className="label-mono mt-1 block text-ink/70">{passedAwayLine(t.passedAway)}</span>
                    )}
                  </span>
                  <span className="stamp shrink-0 text-ink/70">Member</span>
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ul>

      <div className="flex items-center justify-center gap-3 sm:gap-5">
        <button
          type="button"
          onClick={() => goTo(active - 1)}
          aria-disabled={active === 0}
          aria-label="Previous testimonial"
          className="flex h-12 w-12 items-center justify-center rounded-full border border-ink/25 transition-colors hover:border-ink hover:bg-ink hover:text-ivory aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:border-ink/25 aria-disabled:hover:bg-transparent aria-disabled:hover:text-inherit"
        >
          <Icon name="back" />
        </button>

        <div className="flex items-center" role="group" aria-label="Choose a testimonial">
          {items.map((t, i) => (
            <button
              key={t.name}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`Testimonial ${i + 1} of ${items.length}, ${t.name}`}
              aria-current={i === active ? "true" : undefined}
              className="group flex h-11 w-9 items-center justify-center"
            >
              <span
                className={`block h-2.5 rounded-full transition-all duration-300 ${
                  i === active ? "w-7 bg-tangerine" : "w-2.5 bg-ink/25 group-hover:bg-ink/50"
                }`}
              />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => goTo(active + 1)}
          aria-disabled={active === last}
          aria-label="Next testimonial"
          className="flex h-12 w-12 items-center justify-center rounded-full border border-ink/25 transition-colors hover:border-ink hover:bg-ink hover:text-ivory aria-disabled:cursor-default aria-disabled:opacity-30 aria-disabled:hover:border-ink/25 aria-disabled:hover:bg-transparent aria-disabled:hover:text-inherit"
        >
          <Icon name="arrow" />
        </button>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  );
}
