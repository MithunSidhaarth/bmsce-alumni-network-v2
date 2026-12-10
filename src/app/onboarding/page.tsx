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

export const metadata: Metadata = {
  title: "Your profile: BMSCE Alumni Network",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ as?: string }>;
}) {
  const { as } = await searchParams;
  // Strict whitelist — this travels through a server-controlled redirect
  // (the /auth/callback route), not client storage, but re-validate anyway
  // since it's still attacker-visible/editable query string input.
  const requestedType = as === "student" || as === "alumni" ? as : null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .single<Profile>();

  // Finished profiles go home; skipped ones can come back and finish.
  if (profile?.onboarded && profile.profile_completed_at) redirect("/");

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
