import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import AccountManagement from "./AccountManagement";
import { createClient } from "@/lib/supabase/server";
import { safeUrl } from "@/lib/url";
import type { Profile, EducationEntry } from "@/lib/types";
import LinkedInBadge from "@/components/LinkedInBadge";
import VerifyLinkedIn from "./VerifyLinkedIn";
import IdCard from "@/components/v2/IdCard";
import { deptLine, idLines, classOf } from "@/lib/dept";
import ProofUploader from "@/components/v2/ProofUploader";
import SignInMethods from "./SignInMethods";

export const metadata: Metadata = {
  title: "My profile: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login?next=/profile");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single<Profile>();

  if (!profile || !profile.onboarded) redirect("/onboarding");

  const { data: education } = await supabase
    .from("education_entries")
    .select("*")
    .eq("profile_id", user.id)
    .order("year", { ascending: false })
    .returns<EducationEntry[]>();
  const eduList = education ?? [];
  const { data: memberships } = await supabase
    .from("chapter_members")
    .select("chapter:chapters(name)")
    .eq("profile_id", user.id)
    .eq("status", "active");
  const chapterNames = (memberships ?? [])
    .map((m) => (Array.isArray(m.chapter) ? m.chapter[0]?.name : (m.chapter as { name: string } | null)?.name))
    .filter((n): n is string => Boolean(n));

  const isStudent = profile.user_type === "student";
  const detail = [profile.job_title, profile.company].filter(Boolean).join(", ");
  const meta = [
    classOf(profile),
    // The branch is already in "BE ECE '04"; it is listed on its own only without a degree.
    profile.degree ? null : profile.branch,
    profile.current_city,
  ]
    .filter(Boolean)
    .join(" · ");

  const banner = statusBanner(profile);
  // Members without a college address send proof for the admin team here.
  const needsProof =
    profile.verification_status !== "verified" &&
    !(user.email ?? "").toLowerCase().endsWith("@bmsce.ac.in");
  // LinkedIn linked (signed in with it, or linked later): one of the two ways
  // to do the verification step.
  const linkedinLinked = (user.identities ?? []).some((i) => i.provider === "linkedin_oidc");

  return (
    <>
      <Nav />
      <main>
        <section id="top">
          <div className="mx-auto max-w-3xl px-6 pb-24 pt-16 md:px-10 md:pt-24">
            <div className="flex items-center justify-between">
              <Eyebrow>My profile</Eyebrow>
              <Link
                href="/profile/edit"
                className="font-sans text-sm font-semibold text-oxblood underline decoration-accent underline-offset-4 hover:text-maroon"
              >
                Edit
              </Link>
            </div>

            {banner && (
              <div
                className={`mt-6 rounded-sm border px-5 py-4 ${banner.className}`}
              >
                <p className="font-sans text-sm leading-relaxed">
                  {banner.text}
                </p>
              </div>
            )}

            {needsProof && (
              <section aria-labelledby="proof-h" className="sheet mt-6 px-5 py-6 sm:px-7">
                <p className="label-mono text-accent">Verification</p>
                <h2 id="proof-h" className="mt-2 font-display text-2xl leading-tight text-ink">
                  Show us you&rsquo;re from BMSCE.
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-ink/80">
                  {linkedinLinked
                    ? "Your LinkedIn is linked, so an admin can approve you. A document as well is optional."
                    : "Link your LinkedIn, or upload one document: your college ID or alumni card, a degree certificate or a marks card. An admin checks it, then approves you."}
                </p>
                {!linkedinLinked && <VerifyLinkedIn next="/profile" />}
                <div className="mt-6">
                  <ProofUploader userId={user.id} compact />
                </div>
              </section>
            )}

            {/* Your college ID card, as it was printed. It turns over. */}
            <div className="mt-10 grid gap-8 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
              <IdCard
                data={{
                  name: profile.full_name || "BMSCE member",
                  photo: profile.photo_url,
                  dept: deptLine(profile.branch),
                  ...idLines(profile),
                  back: {
                    kind: isStudent ? "Student" : profile.graduation_year ? `Alumni, class of ${profile.graduation_year}` : "Alumni",
                    verified: profile.verification_status === "verified",
                    since: new Date(profile.created_at).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", month: "long", year: "numeric" }),
                    role: [profile.job_title, profile.company].filter(Boolean).join(" at ") || null,
                    place: [profile.current_city, profile.country].filter(Boolean).join(", ") || null,
                    chapters: chapterNames,
                  },
                }}
              />
              <div>
                <h1 className="font-display text-[clamp(2rem,6vw,3rem)] leading-[1.02] text-ink">
                  {profile.full_name || "Your name"}
                </h1>
                {detail && <p className="mt-2 text-ink/70">{detail}</p>}
                <div className="mt-5 flex flex-wrap gap-2">
                  <Link href="/profile/edit" className="btn btn-sm">
                    Edit profile
                  </Link>
                  <a href="/profile/card" download="bms-id-card.png" className="btn btn-ghost btn-sm">
                    Save my ID card
                  </a>
                  <Link href={`/directory/${profile.id}?as=member`} className="btn btn-ghost btn-sm">
                    See it as others do
                  </Link>
                </div>
                {!profile.usn && (
                  <p className="mt-4 max-w-sm text-sm text-ink/70">
                    Add your college ID number in{" "}
                    <Link href="/profile/edit" className="font-semibold text-forest underline underline-offset-2">
                      settings
                    </Link>{" "}
                    and it is printed on the card, with its barcode.
                  </p>
                )}
              </div>
            </div>

            <dl className="mt-10 grid grid-cols-1 gap-x-10 gap-y-6 border-t border-gold/25 pt-8 sm:grid-cols-2">
              <Row label={isStudent ? "Student" : "Alum"} value={meta} />
              <Row label="Industry" value={profile.industry} />
              <Row label="LinkedIn" value={profile.linkedin_url} isLink />
              <Row
                label={isStudent ? "Looking for" : "About"}
                value={profile.bio}
                full
              />
            </dl>

            {profile.linkedin_verified ? (
              <div className="mt-6">
                <LinkedInBadge />
              </div>
            ) : linkedinLinked ? (
              <p className="mt-6 font-sans text-sm text-ink/80">LinkedIn account linked.</p>
            ) : needsProof ? null : (
              <VerifyLinkedIn next="/profile" />
            )}

            {eduList.length > 0 && (
              <div className="mt-8 border-t border-gold/25 pt-8">
                <h2 className="font-sans text-sm font-semibold text-ink/75">
                  Higher education
                </h2>
                <ul className="mt-3 flex flex-col gap-2">
                  {eduList.map((e) => (
                    <li key={e.id} className="font-sans text-sm text-ink/80">
                      <span className="font-medium text-ink">{e.degree}</span>
                      {e.institution ? `, ${e.institution}` : ""}
                      {e.year ? (
                        <span className="text-ink/70"> · {e.year}</span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <SignInMethods
              email={user.email ?? ""}
              identities={(user.identities ?? []).map((i) => ({
                provider: i.provider,
                email: typeof i.identity_data?.email === "string" ? (i.identity_data.email as string) : null,
              }))}
            />

            <AccountManagement userId={profile.id} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}

function Row({
  label,
  value,
  isLink,
  full,
}: {
  label: string;
  value: string | null;
  isLink?: boolean;
  full?: boolean;
}) {
  if (!value) return null;
  const href = isLink ? safeUrl(value) : null;
  return (
    <div className={full ? "sm:col-span-2" : ""}>
      <dt className="font-sans text-sm font-semibold text-ink/75">
        {label}
      </dt>
      <dd className="mt-1.5 font-sans text-sm leading-relaxed text-ink/80">
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-oxblood underline decoration-accent underline-offset-2"
          >
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

function statusBanner(profile: Profile) {
  // A decision on the account comes first, for students as well.
  if (profile.verification_status === "rejected") {
    const reason = profile.rejection_reason?.trim().replace(/[.!\s]+$/, "");
    return {
      className: "border-oxblood/30 bg-paper text-oxblood",
      text: reason
        ? `Your profile wasn't approved: ${reason}. Upload another document below, or update your details, and it will be reviewed again.`
        : "Your profile wasn't approved. Upload another document below, or update your details, and it will be reviewed again.",
    };
  }
  if (profile.user_type === "student") {
    return {
      className: "border-gold/40 bg-gold/10 text-ink/75",
      text: profile.passing_out_date
        ? `You're set up as a current BMSCE student. After your passing-out date (${new Date(`${profile.passing_out_date}T00:00:00+05:30`).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" })}) your account becomes an alumni account automatically.`
        : "You're set up as a current BMSCE student. Add your passing-out date and your account will become an alumni account automatically when the time comes.",
    };
  }
  switch (profile.verification_status) {
    case "verified":
      return {
        className: "border-gold/40 bg-gold/10 text-ink/75",
        text: "You're verified: your profile appears in the alumni directory.",
      };
    case "rejected":
      return {
        className: "border-oxblood/30 bg-paper text-oxblood",
        text: profile.rejection_reason
          ? `Your profile wasn't approved: ${profile.rejection_reason}. Update your details and it'll be reviewed again.`
          : "Your profile wasn't approved. Update your details and it'll be reviewed again.",
      };
    default:
      return {
        className: "border-gold/40 bg-ivory-dim/60 text-ink/75",
        text: "Your profile is pending review. Once an admin verifies it, you'll appear in the directory.",
      };
  }
}
