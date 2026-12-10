"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { COUNTRIES, INDIA_STATES, INDUSTRIES } from "@/lib/constants";
import { deptLine, idLines } from "@/lib/dept";
import { normalizeLinkedInUrl, LINKEDIN_URL_MAX } from "@/lib/linkedin";
import { said } from "@/lib/fail";
import type { HeardFrom, Privacy, Profile, UserType } from "@/lib/types";
import IdCard from "@/components/v2/IdCard";
import Icon from "@/components/v2/Icon";
import Switch from "@/components/v2/Switch";
import ProofUploader from "@/components/v2/ProofUploader";
import { useTypeIn, useTypingPlaceholder } from "@/components/v2/Typewriter";

// ---------------------------------------------------------------------------
// The signup profile step. Five short screens, prefilled from the Google or
// LinkedIn sign-in, with the member's ID card updating beside them as they
// go. Skippable at any point: a skipped profile is still a working account,
// and the home page keeps offering to finish it.
// ---------------------------------------------------------------------------

export type Prefill = {
  /** "google", "linkedin_oidc" or "email". */
  provider: string;
  name: string | null;
  photo: string | null;
  /** Country name matched from the provider's locale, if any. */
  country: string | null;
};

const DEGREE_CHOICES: { value: string; label: string }[] = [
  { value: "BE", label: "B.E." },
  { value: "BArch", label: "B.Arch" },
  { value: "MTech", label: "M.Tech" },
  { value: "MBA", label: "MBA" },
  { value: "MCA", label: "MCA" },
  { value: "PhD", label: "PhD" },
  { value: "Other", label: "Other" },
];

// Short labels on the pills; the stored value is the full department name the
// rest of the site (ID card, directory filters) already uses.
const BRANCH_CHOICES: { value: string; label: string }[] = [
  { value: "Civil", label: "Civil" },
  { value: "Mechanical", label: "Mechanical" },
  { value: "Electrical & Electronics", label: "EEE" },
  { value: "Electronics & Communication (ECE)", label: "ECE" },
  { value: "Computer Science", label: "CSE" },
  { value: "Information Science", label: "ISE" },
  { value: "Industrial Engineering & Management", label: "IEM" },
  { value: "Chemical", label: "Chemical" },
  { value: "Biotechnology", label: "Biotechnology" },
  { value: "Aerospace", label: "Aerospace" },
  { value: "Artificial Intelligence & Machine Learning", label: "AI & ML" },
  { value: "Data Science", label: "Data Science" },
  { value: "Other", label: "Other" },
];

const HEARD_CHOICES: { value: HeardFrom; label: string }[] = [
  { value: "friend", label: "A friend or classmate" },
  { value: "whatsapp", label: "A WhatsApp group" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "instagram", label: "Instagram" },
  { value: "email", label: "Email from BMSCE or the alumni office" },
  { value: "event", label: "An alumni event or meetup" },
  { value: "faculty", label: "A faculty member or HOD" },
  { value: "other", label: "Other" },
];

const ALL_STEPS = [
  { key: "you", title: "You", heading: "First, the basics.", sub: "How you appear to everyone in the Network." },
  { key: "bmsce", title: "BMSCE", heading: "Your time at BMSCE.", sub: "Batchmates find each other by year, degree and branch." },
  { key: "now", title: "Now", heading: "Where life has taken you.", sub: "City is required. Work details are up to you." },
  { key: "extras", title: "Extras", heading: "A couple of finishing touches.", sub: "Both optional, both helpful." },
  { key: "verify", title: "Verify", heading: "Show us you\u2019re from BMSCE.", sub: "You signed up without a college email, so an admin checks one document before approving you." },
  { key: "show", title: "Visibility", heading: "Choose what members see.", sub: "You can change any of this later in Edit profile." },
] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AVATAR_MIME_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_AVATAR = 5 * 1024 * 1024;

type Errors = Partial<Record<string, string>>;

