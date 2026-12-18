"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { label: "Jobs", href: "/careers/jobs" },
  { label: "Internships", href: "/careers/internships" },
  { label: "Mentorship", href: "/careers/mentorship" },
];

export default function CareersTabs() {
  const pathname = usePathname();

  return (
    <nav aria-label="Careers sections" className="mt-8 flex flex-wrap gap-2">
      {TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link key={tab.href} href={tab.href} aria-current={active ? "page" : undefined} className="chip">
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
