"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { notableAlumni } from "@/data/notableAlumni";
import { gsap } from "@/lib/gsap";
import { motionOK } from "@/lib/motion";
import Icon from "../Icon";
import AlumCard from "./AlumCard";

// Only alumni with a real portrait AND a year to show (graduation year, or a
// passing year for those who have died) are listed. Entries missing either a
// photo or a year are left out rather than shown as a bare placeholder.
const people = notableAlumni.filter((a) => a.photo && (a.batch || a.passedAway));

// The width of one card plus the gap after it.
function stepOf(el: HTMLElement | null): number {
  const li = el?.querySelector<HTMLElement>("li");
  if (!el || !li) return 0;
  const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
  return li.offsetWidth + gap;
}

/**
 * Notable alumni. On the home page they sit in a row you move through with
 * the buttons under it (or by scrolling it sideways, or with the arrow keys
 * once it has focus). On their own page everyone is laid out in a grid with
 * their bios.
 */
export default function NotableAlumni({ heading = "h2" }: { heading?: "h1" | "h2" }) {
  const onPage = heading === "h1";
  const Title = heading;
  const root = useRef<HTMLElement | null>(null);
  const track = useRef<HTMLUListElement | null>(null);
  const [view, setView] = useState({ first: 1, last: Math.min(people.length, 4), atStart: true, atEnd: false });

  const measure = useCallback(() => {
    const el = track.current;
    const s = stepOf(el);
    if (!el || !s) return;
    const padding = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const fits = Math.max(1, Math.floor((el.clientWidth - padding + 8) / s));
    const first = Math.min(people.length, Math.round(el.scrollLeft / s) + 1);
    const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 4;
    setView({
      first: atEnd ? Math.max(1, people.length - fits + 1) : first,
      last: atEnd ? people.length : Math.min(people.length, first + fits - 1),
      atStart: el.scrollLeft <= 4,
      atEnd,
    });
  }, []);

  useEffect(() => {
    if (onPage) return;
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [onPage, measure]);

  // A gentle entrance: the prints rise into place as the row comes into
  // view. Without scripts, or with reduced motion, they are simply there.
  useEffect(() => {
    if (!motionOK() || !root.current) return;
    const ctx = gsap.context(() => {
      gsap.from(".na-item", {
        y: 36,
        autoAlpha: 0,
        duration: 0.7,
        stagger: 0.07,
        ease: "power3.out",
        scrollTrigger: { trigger: ".na-list", start: "top 85%", once: true },
      });
    }, root);
    return () => ctx.revert();
  }, []);

  const slide = (dir: 1 | -1) => {
    const el = track.current;
    const s = stepOf(el);
    if (!el || !s) return;
    if ((dir === -1 && view.atStart) || (dir === 1 && view.atEnd)) return;
    const visible = Math.max(1, view.last - view.first + 1);
    el.scrollBy({ left: dir * s * visible, behavior: motionOK() ? "smooth" : "auto" });
  };

  const arrow =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-ink/30 text-ink transition-colors hover:border-ink hover:bg-ink hover:text-ivory aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:border-ink/30 aria-disabled:hover:bg-transparent aria-disabled:hover:text-ink";

  return (
    <section ref={root} aria-labelledby="notable-title" className="overflow-hidden border-t border-ink/10 py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-10">
        <p className="label-mono text-tangerine">Notable alumni</p>
        <Title id="notable-title" className="mt-4 max-w-2xl font-display text-[clamp(2.2rem,6vw,4rem)] leading-[0.95]">
          They studied <span className="serif-accent hl">here too</span>.
        </Title>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink/80">
          Former students who went on to play cricket for India, fly fighter jets, win a National Film Award, start
          companies and serve in public life.
        </p>
      </div>

      {onPage ? (
        <ul className="na-list mx-auto mt-12 grid max-w-7xl gap-x-7 gap-y-12 px-5 pb-8 pt-4 sm:grid-cols-2 md:px-10 lg:grid-cols-3 xl:grid-cols-4">
          {people.map((person, i) => (
            <li key={person.name} className="na-item flex">
              <AlumCard person={person} index={i} showBio nameAs="h2" />
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul
            ref={track}
            id="na-track"
            tabIndex={0}
            aria-label="Notable alumni"
            onScroll={measure}
            className="na-list na-track no-scrollbar mt-10 flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-px-5 px-5 pb-10 pt-6 md:scroll-px-[max(2.5rem,calc((100vw-80rem)/2+2.5rem))] md:px-[max(2.5rem,calc((100vw-80rem)/2+2.5rem))]"
          >
            {people.map((person, i) => (
              <li key={person.name} className="na-item flex w-[78vw] max-w-[18rem] shrink-0 snap-start sm:w-[18rem]">
                <AlumCard person={person} index={i} showBio={false} nameAs="h3" />
              </li>
            ))}
          </ul>

          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-4 px-5 md:px-10">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => slide(-1)}
                aria-controls="na-track"
                aria-disabled={view.atStart}
                aria-label="Previous alumni"
                className={arrow}
              >
                <Icon name="back" />
              </button>
              <button
                type="button"
                onClick={() => slide(1)}
                aria-controls="na-track"
                aria-disabled={view.atEnd}
                aria-label="Next alumni"
                className={arrow}
              >
                <Icon name="arrow" />
              </button>
              <p className="label-mono ml-1 tabular-nums text-ink/80">
                {view.first === view.last ? view.first : `${view.first}–${view.last}`} of {people.length}
              </p>
            </div>
            <Link
              href="/notable-alumni"
              className="inline-flex min-h-11 items-center gap-2 text-[0.9375rem] font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink"
            >
              See all notable alumni
              <Icon name="arrow" className="h-4 w-4" />
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