export default function ProfileWizard({
  userId,
  email,
  initial,
  initialPersonalEmail,
  prefill,
  requestedUserType,
}: {
  userId: string;
  email: string;
  initial: Profile | null;
  initialPersonalEmail: string;
  prefill: Prefill;
  requestedUserType: UserType | null;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const isCollegeEmail = email.trim().toLowerCase().endsWith("@bmsce.ac.in");
  const thisYear = new Date().getFullYear();
  // Members without a college address prove they studied at BMSCE.
  const needsProof = !isCollegeEmail && initial?.verification_status !== "verified";
  const STEPS = useMemo(() => ALL_STEPS.filter((x) => x.key !== "verify" || needsProof), [needsProof]);

  // ---- state, prefilled from the profile row, then the sign-in provider ---
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"next" | "back">("next");
  const [started, setStarted] = useState(false);

  const [fullName, setFullName] = useState(initial?.full_name ?? prefill.name ?? "");
  const [personalEmail, setPersonalEmail] = useState(initialPersonalEmail || (isCollegeEmail ? "" : email));
  const [photoUrl] = useState(initial?.photo_url ?? prefill.photo ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  // A profile that was already saved once (onboarded, e.g. "skip for now")
  // keeps its membership type: it only moves on the passing-out date or by
  // an admin, and the database rejects a change.
  const typeLocked = Boolean(initial?.onboarded);
  const [userType, setUserType] = useState<UserType>(
    typeLocked && initial ? initial.user_type : isCollegeEmail ? "student" : initial?.user_type ?? requestedUserType ?? "alumni"
  );
  // After verification, values already on the ID card are fixed; empty ones
  // can still be filled in. Locked values are never re-sent.
  const identityLocked = Boolean(initial?.onboarded) && initial?.verification_status === "verified" && initial?.role !== "admin";
  const lockedYear = identityLocked && initial?.graduation_year != null;
  const lockedDegree = identityLocked && Boolean(initial?.degree);
  const lockedBranch = identityLocked && Boolean(initial?.branch);
  const lockedPassingOut = Boolean(initial?.onboarded) && Boolean(initial?.passing_out_date) && initial?.role !== "admin";
  const [gradYear, setGradYear] = useState(initial?.graduation_year ? String(initial.graduation_year) : "");
  const [degree, setDegree] = useState(initial?.degree ?? "");
  const knownBranch = BRANCH_CHOICES.some((b) => b.value === initial?.branch);
  const [branch, setBranch] = useState(knownBranch ? initial!.branch! : initial?.branch ? "Other" : "");
  const [branchOther, setBranchOther] = useState(knownBranch ? "" : initial?.branch ?? "");
  const [passingOut, setPassingOut] = useState(initial?.passing_out_date ?? "");

  const [city, setCity] = useState(initial?.current_city ?? "");
  const [country, setCountry] = useState(initial?.country ?? prefill.country ?? "India");
  const [stateField, setStateField] = useState(initial?.state ?? "");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [jobTitle, setJobTitle] = useState(initial?.job_title ?? "");
  const [industry, setIndustry] = useState(initial?.industry ?? "");

  const [linkedin, setLinkedin] = useState(initial?.linkedin_url ?? "");
  const [heardFrom, setHeardFrom] = useState<HeardFrom | "">(initial?.heard_from ?? "");
  const [heardOther, setHeardOther] = useState(initial?.heard_from_other ?? "");
  const [proofCount, setProofCount] = useState(0);
  const [proofLater, setProofLater] = useState(false);

  const basePrivacy: Privacy = {
    dm: "members",
    show_work: true,
    show_industry: true,
    show_location: true,
    show_linkedin: false,
    ...(initial?.privacy ?? {}),
  };
  const [privacy, setPrivacy] = useState<Privacy>(basePrivacy);

  const [errors, setErrors] = useState<Errors>({});
  const onProofCount = useCallback((n: number) => {
    setProofCount(n);
    if (n > 0) {
      setProofLater(false);
      setErrors((e) => {
        if (!e.proof) return e;
        const next = { ...e };
        delete next.proof;
        return next;
      });
    }
  }, []);
  const [shake, setShake] = useState(0);
  const [saving, setSaving] = useState<"" | "finish" | "skip">("");
  const [failure, setFailure] = useState<string | null>(null);
  const [finished, setFinished] = useState<null | { emailMoved: boolean }>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const isStudent = userType === "student";
  const fromProvider = prefill.provider === "google" ? "Google" : prefill.provider === "linkedin_oidc" ? "LinkedIn" : null;
  const firstName = fullName.trim().split(/\s+/)[0] ?? "";

  // Values the sign-in provider gave us type themselves in, once, the first
  // time the member sees them; afterwards the fields are ordinary inputs.
  const [autofillPlayed, setAutofillPlayed] = useState(false);
  const typeName = Boolean(fromProvider && prefill.name && !initial?.full_name && !autofillPlayed);
  const typeEmail = Boolean(fromProvider && !isCollegeEmail && !initialPersonalEmail && personalEmail && !autofillPlayed);
  const onAutofillStart = useCallback(() => setAutofillPlayed(true), []);
  const onNow = STEPS[step]?.key === "now";
  const cityHint = useTypingPlaceholder(["Bengaluru", "Pune", "San Jose", "London", "Dubai"], started && onNow && !city);
  const companyHint = useTypingPlaceholder(["Infosys", "Bosch", "Google", "ISRO", "My own startup"], started && onNow && !company);
  const roleHint = useTypingPlaceholder(["Senior engineer", "Product manager", "Founder", "Design lead"], started && onNow && !jobTitle);

  const clear = (key: string) =>
    setErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });

  // ---- validation, one step at a time ------------------------------------
  const check = (i: number): Errors => {
    const e: Errors = {};
    const key = STEPS[i].key;
    if (key === "you") {
      if (!fullName.trim()) e.fullName = "Tell us your name.";
      if (!personalEmail.trim()) e.personalEmail = "A personal email keeps you reachable after college.";
      else if (!EMAIL_RE.test(personalEmail.trim())) e.personalEmail = "That does not look like an email address.";
      else if (personalEmail.trim().toLowerCase().endsWith("@bmsce.ac.in")) e.personalEmail = "Use an address that is not your college one.";
    }
    if (key === "bmsce") {
      const y = Number(gradYear);
      if (!gradYear) e.gradYear = "Pick your year.";
      else if (y < 1946 || y > thisYear + 6) e.gradYear = "Pick a year between 1946 and " + (thisYear + 6) + ".";
      if (!degree) e.degree = "Pick your degree.";
      if (!branch) e.branch = "Pick your branch.";
      else if (branch === "Other" && !branchOther.trim()) e.branch = "Type your branch.";
      if (isStudent && !passingOut && !initial?.passing_out_date) e.passingOut = "We move you to alumni on this day.";
      if (isStudent && passingOut && passingOut !== (initial?.passing_out_date ?? "")) {
        const today = new Date().toISOString().slice(0, 10);
        if (passingOut <= today) e.passingOut = "This has to be a future date.";
      }
    }
    if (key === "now") {
      if (!city.trim()) e.city = "Which city are you in?";
      if (!country) e.country = "Pick a country.";
    }
    if (key === "extras") {
      const li = normalizeLinkedInUrl(linkedin);
      if (!li.ok) e.linkedin = li.error;
      if (heardFrom === "other" && !heardOther.trim()) e.heardOther = "Tell us where, in a few words.";
    }
    if (key === "verify") {
      if (proofCount === 0 && !proofLater) e.proof = "Upload one document, or choose to send it later.";
      const li = normalizeLinkedInUrl(linkedin);
      if (!li.ok) e.linkedin = li.error;
    }
    return e;
  };

  const go = (to: number) => {
    setDir(to > step ? "next" : "back");
    setStep(to);
    setFailure(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const next = () => {
    const e = check(step);
    setErrors(e);
    if (Object.keys(e).length) {
      setShake((n) => n + 1);
      return;
    }
    if (step < STEPS.length - 1) go(step + 1);
    else finish();
  };

  // ---- saving -------------------------------------------------------------
  const uploadPhoto = async (): Promise<string | null> => {
    if (!photoFile) return photoUrl || null;
    const ext = AVATAR_MIME_EXT[photoFile.type];
    if (!ext) throw new Error("Photo must be a JPEG, PNG or WebP image.");
    if (photoFile.size > MAX_AVATAR) throw new Error("Photo must be under 5 MB.");
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("avatars").upload(path, photoFile, { upsert: true, contentType: photoFile.type });
    if (error) throw error;
    return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  };

  const savePersonalEmail = async () => {
    const pe = personalEmail.trim();
    if (!pe || pe === initialPersonalEmail) return false;
    await supabase.from("member_contacts").upsert({ member_id: userId, personal_email: pe }, { onConflict: "member_id" });
    // College-email students move their sign-in to the personal address so they
    // keep access after graduation; Supabase emails a confirmation link.
    if (isCollegeEmail) {
      const { error } = await supabase.auth.updateUser({ email: pe });
      return !error;
    }
    return false;
  };

  const finish = async () => {
    // Every step must pass before the profile is marked complete.
    for (let i = 0; i < STEPS.length; i++) {
      const e = check(i);
      if (Object.keys(e).length) {
        setErrors(e);
        setShake((n) => n + 1);
        go(i);
        return;
      }
    }
    setSaving("finish");
    setFailure(null);
    try {
      const photo = await uploadPhoto();
      const li = normalizeLinkedInUrl(linkedin);
      const { error } = await supabase.from("profiles").upsert(
        {
          // Never add role, verification_status, lifecycle_* or
          // linkedin_verified here: the insert guard forces them.
          id: userId,
          ...(typeLocked ? {} : { user_type: userType }),
          full_name: fullName.trim(),
          photo_url: photo,
          ...(lockedYear ? {} : { graduation_year: Number(gradYear) }),
          ...(lockedDegree ? {} : { degree }),
          ...(lockedBranch ? {} : { branch: branch === "Other" ? branchOther.trim() : branch }),
          ...(isStudent && !lockedPassingOut && passingOut && passingOut !== (initial?.passing_out_date ?? "") ? { passing_out_date: passingOut } : {}),
          current_city: city.trim(),
          country,
          state: stateField.trim() || null,
          company: isStudent ? null : company.trim() || null,
          job_title: isStudent ? null : jobTitle.trim() || null,
          industry: isStudent ? null : industry || null,
          linkedin_url: li.ok ? li.url : null,
          heard_from: heardFrom || null,
          heard_from_other: heardFrom === "other" ? heardOther.trim().slice(0, 120) : null,
          privacy: { ...privacy, show_linkedin: li.ok && li.url ? privacy.show_linkedin : false },
          onboarded: true,
          profile_completed_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
      if (error) throw error;
      const emailMoved = await savePersonalEmail().catch(() => false);
      setFinished({ emailMoved });
      setSaving("");
    } catch (e) {
      setFailure(said(e) ?? "Could not save. Please try again.");
      setSaving("");
    }
  };

  const skip = async () => {
    setSaving("skip");
    setFailure(null);
    try {
      // Keep whatever is already filled in and valid; nothing is required.
      const li = normalizeLinkedInUrl(linkedin);
      const { error } = await supabase.from("profiles").upsert(
        {
          id: userId,
          ...(typeLocked ? {} : { user_type: userType }),
          full_name: fullName.trim() || prefill.name || null,
          photo_url: photoUrl || null,
          ...(gradYear && !lockedYear ? { graduation_year: Number(gradYear) } : {}),
          ...(degree && !lockedDegree ? { degree } : {}),
          ...(branch && !lockedBranch && (branch !== "Other" || branchOther.trim()) ? { branch: branch === "Other" ? branchOther.trim() : branch } : {}),
          ...(city.trim() ? { current_city: city.trim(), country } : {}),
          ...(li.ok && li.url ? { linkedin_url: li.url } : {}),
          onboarded: true,
        },
        { onConflict: "id" }
      );
      if (error) throw error;
      if (EMAIL_RE.test(personalEmail.trim())) await savePersonalEmail().catch(() => false);
      router.push("/");
      router.refresh();
    } catch (e) {
      setFailure(said(e) ?? "Could not skip just now. Please try again.");
      setSaving("");
    }
  };

  // ---- the live ID card -----------------------------------------------------
  const shownPhoto = photoPreview ?? (photoUrl || null);
  const resolvedBranch = branch === "Other" ? branchOther.trim() || null : branch || null;
  const card = (
    <IdCard
      data={{
        name: fullName.trim() || "Your name",
        photo: shownPhoto,
        dept: deptLine(resolvedBranch),
        ...idLines({ id: userId, usn: initial?.usn ?? null, graduation_year: gradYear ? Number(gradYear) : null, user_type: userType }),
        back: {
          kind: isStudent ? "Student" : gradYear ? `Alumni, class of ${gradYear}` : "Alumni",
          verified: initial?.verification_status === "verified",
          since: null,
          role: !isStudent && privacy.show_work ? [jobTitle.trim(), company.trim()].filter(Boolean).join(" at ") || null : null,
          place: privacy.show_location ? [city.trim(), country].filter(Boolean).join(", ") || null : null,
          chapters: [],
        },
      }}
    />
  );

  // ---- screens ------------------------------------------------------------
  if (finished) {
    return (
      <div className="ob-stagger mx-auto max-w-xl py-6 text-center">
        {card}
        <p className="mt-10">
          <span className="stamp text-forest motion-ok:animate-[var(--animate-pin-pop)]">Profile complete</span>
        </p>
        <h2 className="mt-5 font-display text-[clamp(2rem,6vw,3rem)] leading-[1.02]">
          Looking good{firstName ? <>, <span className="serif-accent hl">{firstName}</span></> : null}.
        </h2>
        <p className="mx-auto mt-4 max-w-md text-ink/70">
          {initial?.verification_status === "verified"
            ? "Your profile is live in the Alumni Network."
            : needsProof && proofCount === 0
            ? "Upload your proof from your profile page whenever you are ready: an admin approves you once it is in. You can look around in the meantime."
            : "An admin will review your profile shortly. You can look around in the meantime."}
          {finished.emailMoved && (
            <> We sent a link to <span className="font-semibold text-ink">{personalEmail.trim()}</span>: open it to make that your sign-in email.</>
          )}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" className="btn" onClick={() => { router.push("/"); router.refresh(); }}>
            Go to my feed <Icon name="arrow" className="h-4 w-4" />
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => { router.push("/profile"); router.refresh(); }}>
            See my profile
          </button>
        </div>
      </div>
    );
  }

  if (!started) {
    return (
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="ob-stagger">
          <p className="label-mono text-accent">Welcome to the Network</p>
          <h1 className="mt-4 font-display text-[clamp(2.4rem,7vw,4rem)] leading-[0.95] tracking-tight">
            {firstName ? <>Hi <span className="serif-accent hl">{firstName}</span>,</> : "Hi there,"}
            <br />
            let&rsquo;s make your profile look good.
          </h1>
          <p className="mt-5 max-w-lg text-[1.0625rem] leading-relaxed text-ink/70">
            {STEPS.length === 6 ? "Six" : "Five"} quick screens, about two minutes. Batchmates find you by your year and branch, and a complete profile is
            reviewed faster.
          </p>
          {fromProvider && (
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-ivory-dim px-3.5 py-2 text-sm text-ink/80">
              <Icon name="spark" className="h-4 w-4 text-blue" />
              We filled in what {fromProvider} shared: {[prefill.name && "name", prefill.photo && "photo", "email", prefill.country && "country"].filter(Boolean).join(", ")}.
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button type="button" className="btn group" onClick={() => setStarted(true)}>
              Let&rsquo;s go
              <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            </button>
            <button type="button" className="btn btn-ghost" onClick={skip} disabled={saving !== ""}>
              {saving === "skip" ? "Skipping…" : "Skip for now"}
            </button>
          </div>
          <p className="mt-3 text-xs text-ink/60">Skip and you can finish it any time from your home page.</p>
          {failure && <p role="alert" className="mt-4 text-sm text-pin">{failure}</p>}
        </div>
        <div className="hidden lg:block">
          {card}
        </div>
      </div>
    );
  }

  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="min-w-0">
        {/* Progress: five segments that fill as you go, each one a way back. */}
        <nav aria-label="Profile steps">
          <ol className="flex gap-1.5">
            {STEPS.map((x, i) => (
              <li key={x.key} className="flex-1">
                <button
                  type="button"
                  onClick={() => i < step && go(i)}
                  disabled={i >= step}
                  aria-current={i === step ? "step" : undefined}
                  className="group block w-full text-left disabled:cursor-default"
                >
                  <span className="block h-1.5 overflow-hidden rounded-full bg-cloud">
                    <span
                      className="block h-full rounded-full bg-blue transition-[width] duration-500 ease-[var(--ease-settle)]"
                      style={{ width: i < step ? "100%" : i === step ? "50%" : "0%" }}
                    />
                  </span>
                  <span
                    className={`mt-2 hidden text-xs font-semibold transition-colors sm:block ${
                      i === step ? "text-ink" : i < step ? "text-ink/60 group-hover:text-blue" : "text-ink/35"
                    }`}
                  >
                    {x.title}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            next();
          }}
          className="mt-8"
        >
          <div key={step} className={dir === "next" ? "ob-step-next" : "ob-step-back"}>
            <p className="label-mono text-accent">
              Step {step + 1} of {STEPS.length}
            </p>
            <h2 className="mt-3 font-display text-[clamp(1.9rem,5vw,2.75rem)] leading-[1.02]">{s.heading}</h2>
            <p className="mt-2 text-ink/70">{s.sub}</p>

            <div key={shake} className={`ob-stagger mt-8 flex flex-col gap-6 ${shake && Object.keys(errors).length ? "ob-shake" : ""}`}>
              {s.key === "you" && (
                <>
                  <div className="flex items-center gap-5">
                    <button
                      type="button"
                      onClick={() => fileInput.current?.click()}
                      className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-ink/15 bg-ivory-dim transition-transform duration-200 hover:scale-[1.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                      aria-label={shownPhoto ? "Change your photo" : "Add a photo"}
                    >
                      {shownPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={shownPhoto} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <Icon name="user" className="mx-auto h-8 w-8 text-ink/40" />
                      )}
                      <span className="absolute inset-0 grid place-items-center bg-brand-ink/55 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                        <Icon name="image" className="h-5 w-5" />
                      </span>
                    </button>
                    <div>
                      <p className="text-sm font-semibold">{shownPhoto ? "Looking sharp." : "Add a photo"}</p>
                      <p className="mt-0.5 text-xs text-ink/60">
                        {photoFile ? photoFile.name : shownPhoto && fromProvider ? `From your ${fromProvider} account. Tap to change.` : "JPEG, PNG or WebP, up to 5 MB."}
                      </p>
                      {errors.photo && <p className="mt-1 text-xs text-pin">{errors.photo}</p>}
                    </div>
                    <input
                      ref={fileInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        if (!AVATAR_MIME_EXT[f.type] || f.size > MAX_AVATAR) {
                          setErrors((x) => ({ ...x, photo: "Use a JPEG, PNG or WebP under 5 MB." }));
                          return;
                        }
                        clear("photo");
                        setPhotoFile(f);
                        setPhotoPreview(URL.createObjectURL(f));
                      }}
                    />
                  </div>
                  <Field id="ob-name" label="Full name" required error={errors.fullName} tag={fromProvider && prefill.name && fullName === prefill.name ? fromProvider : null}>
                    <TypeInInput
                      id="ob-name"
                      typeIn={typeName}
                      delayMs={350}
                      onStart={onAutofillStart}
                      className="field ob-field"
                      value={fullName}
                      autoComplete="name"
                      aria-invalid={Boolean(errors.fullName)}
                      onChange={(e) => { setFullName(e.target.value); clear("fullName"); }}
                      placeholder="Ananya Rao"
                    />
                  </Field>
                  <Field
                    id="ob-email"
                    label="Personal email"
                    required
                    error={errors.personalEmail}
                    tag={fromProvider && !isCollegeEmail && personalEmail === email ? fromProvider : null}
                    hint={isCollegeEmail ? "Not your @bmsce.ac.in address: this is how we reach you after you graduate." : "Never shown on your profile."}
                  >
                    <TypeInInput
                      id="ob-email"
                      typeIn={typeEmail}
                      delayMs={350 + (prefill.name?.length ?? 0) * 50 + 250}
                      onStart={onAutofillStart}
                      type="email"
                      className="field ob-field"
                      value={personalEmail}
                      autoComplete="email"
                      aria-invalid={Boolean(errors.personalEmail)}
                      onChange={(e) => { setPersonalEmail(e.target.value); clear("personalEmail"); }}
                      placeholder="you@gmail.com"
                    />
                  </Field>
                </>
              )}

              {s.key === "bmsce" && (
                <>
                  {!isCollegeEmail && !typeLocked && (
                    <fieldset>
                      <legend className="field-label">I am</legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {([
                          ["alumni", "An alum", "I have graduated from BMSCE."],
                          ["student", "A student", "I am studying at BMSCE now."],
                        ] as const).map(([v, t, h]) => (
                          <label key={v} className="ob-card-choice">
                            <input type="radio" name="ob-type" checked={userType === v} onChange={() => setUserType(v)} />
                            <span className="flex items-center justify-between">
                              <span className="font-display text-lg">{t}</span>
                              <span
                                className={`grid h-5 w-5 place-items-center rounded-full border transition-all duration-200 ${
                                  userType === v ? "scale-100 border-blue bg-blue text-white" : "scale-90 border-ink/25"
                                }`}
                              >
                                {userType === v && <Icon name="check" className="h-3 w-3" />}
                              </span>
                            </span>
                            <span className="mt-1 block text-sm text-ink/65">{h}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <Field id="ob-year" label={isStudent ? "Year you will graduate" : "Year of graduation"} required error={errors.gradYear}>
                    <select
                      id="ob-year"
                      className="field ob-field sm:max-w-[14rem]"
                      value={gradYear}
                      disabled={lockedYear}
                      aria-invalid={Boolean(errors.gradYear)}
                      onChange={(e) => { setGradYear(e.target.value); clear("gradYear"); }}
                    >
                      <option value="">Choose a year</option>
                      {Array.from({ length: thisYear + 6 - 1946 + 1 }, (_, i) => thisYear + 6 - i).map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </Field>
                  <Choices
                    legend="Degree"
                    required
                    name="ob-degree"
                    options={DEGREE_CHOICES}
                    value={degree}
                    error={errors.degree}
                    onChange={(v) => { if (lockedDegree) return; setDegree(v); clear("degree"); }}
                  />
                  <div>
                    <Choices
                      legend="Branch"
                      required
                      name="ob-branch"
                      options={BRANCH_CHOICES}
                      value={branch}
                      error={errors.branch}
                      onChange={(v) => { if (lockedBranch) return; setBranch(v); clear("branch"); }}
                    />
                    <Reveal open={branch === "Other"}>
                      <input
                        aria-label="Your branch"
                        className="field ob-field mt-3 sm:max-w-sm"
                        value={branchOther}
                        disabled={lockedBranch}
                        onChange={(e) => { setBranchOther(e.target.value.slice(0, 80)); clear("branch"); }}
                        placeholder="Your branch"
                        tabIndex={branch === "Other" ? 0 : -1}
                      />
                    </Reveal>
                  </div>
                  <Reveal open={isStudent}>
                    <Field id="ob-pass" label="Passing-out date" required error={errors.passingOut} hint="Your membership moves from student to alumni on this day, automatically.">
                      <input
                        id="ob-pass"
                        type="date"
                        className="field ob-field sm:max-w-[14rem]"
                        value={passingOut}
                        disabled={lockedPassingOut}
                        aria-invalid={Boolean(errors.passingOut)}
                        tabIndex={isStudent ? 0 : -1}
                        onChange={(e) => { setPassingOut(e.target.value); clear("passingOut"); }}
                      />
                    </Field>
                  </Reveal>
                </>
              )}

              {s.key === "now" && (
                <>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id="ob-city" label="Current city" required error={errors.city}>
                      <input
                        id="ob-city"
                        className="field ob-field"
                        value={city}
                        autoComplete="address-level2"
                        aria-invalid={Boolean(errors.city)}
                        onChange={(e) => { setCity(e.target.value); clear("city"); }}
                        placeholder={cityHint}
                      />
                    </Field>
                    <Field id="ob-country" label="Country" required error={errors.country}>
                      <select
                        id="ob-country"
                        className="field ob-field"
                        value={country}
                        aria-invalid={Boolean(errors.country)}
                        onChange={(e) => {
                          if ((e.target.value === "India") !== (country === "India")) setStateField("");
                          setCountry(e.target.value);
                          clear("country");
                        }}
                      >
                        <option value="">Choose a country</option>
                        {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Reveal open={country === "India"}>
                    <Field id="ob-state" label="State" hint="Optional.">
                      <select id="ob-state" className="field ob-field sm:max-w-sm" value={stateField} onChange={(e) => setStateField(e.target.value)} tabIndex={country === "India" ? 0 : -1}>
                        <option value="">Choose a state</option>
                        {INDIA_STATES.map((x) => <option key={x} value={x}>{x}</option>)}
                      </select>
                    </Field>
                  </Reveal>
                  {!isStudent && (
                    <>
                      <div className="rule-dashed" />
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field id="ob-company" label="Company" hint="Optional.">
                          <input id="ob-company" className="field ob-field" value={company} autoComplete="organization" onChange={(e) => setCompany(e.target.value)} placeholder={companyHint} />
                        </Field>
                        <Field id="ob-role" label="Role" hint="Optional.">
                          <input id="ob-role" className="field ob-field" value={jobTitle} autoComplete="organization-title" onChange={(e) => setJobTitle(e.target.value)} placeholder={roleHint} />
                        </Field>
                      </div>
                      <Field id="ob-industry" label="Field of work" hint="Optional. Members can filter the directory by it.">
                        <select id="ob-industry" className="field ob-field sm:max-w-sm" value={industry} onChange={(e) => setIndustry(e.target.value)}>
                          <option value="">Choose a field</option>
                          {INDUSTRIES.map((x) => <option key={x} value={x}>{x}</option>)}
                        </select>
                      </Field>
                    </>
                  )}
                </>
              )}

              {s.key === "extras" && (
                <>
                  <Field id="ob-linkedin" label="LinkedIn profile" error={errors.linkedin} hint="Optional. You choose on the next screen whether members see it.">
                    <div className="relative">
                      <Icon name="link" className="pointer-events-none absolute z-10 left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/45" />
                      <input
                        id="ob-linkedin"
                        className="field ob-field pl-10"
                        inputMode="url"
                        autoComplete="url"
                        maxLength={LINKEDIN_URL_MAX}
                        value={linkedin}
                        aria-invalid={Boolean(errors.linkedin)}
                        onChange={(e) => { setLinkedin(e.target.value); clear("linkedin"); }}
                        placeholder="linkedin.com/in/your-name"
                      />
                    </div>
                  </Field>
                  <div>
                    <Choices
                      legend="How did you hear about the Network?"
                      name="ob-heard"
                      options={HEARD_CHOICES}
                      value={heardFrom}
                      onChange={(v) => { setHeardFrom(v as HeardFrom); clear("heardOther"); }}
                    />
                    <Reveal open={heardFrom === "other"}>
                      <input
                        aria-label="Where did you hear about us?"
                        className="field ob-field mt-3 sm:max-w-sm"
                        value={heardOther}
                        aria-invalid={Boolean(errors.heardOther)}
                        maxLength={120}
                        tabIndex={heardFrom === "other" ? 0 : -1}
                        onChange={(e) => { setHeardOther(e.target.value); clear("heardOther"); }}
                        placeholder="Please specify"
                      />
                      {errors.heardOther && <p className="mt-1.5 text-xs text-pin">{errors.heardOther}</p>}
                    </Reveal>
                  </div>
                </>
              )}

              {s.key === "verify" && (
                <>
                  <ProofUploader userId={userId} onCountChange={onProofCount} />
                  <div className="sheet px-5 py-4 sm:px-6">
                    <div className="flex items-start gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue/10 text-blue">
                        <Icon name="link" className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">
                          {normalizeLinkedInUrl(linkedin).ok && linkedin.trim() ? "Your LinkedIn helps too." : "Add your LinkedIn as a second check"}
                        </p>
                        <p className="mt-0.5 text-xs text-ink/60">
                          Optional. If it lists BMSCE, the admin can confirm you in seconds. Only admins see it unless you choose to show it.
                        </p>
                        <input
                          aria-label="LinkedIn profile"
                          className="field ob-field mt-3"
                          inputMode="url"
                          autoComplete="url"
                          maxLength={LINKEDIN_URL_MAX}
                          value={linkedin}
                          aria-invalid={Boolean(errors.linkedin)}
                          onChange={(e) => { setLinkedin(e.target.value); clear("linkedin"); }}
                          placeholder="linkedin.com/in/your-name"
                        />
                        {errors.linkedin && <p role="alert" className="mt-1.5 text-xs text-pin">{errors.linkedin}</p>}
                      </div>
                    </div>
                  </div>
                  <label className={`flex cursor-pointer items-start gap-3 text-sm transition-opacity ${proofCount > 0 ? "pointer-events-none opacity-40" : ""}`}>
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[var(--color-blue)]"
                      checked={proofLater}
                      disabled={proofCount > 0}
                      onChange={(e) => { setProofLater(e.target.checked); clear("proof"); }}
                    />
                    <span>
                      <span className="font-semibold">I&rsquo;ll send it later.</span>{" "}
                      <span className="text-ink/60">You can upload it from your profile page. Approval waits until then.</span>
                    </span>
                  </label>
                  {errors.proof && <p role="alert" className="-mt-3 text-xs text-pin">{errors.proof}</p>}
                </>
              )}

              {s.key === "show" && (
                <div className="sheet divide-y divide-ink/8 px-5 py-1 sm:px-6">
                  {!isStudent && (
                    <Row preview={industry || "Not filled in"} muted={!industry}>
                      <Switch id="ob-show-industry" checked={privacy.show_industry !== false} onChange={(v) => setPrivacy({ ...privacy, show_industry: v })} label="Field of work" />
                    </Row>
                  )}
                  {!isStudent && (
                    <Row preview={[jobTitle.trim(), company.trim()].filter(Boolean).join(" at ") || "Not filled in"} muted={!company.trim() && !jobTitle.trim()}>
                      <Switch id="ob-show-work" checked={privacy.show_work} onChange={(v) => setPrivacy({ ...privacy, show_work: v })} label="Current posting" />
                    </Row>
                  )}
                  <Row preview={[city.trim(), country].filter(Boolean).join(", ")}>
                    <Switch id="ob-show-place" checked={privacy.show_location} onChange={(v) => setPrivacy({ ...privacy, show_location: v })} label="City and country" />
                  </Row>
                  <Row preview={linkedin.trim() ? "Your LinkedIn link" : "Add a link on the previous screen"} muted={!linkedin.trim()}>
                    <Switch
                      id="ob-show-linkedin"
                      checked={Boolean(linkedin.trim()) && privacy.show_linkedin === true}
                      disabled={!linkedin.trim()}
                      onChange={(v) => setPrivacy({ ...privacy, show_linkedin: v })}
                      label="LinkedIn"
                    />
                  </Row>
                  <p className="py-4 text-xs leading-relaxed text-ink/60">
                    Your email addresses are never shown. Your name, photo, year and branch are always visible to verified members.
                  </p>
                </div>
              )}
            </div>
          </div>

          {failure && (
            <p role="alert" className="mt-6 rounded-md border border-pin/30 bg-pin/5 px-4 py-3 text-sm text-pin">
              {failure}
            </p>
          )}

          <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-ink/10 pt-6">
            {step > 0 && (
              <button type="button" className="btn btn-ghost group" onClick={() => go(step - 1)} disabled={saving !== ""}>
                <Icon name="back" className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
                Back
              </button>
            )}
            <button type="submit" className="btn group min-w-[9.5rem]" disabled={saving !== ""}>
              {saving === "finish" ? (
                <>
                  <span className="ob-spinner" aria-hidden="true" /> Saving
                </>
              ) : last ? (
                <>
                  Finish <Icon name="check" className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                </>
              ) : (
                <>
                  Continue <Icon name="arrow" className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </>
              )}
            </button>
            <button type="button" onClick={skip} disabled={saving !== ""} className="ml-auto text-sm font-semibold text-ink/60 underline-offset-4 transition-colors hover:text-ink hover:underline">
              {saving === "skip" ? "Skipping…" : "Skip for now"}
            </button>
          </div>
        </form>
      </div>

      {/* The ID card, live. Desktop only: on phones the screens stand alone. */}
      <aside aria-label="Preview" className="ob-still hidden lg:sticky lg:top-24 lg:block">
        {card}
        <p className="label-mono mt-3 text-center text-ink/60">Your card, live</p>
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function Field({ id, label, required, hint, error, tag, children }: { id: string; label: string; required?: boolean; hint?: string; error?: string; tag?: string | null; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
        {required && <span className="ml-1 text-pin" aria-hidden="true">*</span>}
        {tag && (
          <span className="autofill-tag">
            <Icon name="spark" className="h-3 w-3" /> From {tag}
          </span>
        )}
      </label>
      {children}
      <p
        className={`mt-1.5 text-xs transition-colors duration-200 ${error ? "text-pin" : "text-ink/60"}`}
        role={error ? "alert" : undefined}
      >
        {error ?? hint ?? ""}
      </p>
    </div>
  );
}

// An input that types its provider-supplied value in on first show. The
// member can type over it at any moment; the first keystroke ends the effect.
function TypeInInput({
  typeIn,
  delayMs = 0,
  onStart,
  value,
  onChange,
  className = "",
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  typeIn: boolean;
  delayMs?: number;
  onStart?: () => void;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const { shown, typing, stop } = useTypeIn(value, typeIn, delayMs);
  useEffect(() => {
    if (typeIn) onStart?.();
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      {...rest}
      value={shown ?? value}
      aria-busy={typing || undefined}
      className={`${className} ${typing ? "autofill-typing" : ""}`}
      onChange={(e) => {
        stop();
        onChange(e);
      }}
    />
  );
}

function Choices({
  legend,
  name,
  options,
  value,
  onChange,
  required,
  error,
}: {
  legend: string;
  name: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: string;
}) {
  return (
    <fieldset aria-invalid={Boolean(error)}>
      <legend className="field-label">
        {legend}
        {required && <span className="ml-1 text-pin" aria-hidden="true">*</span>}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="ob-choice">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="ob-tick" aria-hidden="true">
              <Icon name="check" className="h-3.5 w-3.5" />
            </span>
            {o.label}
          </label>
        ))}
      </div>
      {error && <p role="alert" className="mt-1.5 text-xs text-pin">{error}</p>}
    </fieldset>
  );
}

function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="ob-reveal" data-open={open} aria-hidden={!open}>
      <div>{children}</div>
    </div>
  );
}

function Row({ children, preview, muted }: { children: ReactNode; preview: string; muted?: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      {children}
      <span className={`pl-14 text-sm sm:max-w-[45%] sm:truncate sm:pl-0 sm:text-right ${muted ? "italic text-ink/40" : "text-ink/70"}`}>{preview}</span>
    </div>
  );
}
