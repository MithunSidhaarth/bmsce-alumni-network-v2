"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motionOK } from "@/lib/motion";
import { pic } from "@/lib/pic";
import Icon from "../Icon";

export type RewindPhoto = { src: string; ratio: number; stamp: string; code: string };
export type RewindYear = { year: number; count: number; photos: RewindPhoto[] };

const TILTS = [-5, 3, -2, 6, -4, 2];
const DROPS = ["-6vh", "9vh", "-11vh", "6vh", "-3vh", "12vh"];
const DEPTHS = [0.35, 1, 0.6, 1.25, 0.2, 0.85];

/**
 * "Rewind": the page stops scrolling down and travels sideways through the
 * years instead, newest first. Photographs pass at different speeds, the way
 * near and far things do from a train window, on phones as well as desktops.
 */
export default function Rewind({ years, total }: { years: RewindYear[]; total: number }) {
  const root = useRef<HTMLElement | null>(null);
  const track = useRef<HTMLDivElement | null>(null);
  const [pinned, setPinned] = useState(false);

  // Step 1: decide whether this screen gets the pinned, sideways version.
  useEffect(() => {
    if (!motionOK()) return;
    // Phones get it too, and so do short windows: the layout below is sized
    // from the viewport, so it fits a laptop with the browser's toolbars
    // showing. Only a phone held sideways falls back to a strip you swipe.
    const wide = window.matchMedia("(min-height: 380px)");
    const update = () => setPinned(wide.matches);
    update();
    wide.addEventListener("change", update);
    return () => wide.removeEventListener("change", update);
  }, []);

  // Step 2: once the layout has switched to its pinned form, wire it to scroll.
  useEffect(() => {
    if (!pinned || !root.current || !track.current) return;
    let dead = false;
    let revert: (() => void) | undefined;
    // GSAP is fetched only now, when this section is near: the page's first
    // load never waits for it.
    import("@/lib/gsap").then(({ gsap }) => {
    if (dead) return;
    const ctx = gsap.context(() => {
      const t = track.current!;
      const distance = () => Math.max(0, t.scrollWidth - window.innerWidth);
      // The strip moves a little slower than the scroll that drives it, so
      // each year can be taken in rather than flying past.
      const scroll = () => distance() * (window.innerWidth < 768 ? 0.9 : 0.8);
      // A longer scrub glides to each new position instead of snapping, and
      // force3D keeps the whole strip on the GPU while it moves.
      const travel = gsap.to(t, {
        x: () => -distance(),
        ease: "none",
        force3D: true,
        scrollTrigger: {
          trigger: root.current,
          start: "top top",
          end: () => `+=${scroll()}`,
          pin: true,
          scrub: 1.2,
          anticipatePin: 1,
          invalidateOnRefresh: true,
        },
      });
      gsap.utils.toArray<HTMLElement>("[data-depth]").forEach((el) => {
        const d = Number(el.dataset.depth);
        gsap.fromTo(
          el,
          { x: 90 * d },
          { x: -90 * d, ease: "none", force3D: true, scrollTrigger: { trigger: el, containerAnimation: travel, start: "left right", end: "right left", scrub: true } }
        );
      });
      gsap.utils.toArray<HTMLElement>(".rw-year").forEach((el) => {
        gsap.fromTo(
          el,
          { xPercent: 22 },
          { xPercent: -22, ease: "none", force3D: true, scrollTrigger: { trigger: el, containerAnimation: travel, start: "left right", end: "right left", scrub: true } }
        );
      });
      gsap.to(".rw-progress", {
        scaleX: 1,
        ease: "none",
        scrollTrigger: { trigger: root.current, start: "top top", end: () => `+=${scroll()}`, scrub: true },
      });
    }, root);
    revert = () => ctx.revert();
    }).catch(() => undefined);
    return () => {
      dead = true;
      revert?.();
    };
  }, [pinned]);

  // Photographs further along the strip are off screen sideways, so the
  // browser's lazy loading would fetch and decode each one just as it slides
  // in, which stutters. Load them all once the section is close instead.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        el.querySelectorAll<HTMLImageElement>("img[loading=lazy]").forEach((img) => (img.loading = "eager"));
        io.disconnect();
      },
      { rootMargin: "150% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={root}
      aria-labelledby="rewind-title"
      className={`keep-dark relative bg-ink text-ivory ${pinned ? "h-svh overflow-hidden" : "overflow-x-auto py-16 no-scrollbar"}`}
    >
      <div ref={track} className={`flex w-max items-stretch ${pinned ? "h-full will-change-transform" : "snap-x"}`}>
        {/* Title panel */}
        <div className="flex w-[88vw] shrink-0 snap-start flex-col justify-center px-5 md:w-[62vw] md:px-16">
          <p className="label-mono text-tangerine">Rewind: photos by year</p>
          <h2 id="rewind-title" className="mt-4 font-display text-[clamp(2.6rem,min(9vw,15vh),7.5rem)] font-extrabold leading-[0.84] tracking-[-0.045em]">
            Keep scrolling.
            <br />
            <span className="serif-accent text-[0.92em] text-ivory/70">We are going back.</span>
          </h2>
          <p className="mt-6 max-w-md text-lg text-ivory/70">
            {total} moments from the Network&rsquo;s own photographs, year by year.
            {pinned ? " Keep scrolling down to travel through them." : " Swipe sideways to travel through them."}
          </p>
          <Link href="/gallery" className="btn btn-paper mt-6 h-12 self-start px-6 text-base">
            See all the photos <Icon name="arrow" className="h-4 w-4" />
          </Link>
        </div>

        {years.map((y) => (
          <div key={y.year} className="relative flex shrink-0 snap-start items-center gap-7 px-6 md:gap-10 md:px-14">
            {/* The year, as a huge outline behind its photographs. */}
            <p
              aria-hidden="true"
              className="rw-year pointer-events-none absolute will-change-transform left-0 top-1/2 -translate-y-1/2 select-none font-display text-[46vh] font-extrabold leading-none tracking-[-0.06em] text-transparent [-webkit-text-stroke:1.5px_rgb(255_255_255/0.2)] md:text-[62vh]"
            >
              {y.year}
            </p>
            <div className="relative w-40 shrink-0 md:w-56">
              <h3 className="font-display text-6xl font-extrabold leading-none md:text-8xl">{y.year}</h3>
              <p className="label-mono mt-3 text-ivory/70">{y.count} moments pinned</p>
            </div>
            {y.photos.map((p, i) => (
              <div key={p.code} data-depth={DEPTHS[i % DEPTHS.length]} className="relative shrink-0 will-change-transform" style={{ top: DROPS[i % DROPS.length] }}>
                <Link
                  href="/noticeboard"
                  aria-label={`A moment from ${y.year}. Open The Wall.`}
                  className="pinned block w-[52vw] max-w-[17rem] rounded-print bg-white p-2.5 pb-9 shadow-[0_26px_40px_-18px_rgb(0_0_0/0.8)] md:w-[min(19vw,34vh)] md:max-w-[19rem]"
                  style={{ ["--tilt" as string]: `${TILTS[i % TILTS.length]}deg` }}
                >
                  <span className="tape" aria-hidden="true" />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img {...pic(p.src, "(min-width: 768px) 19vw, 52vw")} alt={`A photo from the Network, ${p.stamp}`} loading="lazy" decoding="async" style={{ aspectRatio: String(p.ratio) }} className="block h-auto w-full" />
                  <span className="label-mono absolute bottom-2.5 left-3 text-ink/70">{p.stamp}</span>
                </Link>
              </div>
            ))}
          </div>
        ))}

        {/* End panel */}
        <div className="flex w-[88vw] shrink-0 snap-start flex-col justify-center px-5 md:w-[54vw] md:px-16">
          <p className="hand text-[2.2rem] leading-none text-tangerine">and that is only the start</p>
          <h3 className="mt-4 font-display text-[clamp(2.4rem,6vw,5rem)] font-extrabold leading-[0.9] tracking-[-0.04em]">
            Every one of these is pinned to The Wall.
          </h3>
          <Link href="/noticeboard" className="btn btn-paper mt-8 h-12 self-start px-6 text-base">
            Walk up to the wall <Icon name="arrow" className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {pinned && (
        <div className="absolute inset-x-6 bottom-6 h-[3px] bg-ivory/15 md:inset-x-16" aria-hidden="true">
          <div className="rw-progress h-full origin-left scale-x-0 bg-tangerine" />
        </div>
      )}
    </section>
  );
}
