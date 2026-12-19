"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useLazyGsap } from "@/lib/useLazyGsap";
import { pic } from "@/lib/pic";
import Icon from "../Icon";

export type Print = { src: string; stamp: string; code: string };

const STEP = 40; // degrees between neighbouring photographs on the spiral

/**
 * A headline line split into letters that rise out of a mask. Letters are
 * grouped by word, and a word never breaks across lines. The letters are
 * real text from the first byte: the rise is a CSS animation (v2.css), so the
 * headline never waits for a script, and reduced motion shows it still.
 * The heading carries the sentence once as its accessible name; the letters
 * themselves are hidden from screen readers so it is never read twice.
 */
function Letters({ text, className = "", start = 0 }: { text: string; className?: string; start?: number }) {
  const words = text.split(" ");
  // Where each word's first letter falls in the whole headline, for the stagger.
  const offsets = words.map((_, w) => start + words.slice(0, w).reduce((sum, x) => sum + [...x].length, 0));
  return (
    <span className={className} aria-hidden="true">
      {words.map((word, w, all) => (
        <span key={w} className="inline-block whitespace-nowrap">
          {[...word].map((ch, i) => (
            <span key={i} className="hero-char inline-block" style={{ ["--n" as string]: offsets[w] + i }}>
              {ch}
            </span>
          ))}
          {w < all.length - 1 && <span className="inline-block">&nbsp;</span>}
        </span>
      ))}
    </span>
  );
}

/**
 * The hero. The headline is set letter by letter and a highlighter is drawn
 * under one word. Beside it, real photographs hang on a spiral in 3D space:
 * they fly in from the distance, turn slowly, lean toward the pointer, and
 * can be grabbed and spun. Everything is CSS 3D transforms (no WebGL), so it
 * stays light on ordinary laptops and phones.
 */
