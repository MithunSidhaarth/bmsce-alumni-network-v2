"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

// Verifiers may use the verification queue and view event attendance. Every
// admin-only page also checks on the server and the database refuses their
// writes; this keeps the rest of the console from rendering for them at all,
// including after a client-side navigation (layouts do not re-run on those).
export function verifierMayOpen(path: string): boolean {
  return (
    path === "/admin/review" ||
    path.startsWith("/admin/review/") ||
    path === "/admin/attendance" ||
    /^\/admin\/events\/[0-9a-f-]{36}\/attendance\/?$/i.test(path)
  );
}

export default function VerifierGate({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  if (verifierMayOpen(path)) return <>{children}</>;
  return (
    <div className="rounded-md border border-ink/15 bg-paper px-5 py-8 text-ink">
      <h1 className="font-display text-2xl font-bold">Admins only</h1>
      <p className="mt-2 max-w-prose text-sm text-ink/80">
        As a verifier you can review members waiting for verification and view event attendance.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/admin/review" className="btn btn-sm">Open the verification queue</Link>
        <Link href="/admin/attendance" className="btn btn-ghost btn-sm">Event attendance</Link>
      </div>
    </div>
  );
}
