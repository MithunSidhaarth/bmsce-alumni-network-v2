"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "./v2/ThemeToggle";
import { Logo } from "./v2/Brand";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthProvider";
import { useSiteFlags } from "./SiteFlags";
import AuthMenu from "./AuthMenu";

// The public header. Signed-in members get the app shell (AppChrome) from the
// root layout instead, so this renders nothing for them.
//
// Brand Guidelines, p. 26: the logo sits top left and links home. That is
// the header on a wide screen. Where the full logo will not fit (a phone, or
// the slim bar that follows a wide page down once the header has scrolled
// away) the gear mark stands in, with the full name beside it (pp. 10, 11).
const LINKS = [
  { label: "About", href: "/about" },
  { label: "Chapters", href: "/chapters" },
  { label: "Events", href: "/events" },
  { label: "Blog", href: "/blog" },
  { label: "Gallery", href: "/gallery" },
];

export default function Nav() {
  const { inApp, signedIn } = useAuth();
  const { blogEnabled } = useSiteFlags();
  const links = blogEnabled ? LINKS : LINKS.filter((l) => l.href !== "/blog");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [past, setPast] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
      setPast(window.scrollY > 110);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        document.querySelector<HTMLButtonElement>('[aria-controls="public-menu"]')?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  if (inApp) return null;

  const bar = (slim: boolean) => (
    <div className="mx-auto flex min-h-16 max-w-7xl items-center gap-3 px-5 md:px-10 lg:gap-6">
      <Link href="/" className="flex min-h-11 items-center" aria-label="BMSCE Alumni Network home">
        {slim ? (
          <Logo height={40} clear={false} />
        ) : (
          <>
            <span className="hidden lg:block">
              <Logo className="-ml-[17px]" />
            </span>
            {/* Phones: the same logo, sized to the 64 px bar. */}
            <span className="lg:hidden">
              <Logo height={40} clear={false} />
            </span>
          </>
        )}
      </Link>

      {/* One "Main" landmark only: the slim bar's copy of the links is a plain group. */}
      <Links slim={slim} pathname={pathname} />


      <div className="ml-auto hidden items-center gap-2 lg:flex">
        <ThemeToggle className="flex h-11 w-11 items-center justify-center rounded-full text-ink/75 hover:bg-ink/[0.06] hover:text-ink" />
        {signedIn ? (
          <AuthMenu />
        ) : (
          <>
            <Link href="/login" className="btn btn-ghost btn-sm">
              Sign in
            </Link>
            <Link href="/join" className="btn btn-sm">
              Join the Network
            </Link>
          </>
        )}
      </div>

      {!slim && !signedIn && (
        <Link href="/login" className="btn btn-ghost btn-sm ml-auto lg:hidden">
          Sign in
        </Link>
      )}
      {!slim && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="public-menu"
          className={`${signedIn ? "ml-auto" : ""} flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-ink/20 lg:hidden`}
        >
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          <span aria-hidden="true" className="relative block h-3 w-5">
            <span className={`absolute left-0 top-0 h-[1.5px] w-full bg-ink transition-transform ${open ? "translate-y-[5px] rotate-45" : ""}`} />
            <span className={`absolute bottom-0 left-0 h-[1.5px] w-full bg-ink transition-transform ${open ? "-translate-y-[5px] -rotate-45" : ""}`} />
          </span>
        </button>
      )}
    </div>
  );

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b transition-[background-color,border-color] duration-200 lg:static lg:border-transparent lg:bg-transparent ${
          scrolled || open ? "border-ink/10 bg-ivory/92 backdrop-blur-md lg:backdrop-blur-none" : "border-transparent bg-transparent"
        }`}
      >
        {bar(false)}
      </header>
      {/* Wide screens: once the header has scrolled away, a slim bar follows the page. */}
      <div
        inert={!past}
        aria-hidden={!past}
        className={`fixed inset-x-0 top-0 z-40 hidden border-b border-ink/10 bg-ivory/92 backdrop-blur-md transition-transform duration-200 lg:block ${
          past ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        {bar(true)}
      </div>
      {open && (
        <div
          id="public-menu"
          className="fixed inset-x-0 bottom-0 top-16 z-40 overflow-y-auto bg-ivory px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-6 lg:hidden"
        >
          <nav aria-label="Menu" className="flex flex-col">
            {[...links, { label: "The Wall", href: "/noticeboard", note: "photos & notices" }].map((l, i) => (
              <Link
                key={l.href}
                href={l.href}
                style={{ animationDelay: `${i * 40}ms` }}
                className="flex items-baseline gap-3 border-b border-ink/10 py-4 font-display text-[2rem] font-bold leading-none tracking-tight motion-ok:animate-[var(--animate-rise)]"
              >
                {l.label}
                {"note" in l && <span className="font-sans text-base font-medium tracking-normal text-ink/75">{l.note}</span>}
              </Link>
            ))}
          </nav>
          <ThemeToggle
            label
            className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-ink/20 px-4 text-base font-medium [&>svg]:h-5 [&>svg]:w-5"
          />
          <div className="mt-8 flex flex-col gap-3">
            {signedIn ? (
              <AuthMenu variant="mobile" />
            ) : (
              <>
                <Link href="/join" className="btn">
                  Join the Network
                </Link>
                <Link href="/login" className="btn btn-ghost">
                  Sign in
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Links({ slim, pathname }: { slim: boolean; pathname: string }) {
  const { blogEnabled } = useSiteFlags();
  const links = blogEnabled ? LINKS : LINKS.filter((l) => l.href !== "/blog");
  const items = (
    <>
      {links.map((l) => {
        const active = pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
              active ? "bg-ink text-ivory" : "text-ink/75 hover:bg-ink/[0.07] hover:text-ink"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
      <Link
        href="/noticeboard"
        className="ml-1 inline-flex -rotate-2 items-center rounded-sm bg-red px-3 py-1.5 font-display text-sm font-bold text-white shadow-[2px_2px_0_var(--color-ink)] transition-transform hover:rotate-0"
      >
        The Wall<span className="hidden font-sans text-sm font-medium xl:inline">: photos &amp; notices</span>
      </Link>
    </>
  );
  // The slim bar repeats the links for convenience; only the header's set is
  // the "Main" landmark.
  return slim ? (
    <div className="ml-4 hidden items-center gap-1 lg:flex">{items}</div>
  ) : (
    <nav aria-label="Main" className="ml-4 hidden items-center gap-1 lg:flex">
      {items}
    </nav>
  );
}
