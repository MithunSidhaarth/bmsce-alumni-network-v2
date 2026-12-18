import Link from "next/link";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import Icon from "./Icon";
import { getVerificationState, VERIFY_PATH } from "@/lib/verification";

/**
 * Home page reminder for a member who has not done the verification step
 * (LinkedIn or a document), e.g. because admins made it optional for a busy
 * day. Not dismissible: approval waits on it. A .sheet keeps daytime colours
 * in the night theme.
 */
export default async function VerifyNudge({ supabase, user }: { supabase: SupabaseClient; user: User }) {
  const state = await getVerificationState(supabase, user).catch(() => null);
  if (!state || state.done) return null;
  return (
    <div className="mx-auto max-w-[1180px] px-4 pt-6 md:px-8">
      <Link
        href={VERIFY_PATH}
        className="sheet group flex flex-wrap items-center gap-4 px-5 py-4 transition-transform duration-300 hover:-translate-y-0.5 sm:flex-nowrap sm:px-6"
      >
        <span
          aria-hidden="true"
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-white"
          style={{ background: "#016ed2" }}
        >
          <Icon name="shield" className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg leading-tight text-ink">Show us you&rsquo;re from BMSCE</span>
          <span className="mt-0.5 block text-sm text-ink/80">
            Link LinkedIn or upload your college ID. It takes a minute, and an admin approves you once it&rsquo;s in.
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline underline-offset-4">
          Verify now
          <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
        </span>
      </Link>
    </div>
  );
}
