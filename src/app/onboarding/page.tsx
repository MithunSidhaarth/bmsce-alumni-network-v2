import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import type { User } from "@supabase/supabase-js";
import ProfileWizard, { type Prefill } from "./ProfileWizard";
import { createClient } from "@/lib/supabase/server";
import { COUNTRIES } from "@/lib/constants";
import { isAllowedPhotoUrl } from "@/lib/url";
import { PROFILE_COLUMNS, type Profile } from "@/lib/types";
import { safeNextPath } from "@/lib/nav";
import { getVerificationState, isCheckinDestination, verifyPath } from "@/lib/verification";
import { profileRows } from "@/lib/profileRows";
import QuickProfile from "./QuickProfile";
import { checkinEventTitle } from "@/lib/eventRedirect";

export const metadata: Metadata = {
  title: "Your profile: BMSCE Alumni Network",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string; next?: string; full?: string }>;
}) {
  const { as, next: nextParam, full } = await searchParams;
  // Where the member was going before onboarding (e.g. an event's check-in).
  // Re-validated here and kept through every step of the wizard.
  const safe = safeNextPath(nextParam);
  const next = safe.startsWith("/onboarding") ? "/" : safe;
  // Strict whitelist — this travels through a server-controlled redirect
  // (the /auth/callback route), not client storage, but re-validate anyway
  // since it's still attacker-visible/editable query string input.
  const requestedType = as === "student" || as === "alumni" ? as : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect(next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");

  const { data: profile } = await profileRows(supabase)
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .single<Profile>();

  // The verification step (LinkedIn or a document) comes right after the
  // profile, for anyone not verified yet. See src/lib/verification.ts.
  const verification = await getVerificationState(supabase, user);

  // Finished profiles go on (through the verification step if it is still
  // required); skipped ones can come back and finish.
  if (profile?.onboarded && profile.profile_completed_at) {
    redirect(!verification.done && verification.required && !isCheckinDestination(next) ? verifyPath(next) : next);
  }

  // Signing up at the gate to check in: only name, year and branch now.
  if (!profile?.onboarded && full !== "1" && isCheckinDestination(next)) {
    const pre = prefillFrom(user);
    const fullParams = new URLSearchParams({ full: "1", next });
    if (requestedType) fullParams.set("as", requestedType);
    return (
      <>
        <Nav />
        <main>
          <section id="top">
            <div className="mx-auto max-w-[1080px] px-5 pb-24 pt-12 md:px-8 md:pt-20">
              <QuickProfile
                userId={user.id}
                initialName={profile?.full_name ?? pre.name ?? ""}
                initialYear={profile?.graduation_year ?? null}
                initialBranch={profile?.branch ?? null}
                photo={profile?.photo_url ?? pre.photo}
                requestedUserType={requestedType}
                next={next}
                eventTitle={await checkinEventTitle(next)}
                fullHref={`/onboarding?${fullParams.toString()}`}
              />
            </div>
          </section>
        </main>
        <Footer />
      </>
    );
  }

  const { data: contact } = await supabase
    .from("member_contacts")
    .select("personal_email")
    .eq("member_id", user.id)
    .maybeSingle();

  return (
    <>
      <Nav />
      <main>
        <section id="top" className="relative overflow-hidden">
          <div className="mx-auto max-w-[1080px] px-5 pb-24 pt-12 md:px-8 md:pt-20">
            <ProfileWizard
              userId={user.id}
              email={user.email ?? ""}
              initial={profile}
              initialPersonalEmail={(contact?.personal_email as string) ?? ""}
              prefill={prefillFrom(user)}
              requestedUserType={requestedType}
              next={next}
              verifyNext={!verification.done && !isCheckinDestination(next)}
            />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

// What the sign-in provider shared. Google and LinkedIn both give a name and a
// picture; LinkedIn also gives a locale, which carries a country. LinkedIn's
// sign-in does not share education or work history.
function prefillFrom(user: User): Prefill {
  const m = (user.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const photo = str(m.avatar_url) ?? str(m.picture);
  let region: string | null = null;
  const locale = m.locale;
  if (typeof locale === "string") region = locale.split(/[-_]/)[1] ?? null;
  else if (locale && typeof locale === "object") region = str((locale as { country?: unknown }).country);
  let country: string | null = null;
  if (region && /^[A-Za-z]{2}$/.test(region)) {
    try {
      const name = new Intl.DisplayNames(["en"], { type: "region" }).of(region.toUpperCase()) ?? null;
      country = name && COUNTRIES.includes(name) ? name : null;
    } catch {
      country = null;
    }
  }
  return {
    provider: str(user.app_metadata?.provider) ?? "email",
    name: str(m.full_name) ?? str(m.name) ?? ([str(m.given_name), str(m.family_name)].filter(Boolean).join(" ") || null),
    // Only hosts the database accepts for photo_url (see isAllowedPhotoUrl).
    photo: photo && isAllowedPhotoUrl(photo) ? photo : null,
    country,
  };
}
