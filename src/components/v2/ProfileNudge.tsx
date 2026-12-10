import Link from "next/link";
import Icon from "./Icon";

/**
 * Shown on the home page to a member who skipped the signup profile step.
 * A ring fills with how much of the profile is done; the card goes away once
 * they finish it.
 */
export default function ProfileNudge({ done, total, firstName }: { done: number; total: number; firstName: string | null }) {
  const pct = Math.round((done / total) * 100);
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-6 md:px-8">
      <Link
        href="/onboarding"
        className="sheet group relative flex items-center gap-5 px-5 py-4 transition-[transform,box-shadow] duration-300 ease-[var(--ease-settle)] hover:-translate-y-0.5 sm:px-6"
      >
        <span className="tape tape-left" aria-hidden="true" />
        <span className="relative grid h-14 w-14 shrink-0 place-items-center">
          <svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90" aria-hidden="true">
            <circle cx="26" cy="26" r={r} fill="none" stroke="var(--color-cloud)" strokeWidth="4" />
            <circle
              cx="26"
              cy="26"
              r={r}
              fill="none"
              stroke="var(--color-blue)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - pct / 100)}
              className="transition-[stroke-dashoffset] duration-700 ease-[var(--ease-settle)]"
            />
          </svg>
          <span className="text-xs font-bold tabular-nums">{pct}%</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg leading-tight">
            {firstName ? `${firstName}, finish your profile` : "Finish your profile"}
          </span>
          <span className="mt-0.5 block text-sm text-ink/70">
            Two minutes. Batchmates find you by year and branch, and complete profiles are reviewed faster.
          </span>
        </span>
        <span className="hidden items-center gap-1.5 text-sm font-semibold text-blue sm:inline-flex">
          Continue
          <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </span>
      </Link>
    </div>
  );
}
