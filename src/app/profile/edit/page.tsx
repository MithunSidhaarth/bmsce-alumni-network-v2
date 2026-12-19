import DeviceSetup from "@/components/v2/DeviceSetup";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import OnboardingForm from "@/app/onboarding/OnboardingForm";
import ProfileSettings from "@/components/v2/ProfileSettings";
import SaveGroup from "@/components/v2/SaveGroup";
import DigestToggle from "@/components/v2/DigestToggle";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_COLUMNS, type Profile, type EducationEntry } from "@/lib/types";
import { profileRows } from "@/lib/profileRows";

export const metadata: Metadata = {
  title: "Edit profile: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

export default async function EditProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/profile/edit");

  const { data: profile } = await profileRows(supabase)
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .single<Profile>();

  const { data: contact } = await supabase
    .from("member_contacts")
    .select("personal_email")
    .eq("member_id", user.id)
    .maybeSingle();

  const { data: education } = await supabase
    .from("education_entries")
    .select("*")
    .eq("profile_id", user.id)
    .order("year", { ascending: false })
    .returns<EducationEntry[]>();

  const { data: digestOn } = await supabase.rpc("digest_mine");

  return (
    <>
      <Nav />
      <main>
        <section id="top">
          <div className="mx-auto max-w-2xl px-6 pb-24 pt-16 md:pt-24">
            <Eyebrow>My profile</Eyebrow>
            <h1 className="slash mt-6 font-display text-[clamp(2.25rem,6vw,3.5rem)] leading-[1.02] tracking-tight text-ink">
              Edit your profile.
            </h1>
            <p className="mt-5 max-w-xl font-sans text-base leading-relaxed text-ink/70">
              Change anything below, then press <strong className="font-semibold text-ink">Save changes</strong> at the
              bottom. Your skills and privacy choices are saved with the rest.
            </p>
            <SaveGroup formId="edit-profile-form" doneHref="/profile">
            <div className="mt-10">
              <OnboardingForm
                userId={user.id}
                initial={profile}
                initialPersonalEmail={
                  (contact?.personal_email as string) ?? ""
                }
                email={user.email ?? ""}
                initialEducation={education ?? []}
                redirectTo="/profile"
                mode="edit"
              />
            </div>
            {profile && (
              <ProfileSettings
                userId={user.id}
                skills={profile.skills ?? []}
                interests={profile.interests ?? []}
                privacy={{
                  dm: profile.privacy?.dm ?? "members",
                  show_work: profile.privacy?.show_work ?? true,
                  show_industry: profile.privacy?.show_industry ?? true,
                  show_location: profile.privacy?.show_location ?? true,
                  show_linkedin: profile.privacy?.show_linkedin ?? false,
                  show_online: profile.privacy?.show_online ?? true,
                }}
                usn={profile.usn ?? null}
                degree={profile.degree ?? null}
                isStudent={profile.user_type === "student"}
                identityLocked={profile.onboarded && profile.verification_status === "verified" && profile.role !== "admin"}
              />
            )}
            </SaveGroup>
            <DigestToggle initialOn={digestOn === true} />
            <div className="mt-8">
              <DeviceSetup />
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
