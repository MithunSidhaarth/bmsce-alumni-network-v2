"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Icon from "./v2/Icon";
import ThemeToggle from "./v2/ThemeToggle";
import { useAuth } from "./AuthProvider";
import { useSiteFlags } from "./SiteFlags";
import { chapters } from "@/data/chapters";

const COLUMNS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "The Network",
    links: [
      { label: "Alumni Network", href: "/directory" },
      { label: "Chapters", href: "/chapters" },
      { label: "Departments", href: "/departments" },
      { label: "Events", href: "/events" },
      { label: "Give back", href: "/give-back" },
    ],
  },
  {
    title: "Read and remember",
    links: [
      { label: "The Wall", href: "/noticeboard" },
      { label: "Blog & Insights", href: "/blog" },
      { label: "Gallery", href: "/gallery" },
    ],
  },
  {
    title: "About",
    links: [
      { label: "Our story", href: "/about" },
      { label: "FAQs", href: "/faqs" },
      { label: "Contact", href: "/about#contact" },
    ],
  },
];

// The network is on LinkedIn and Instagram only.
const SOCIALS = [
  { label: "LinkedIn", href: "https://www.linkedin.com/company/bmsce-an" },
  { label: "Instagram", href: "https://www.instagram.com/bmscealumni/" },
];

export default function Footer() {
  const { inApp } = useAuth();
  const { blogEnabled } = useSiteFlags();
  const columns = COLUMNS.map((col) => ({
    ...col,
    links: col.links.filter((l) => blogEnabled || l.href !== "/blog"),
  }));

  // Inside the app the shell already carries navigation, so the footer
  // shrinks to the legal line.
  if (inApp) {
    return (
      <footer className="border-t border-ink/10 px-5 py-6 md:px-8">
        <p className="label-mono flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center text-ink/70">
          <span>&copy; {new Date().getFullYear()} BMSCE Alumni Network</span>
          <span>Made with ❤️ from Basavanagudi</span>
          <Link href="/about" className="hover:text-ink">About</Link>
          <Link href="/faqs" className="hover:text-ink">FAQs</Link>
          <Link href="/privacy" className="hover:text-ink">Privacy</Link>
          <Link href="/terms" className="hover:text-ink">Terms</Link>
          <ThemeToggle label className="inline-flex min-h-11 items-center gap-1.5 hover:text-ink [&>svg]:h-4 [&>svg]:w-4" />
        </p>
      </footer>
    );
  }

  return (
    <footer
      className="sig relative overflow-hidden bg-brand-ink text-ivory"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      <span className="foot-glow" aria-hidden="true" />

      {/* Where the network lives, drifting past. Hover to pause. */}
      <div className="marquee border-b border-ivory/15 py-5" aria-hidden="true">
        {[0, 1].map((n) => (
          <div key={n} className="marquee-track">
            {CITIES.map((c) => (
              <span key={c} className="flex items-center gap-10 whitespace-nowrap font-display text-2xl text-ivory/80 md:text-3xl">
                {c}
                <span className="text-base text-ivory/40">✦</span>
              </span>
            ))}
          </div>
        ))}
      </div>

      <div className="relative mx-auto max-w-7xl px-5 pb-20 pt-14 md:px-10 md:pt-20">
        <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="mt-5 max-w-[14ch] font-display text-[clamp(2.4rem,6vw,4.25rem)] font-extrabold leading-[0.92] tracking-tight">
              Once BMSCE. <span className="serif-accent text-lime">Always</span> BMSCE.
            </p>
            <CampusClock />
          </div>

          <div className="flex flex-wrap gap-x-10 gap-y-10 lg:justify-end">
            {columns.map((col) => (
              <div key={col.title} className="min-w-[9rem]">
                <h2 className="label-mono text-ivory/70">{col.title}</h2>
                <ul className="mt-2 flex flex-col">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="foot-link text-[0.9375rem]">
                        {l.label}
                        <Icon name="arrow" className="foot-arrow h-3.5 w-3.5" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-16 flex flex-col gap-4 border-t border-ivory/15 pt-7 text-sm text-ivory/70 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <p>&copy; {new Date().getFullYear()} BMSCE Alumni Network. All rights reserved.</p>
            <p className="text-ivory/60">Made with ❤️ from Basavanagudi.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5">
            {SOCIALS.map((s) => (
              <a key={s.label} href={s.href} target="_blank" rel="noreferrer" className="foot-link">
                {s.label}
              </a>
            ))}
            <Link href="/privacy" className="foot-link">Privacy</Link>
            <Link href="/terms" className="foot-link">Terms</Link>
            <ThemeToggle label className="inline-flex min-h-11 min-w-11 items-center gap-1.5 hover:text-lime [&>svg]:h-4 [&>svg]:w-4" />
          </div>
        </div>
      </div>
    </footer>
  );
}

// The chapters, for the drifting band: the same list as the Chapters page.
const CITIES = chapters.map((c) => c.name);

// The time on campus, in the college's own words. Rendered after mount so the
// server and the browser never disagree about the minute.
function CampusClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const t0 = setTimeout(() => setNow(new Date()), 0);
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => {
      clearTimeout(t0);
      clearInterval(t);
    };
  }, []);
  const time = now?.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  const hour = now ? Number(now.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) : 12;
  const mood = hour < 5 ? "Lights out in the hostels" : hour < 9 ? "First bell soon" : hour < 13 ? "Classes are on" : hour < 17 ? "Labs are humming" : hour < 21 ? "Canteen chai time" : "Late-night project crunch";
  return (
    <p className="mt-8 inline-flex min-h-6 items-center gap-2.5 font-sans text-sm text-ivory/80">
      <span className="pulse-dot" aria-hidden="true" />
      {time ? (
        <span>
          {time} on campus · {mood}
        </span>
      ) : (
        <span>&nbsp;</span>
      )}
    </p>
  );
}
