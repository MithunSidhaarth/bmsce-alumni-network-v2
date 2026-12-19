import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { createClient } from "@/lib/supabase/server";
import { profileRows } from "@/lib/profileRows";
import { safeNextPath } from "@/lib/nav";
import { onboardingPath } from "@/lib/onboarding";
import { getVerificationState, isCheckinDestination, verifyPath } from "@/lib/verification";
import VerifyChoice from "./VerifyChoice";

export const metadata: Metadata = {
  title: "Verify you're from BMSCE: BMSCE Alumni Network",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

// The verification step, right after the signup profile: link LinkedIn or
// upload one supporting document. Either completes it; an admin approves.
export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; linkedin_error?: string }>;
}) {
  const { next: nextParam, linkedin_error } = await searchParams;
  const safe = safeNextPath(nextParam);
  const next = safe.startsWith("/onboarding") ? "/" : safe;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(verifyPath(next))}`);

  // rejection_reason / banned_at are masked on the base table since 0056, so
  // read the member's own row through profile_rows() rather than .from("profiles").
  const { data: profile } = await profileRows(supabase)
    .eq("id", user.id)
    .select("full_name, onboarded, banned_at, verification_status, rejection_reason")
    .maybeSingle<{ full_name: string | null; onboarded: boolean | null; banned_at: string | null; verification_status: string; rejection_reason: string | null }>();

  if (profile?.banned_at) redirect("/banned");
  // The profile comes first; the wizard sends them back here when done.
  if (!profile?.onboarded) redirect(onboardingPath(null, next));
  if (profile.verification_status === "verified") redirect(next);

  const state = await getVerificationState(supabase, user);
  const provider = typeof user.app_metadata?.provider === "string" ? user.app_metadata.provider : "email";

  return (
    <>
      <Nav />
      <main>
        <section className="relative">
          <div className="mx-auto max-w-[1080px] px-5 pb-24 pt-10 md:px-8 md:pt-16">
            <VerifyChoice
              userId={user.id}
              firstName={profile.full_name?.trim().split(/\s+/)[0] ?? null}
              next={next}
              initial={isCheckinDestination(next) ? { ...state, required: false } : state}
              signedInWithLinkedIn={provider === "linkedin_oidc"}
              linkedinError={linkedin_error ? linkedin_error.slice(0, 200) : null}
              rejectionReason={profile.verification_status === "rejected" ? (profile.rejection_reason ?? null) : null}
            />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