export default function HeroDesk({
  prints,
  cta,
  counts,
}: {
  prints: Print[];
  cta: { href: string; label: string };
  counts: { chapters: number; countries: number };
}) {
  const root = useRef<HTMLElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const ring = useRef<HTMLDivElement | null>(null);
  const [live, setLive] = useState(false);
  const [spun, setSpun] = useState(false);
  const dragged = useRef(false);
  // A push from the turn buttons, picked up by the spiral's next frame.
  const push = useRef(0);

  // The headline, words and photographs arrive by CSS alone. GSAP is loaded
  // after the page is up, only to make the spiral turn, lean and spin.
  useLazyGsap(
    root,
    ({ gsap, ScrollTrigger }, el) => {
      const st = stage.current;
      const rg = ring.current;
      if (!st || !rg) return;
      setLive(true);

      const cards = Array.from(rg.querySelectorAll<HTMLElement>(".ring-card"));
      const state = { angle: -18, velocity: 0, tilt: -9, tiltTo: -9, dragging: false, lastX: 0, moved: 0 };
      const sizeRing = () => rg.style.setProperty("--r", `${Math.round(Math.min(st.clientWidth * 0.6, st.clientHeight * 0.95))}px`);
      sizeRing();
      window.addEventListener("resize", sizeRing);

      const ctx = gsap.context(() => {
        // Scrolling on: the spiral sinks back and the page takes over.
        gsap.to(st, { yPercent: 14, scale: 0.86, autoAlpha: 0.35, ease: "none", scrollTrigger: { trigger: el, start: "top top", end: "bottom top", scrub: 0.5 } });
        const watcher = ScrollTrigger.create({});

        const tick = (_t: number, delta: number) => {
          const dt = Math.min(delta, 50);
          if (push.current) {
            state.velocity += push.current;
            push.current = 0;
          }
          if (!state.dragging) {
            const scrollPush = gsap.utils.clamp(-0.5, 0.5, watcher.getVelocity() / 9000);
            state.angle += (0.0075 + scrollPush) * dt + state.velocity;
            state.velocity *= 0.94;
          }
          state.tilt += (state.tiltTo - state.tilt) * 0.08;
          rg.style.setProperty("--angle", `${state.angle.toFixed(2)}deg`);
          rg.style.setProperty("--tilt", `${state.tilt.toFixed(2)}deg`);
          // Light the photographs from the front: the more a card faces away,
          // the darker it gets, which is what makes the turn read as depth.
          cards.forEach((card, i) => {
            const facing = Math.cos(((state.angle + i * STEP) * Math.PI) / 180);
            card.style.filter = `brightness(${(0.5 + 0.5 * Math.max(0, facing)).toFixed(2)})`;
          });
        };
        gsap.ticker.add(tick);

        const down = (e: PointerEvent) => {
          state.dragging = true;
          state.lastX = e.clientX;
          state.moved = 0;
          dragged.current = false;
        };
        const move = (e: PointerEvent) => {
          if (state.dragging) {
            const dx = e.clientX - state.lastX;
            state.lastX = e.clientX;
            state.moved += Math.abs(dx);
            state.angle += dx * 0.32;
            state.velocity = dx * 0.32;
            // Only now is it a drag: keep receiving the pointer even if it
            // leaves the stage, and swallow the click that would follow.
            if (state.moved > 6 && !dragged.current) {
              dragged.current = true;
              setSpun(true);
              st.setPointerCapture(e.pointerId);
            }
          }
          const box = st.getBoundingClientRect();
          state.tiltTo = -9 - ((e.clientY - box.top) / box.height - 0.5) * 12;
        };
        const up = () => {
          state.dragging = false;
        };
        const leave = () => {
          state.tiltTo = -9;
        };
        st.addEventListener("pointerdown", down);
        st.addEventListener("pointermove", move);
        st.addEventListener("pointerup", up);
        st.addEventListener("pointercancel", up);
        st.addEventListener("pointerleave", leave);

        return () => {
          gsap.ticker.remove(tick);
          st.removeEventListener("pointerdown", down);
          st.removeEventListener("pointermove", move);
          st.removeEventListener("pointerup", up);
          st.removeEventListener("pointercancel", up);
          st.removeEventListener("pointerleave", leave);
        };
      }, el);

      return () => {
        window.removeEventListener("resize", sizeRing);
        ctx.revert();
      };
    },
    { margin: "0px" }
  );

  // Turn the spiral by a button, for anyone who can't or won't drag.
  const turn = (dir: 1 | -1) => {
    const rg = ring.current;
    if (!rg) return;
    if (live) {
      push.current = dir * 2.4;
      return;
    }
    const now = parseFloat(getComputedStyle(rg).getPropertyValue("--angle")) || -18;
    rg.style.setProperty("--angle", `${now + dir * STEP}deg`);
  };

  return (
    <section ref={root} className="relative overflow-hidden">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 pb-14 pt-8 md:px-10 md:pb-20 md:pt-12 lg:grid-cols-[1.02fr_1fr] lg:items-center">
        <div className="relative z-10">
          <p className="hero-stamp stamp text-forest">Est. 1946 · Basavanagudi, Bengaluru</p>
          <h1
            aria-label="Once BMSCE. Always BMSCE."
            className="mt-6 font-display text-[clamp(3.2rem,13vw,6.5rem)] font-extrabold leading-[0.86] tracking-[-0.045em] lg:text-[clamp(3.6rem,7.3vw,7.4rem)]"
          >
            <span className="-my-[0.14em] block overflow-hidden py-[0.14em]">
              <Letters text="Once BMSCE." />
            </span>
            <span className="-my-[0.14em] block overflow-hidden py-[0.14em]">
              <Letters text="Always" start={10} className="hero-hl hl serif-accent bg-no-repeat pr-[0.08em] text-[0.96em] tracking-[-0.03em]" />
              <Letters text=" BMSCE." start={16} />
            </span>
          </h1>
          <p className="hero-fade mt-6 max-w-[34rem] text-lg leading-relaxed text-ink/75">
            The alumni network of B.M.S. College of Engineering, Bengaluru, with{" "}
            {counts.chapters} city and region chapters across {counts.countries} countries, a
            member directory, reunions and The Wall, free for every graduate and student. Find
            your class, join your city chapter, and leave something on the wall for whoever comes
            next.
          </p>
          <div className="hero-fade mt-7 flex flex-wrap items-center gap-3" style={{ ["--d" as string]: 1 }}>
            <Link href={cta.href} className="btn h-12 px-6 text-base">
              {cta.label}
              <Icon name="arrow" className="h-4 w-4" />
            </Link>
            <Link href="/noticeboard" className="btn btn-lime h-12 px-6 text-base">
              See The Wall
            </Link>
          </div>
          <p className="hero-fade hand mt-7 -rotate-2 text-[1.55rem] text-forest" style={{ ["--d" as string]: 2 }} aria-hidden="true">
            {live && !spun ? "grab the photos and spin them →" : "your class is in here somewhere →"}
          </p>
          {/* The same photographs without any gestures: buttons to turn the
              spiral, and the whole collection on The Wall. */}
          <div className="hero-fade mt-3 flex flex-wrap items-center gap-2" style={{ ["--d" as string]: 2 }}>
            <button type="button" onClick={() => turn(1)} aria-label="Turn the photographs left" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/25 hover:border-ink">
              <Icon name="back" />
            </button>
            <button type="button" onClick={() => turn(-1)} aria-label="Turn the photographs right" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink/25 hover:border-ink">
              <Icon name="arrow" />
            </button>
            <Link href="/gallery" className="inline-flex min-h-11 items-center px-2 text-base font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
              See all the photos
            </Link>
          </div>
        </div>

        {/* The 3D stage. */}
        <div
          ref={stage}
          className={`hero-stage relative mx-auto h-[min(26rem,78vw)] w-full max-w-[36rem] touch-pan-y select-none lg:h-[min(34rem,74vh)] lg:max-w-none ${
            live ? "cursor-grab active:cursor-grabbing" : ""
          }`}
        >
          <div ref={ring} className="hero-ring absolute inset-0">
            {prints.map((p, i) => (
              <div
                key={p.code}
                className="ring-card absolute left-1/2 top-1/2"
                style={{ ["--i" as string]: i, ["--lift" as string]: `${(i - (prints.length - 1) / 2) * 7}%` }}
              >
                <Link
                  href="/noticeboard"
                  draggable={false}
                  aria-label="A moment from the Network. Open The Wall."
                  onClick={(e) => dragged.current && e.preventDefault()}
                  className="block rounded-print bg-white p-[4%] pb-[14%] shadow-[0_24px_40px_-18px_rgb(33_37_41/0.65)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img {...pic(p.src, "(min-width: 1024px) 15rem, 40vw")} alt={`A photo from the Network, ${p.stamp}`} draggable={false} loading={i < 4 ? "eager" : "lazy"} className="pointer-events-none aspect-square w-full object-cover" />
                  <span className="label-mono absolute bottom-[4%] left-[6%] text-ink/70">{p.stamp}</span>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
