"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

type Item = { href: string; label: string };
type Group = { title: string; items: Item[] };

const GROUPS: Group[] = [
  {
    title: "Overview",
    items: [
      { href: "/admin", label: "Analytics" },
      { href: "/admin/activity", label: "Activity" },
    ],
  },
  {
    title: "People",
    items: [
      { href: "/admin/review", label: "Verification queue" },
      { href: "/admin/members", label: "Members" },
      { href: "/admin/lifecycle", label: "Student to alumni" },
      { href: "/admin/chapters", label: "Chapters" },
    ],
  },
  {
    title: "Content",
    items: [
      { href: "/admin/moderation", label: "Posts and replies" },
      { href: "/admin/reports", label: "Reports" },
      { href: "/admin/noticeboard", label: "The Wall" },
      { href: "/admin/instagram", label: "Instagram" },
      { href: "/admin/social", label: "Instagram posts by hand" },
      { href: "/admin/blog", label: "Blog & Insights" },
      { href: "/admin/digests", label: "Email digests" },
    ],
  },
  {
    title: "Site",
    items: [
      { href: "/admin/events", label: "Events" },
      { href: "/admin/gallery", label: "Gallery" },
      { href: "/admin/happening", label: "Campus updates" },
      { href: "/admin/newsletters", label: "PDF archive" },
      { href: "/admin/volunteers", label: "Volunteers" },
      { href: "/admin/support", label: "Support offers" },
      { href: "/admin/settings", label: "Settings" },
    ],
  },
];

// Verifiers (0062) get the two things they may use.
const VERIFIER_GROUPS: Group[] = [
  {
    title: "Verifier",
    items: [
      { href: "/admin/review", label: "Verification queue" },
      { href: "/admin/attendance", label: "Event attendance" },
    ],
  },
];

export default function AdminSidebar({
  adminName,
  badges,
  verifierOnly = false,
}: {
  adminName: string | null;
  badges: Record<string, number>;
  verifierOnly?: boolean;
}) {
  const pathname = usePathname() ?? "";
  const groups = verifierOnly ? VERIFIER_GROUPS : GROUPS;
  const isActive = (href: string) =>
    href === "/admin"
      ? pathname === "/admin"
      : href === "/admin/attendance"
      ? pathname === href || /^\/admin\/events\/[^/]+\/attendance/.test(pathname)
      : pathname === href || pathname.startsWith(`${href}/`);
  const current = groups.flatMap((g) => g.items).find((i) => isActive(i.href));
  const totalBadges = Object.values(badges).reduce((a, b) => a + b, 0);

  // The phone menu closes itself after a link is followed.
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);

  const list = (compact: boolean) =>
    groups.map((group) => (
      <div key={group.title} className="flex flex-col gap-0.5">
        <p className={`label-mono mb-1 text-ink/70 ${compact ? "mt-3 first:mt-0" : ""}`}>{group.title}</p>
        {group.items.map((item) => {
          const active = isActive(item.href);
          const badge = badges[item.href] ?? 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center justify-between gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                active ? "bg-ink text-ivory" : "text-ink/75 hover:bg-ink/[0.06] hover:text-ink"
              }`}
            >
              {item.label}
              {badge > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red px-1.5 font-mono text-xs font-bold text-white">
                  <span className="sr-only">, </span>
                  {badge > 999 ? "999+" : badge}
                  <span className="sr-only"> waiting</span>
                </span>
              )}
            </Link>
          );
        })}
      </div>
    ));

  return (
    <aside className="min-w-0 md:sticky md:top-[calc(var(--topbar)+1.5rem)] md:max-h-[calc(100vh-var(--topbar)-3rem)] md:self-start md:overflow-y-auto no-scrollbar">
      {/* Phones: one disclosure instead of a long row of links. Works without JS. */}
      <details ref={menu} className="group rounded-md border border-ink/15 bg-paper md:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">
            <span className="label-mono mr-2 text-ink/70">{verifierOnly ? "Verifier" : "Admin"}</span>
            {current?.label ?? "Menu"}
          </span>
          <span className="flex items-center gap-2">
            {totalBadges > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red px-1.5 font-mono text-xs font-bold text-white">
                {totalBadges > 999 ? "999+" : totalBadges}
                <span className="sr-only"> waiting</span>
              </span>
            )}
            <span aria-hidden="true" className="transition-transform group-open:rotate-180">
              ▾
            </span>
          </span>
        </summary>
        <nav aria-label="Admin sections" className="border-t border-ink/10 px-2 pb-3 pt-2">
          {list(true)}
        </nav>
      </details>

      {/* Tablets and up: the full sidebar. */}
      <div className="hidden md:block">
        <p className="label-mono text-ink/70">{verifierOnly ? "Verifier" : "Admin console"}</p>
        <p className="mb-5 mt-1 truncate font-display text-lg font-bold">{adminName ?? "Admin"}</p>
        <nav aria-label="Admin sections" className="flex flex-col gap-5">
          {list(false)}
        </nav>
      </div>
    </aside>
  );
}
