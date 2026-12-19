"use client";

import { normalizeLinkedInUrl, LINKEDIN_URL_MAX } from "@/lib/linkedin";
import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BRANCHES, COUNTRIES, INDIA_STATES, INDUSTRIES } from "@/lib/constants";
import type { Profile, UserType, EducationEntry } from "@/lib/types";
import { said } from "@/lib/fail";
import { resizeImage } from "@/lib/resizeImage";
import { useSaveGroup } from "@/components/v2/SaveGroup";

const FIELD =
  "w-full rounded-xl border border-gold/40 bg-ivory-dim/40 px-4 py-3 font-sans text-sm text-ink placeholder:text-ink/70 transition-colors focus:border-gold focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

// Matches the avatars bucket's allowed_mime_types + file_size_limit exactly
// (see migration 0023) — the bucket is the real enforcement, this is just
// fast client-side feedback. Extension is derived from this map, never from
// the user-supplied filename, so the stored object name can't be steered by
// picking a crafted filename.
const AVATAR_MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_AVATAR = 5 * 1024 * 1024;
const LABEL =
  "font-sans text-sm font-semibold text-ink/80";

export default function OnboardingForm({
  userId,
  initial,
  initialPersonalEmail = "",
  email,
  redirectTo = "/",
  initialEducation = [],
  requestedUserType = null,
  mode = "onboarding",
}: {
  userId: string;
  initial: Profile | null;
  initialPersonalEmail?: string;
  email: string;
  redirectTo?: string;
  initialEducation?: EducationEntry[];
  // The student/alumni entry point chosen on the login screen, threaded
  // through the OAuth callback's `as` query param (already validated
  // server-side in page.tsx) — just sets the form's default, same as
  // before; the visible toggle below still lets the user change it.
  requestedUserType?: UserType | null;
  /** "edit": the Edit profile page. One Save button for the whole page (the
   *  SaveGroup around it), edit wording, and no redirect after saving. */
  mode?: "onboarding" | "edit";
}) {
  const editing = mode === "edit";
  const group = useSaveGroup();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const isCollegeEmail = email.trim().toLowerCase().endsWith("@bmsce.ac.in");

  // Once set up, the membership type only moves with the passing-out date
  // (or an admin), so an existing profile always keeps its own type here.
  const typeLocked = Boolean(initial?.onboarded);
  const [userType, setUserType] = useState<UserType>(
    typeLocked && initial
      ? initial.user_type
      : isCollegeEmail
        ? "student"
        : initial?.user_type ?? requestedUserType ?? "alumni"
  );
  // After verification the batch, branch and passing-out date on the ID card
  // are fixed (the database enforces it); an admin corrects them.
  const identityLocked =
    Boolean(initial?.onboarded) &&
    initial?.verification_status === "verified" &&
    initial?.role !== "admin";
  const yearLocked = identityLocked && initial?.graduation_year != null;
  const branchLocked = identityLocked && Boolean(initial?.branch);
  const passingOutLocked =
    Boolean(initial?.onboarded) && Boolean(initial?.passing_out_date) && initial?.role !== "admin";
  const [personalEmail, setPersonalEmail] = useState(initialPersonalEmail);
  const [done, setDone] = useState(false);
  const [fullName, setFullName] = useState(initial?.full_name ?? "");
  const [city, setCity] = useState(initial?.current_city ?? "");
  const [country, setCountry] = useState(initial?.country ?? "");
  const [stateField, setStateField] = useState(initial?.state ?? "");
  const [gradYear, setGradYear] = useState(
    initial?.graduation_year ? String(initial.graduation_year) : ""
  );
  const knownBranch =
    initial?.branch && (BRANCHES as readonly string[]).includes(initial.branch);
  const [branch, setBranch] = useState(
    knownBranch ? initial!.branch! : initial?.branch ? "Other" : ""
  );
  const [branchOther, setBranchOther] = useState(
    knownBranch ? "" : initial?.branch ?? ""
  );
  const [company, setCompany] = useState(initial?.company ?? "");
  const [jobTitle, setJobTitle] = useState(initial?.job_title ?? "");
  const [industry, setIndustry] = useState(initial?.industry ?? "");
  // Students record the exact day they pass out. A scheduled job moves them
  // to alumni on that date, so it has to be a real, future date.
  const [passingOut, setPassingOut] = useState(initial?.passing_out_date ?? "");
  const [education, setEducation] = useState(
    initialEducation.map((e) => ({
      degree: e.degree,
      institution: e.institution,
      year: e.year ? String(e.year) : "",
    }))
  );
  const [bio, setBio] = useState(initial?.bio ?? "");
  const [linkedin, setLinkedin] = useState(initial?.linkedin_url ?? "");
  const [photoUrl, setPhotoUrl] = useState(initial?.photo_url ?? "");
  const [photoFile, setPhotoFile] = useState<File | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const thisYear = new Date().getFullYear();
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // Clear a single field's error as the user fixes it.
  const clearError = (key: string) =>
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  // Errored inputs get a red border on top of the shared field style.
  const fieldClass = (key: string) =>
    errors[key] ? `${FIELD} border-oxblood/70` : FIELD;

  // Switching Country to/away from India changes what State means (a select
  // of Indian states vs. free text) — clear it so a stale value from the
  // other mode doesn't linger.
  const handleCountryChange = (value: string) => {
    const wasIndia = country === "India";
    const isIndia = value === "India";
    setCountry(value);
    if (wasIndia !== isIndia) setStateField("");
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    if (userType !== "alumni" && userType !== "student") {
      errs.userType = "Please select one.";
    }
    if (!fullName.trim()) errs.fullName = "This field is required.";
    if (!email.trim() || !EMAIL_RE.test(email.trim())) {
      errs.email = "A valid email address is required.";
    }
    if (isCollegeEmail) {
      if (!personalEmail.trim()) errs.personalEmail = "This field is required.";
      else if (!EMAIL_RE.test(personalEmail.trim()))
        errs.personalEmail = "Enter a valid email address.";
    }
    if (!city.trim()) errs.city = "This field is required.";
    if (!country.trim()) errs.country = "Please select your country.";
    if (!gradYear.trim()) {
      errs.gradYear = "This field is required.";
    } else {
      const y = Number(gradYear);
      if (!Number.isInteger(y) || y < 1946 || y > thisYear + 6) {
        errs.gradYear = `Enter a year between 1946 and ${thisYear + 6}.`;
      }
    }
    if (userType === "student" && passingOut !== (initial?.passing_out_date ?? "")) {
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      if (passingOut && passingOut <= today) {
        errs.passingOut = "Enter a future date. Already graduated? Ask an admin to update your status.";
      } else if (passingOut && passingOut > `${Number(today.slice(0, 4)) + 6}${today.slice(4)}`) {
        errs.passingOut = "Enter your expected passing-out date (within the next six years).";
      }
    }
    if (userType === "student" && !passingOut && !initial?.onboarded) {
      errs.passingOut = "Tell us when you pass out, so your membership can move to alumni on that day.";
    }
    const li = normalizeLinkedInUrl(linkedin);
    if (!li.ok) errs.linkedin = li.error;
    if (!branch) errs.branch = "This field is required.";
    else if (branch === "Other" && !branchOther.trim())
      errs.branch = "Please enter your branch / degree.";
    return errs;
  };

  const isStudent = userType === "student";

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Validate before doing anything, so the button never "silently" no-ops.
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setError(null);
      group?.setState({ error: "Some details need attention. They are marked above." });
      // Bring the first invalid field into view.
      setTimeout(() => {
        document
          .querySelector('[data-error="true"]')
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 0);
      return;
    }

    setSaving(true);
    setError(null);
    group?.setState({ saving: true });

    try {
      // The other parts of the page (skills, ID number, privacy) save first,
      // so pressing the one Save button never loses them.
      if (group) {
        const otherError = await group.runSteps();
        if (otherError) {
          group.setState({ error: otherError });
          setSaving(false);
          return;
        }
      }
      let nextPhotoUrl = photoUrl;

      if (photoFile) {
        // Re-validate here too — `photoFile` state could in principle be set
        // by something other than the guarded onChange above; the extension
        // comes from this map (validated MIME -> extension), never from the
        // user-supplied filename.
        const ext = AVATAR_MIME_EXT[photoFile.type];
        if (!ext) throw new Error("Photo must be a JPEG, PNG or WebP image. Try choosing it again.");
        if (photoFile.size > MAX_AVATAR) {
          throw new Error("Photo must be under 5 MB.");
        }
        const path = `${userId}/avatar-${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from("avatars")
          .upload(path, photoFile, {
            upsert: true,
            contentType: photoFile.type,
          });
        if (upErr) throw upErr;
        const { data: pub } = supabase.storage
          .from("avatars")
          .getPublicUrl(path);
        nextPhotoUrl = pub.publicUrl;
      }

      const linkedinResult = normalizeLinkedInUrl(linkedin);
      const resolvedBranch =
        branch === "Other" ? branchOther.trim() : branch || null;

      // Upsert (not update): the row may not exist yet if this account predates
      // the handle_new_user trigger. Insert-or-update keyed on the user id so
      // onboarding always completes. verification_status/role are intentionally
      // omitted — they're set by the signup trigger / admin, and the DB guard
      // blocks non-admins from changing them anyway.
      const { error: upsertErr } = await supabase.from("profiles").upsert(
        {
          // Locked fields are left out entirely, never re-sent. Do not add
          // role, verification_status, lifecycle_* or linkedin_verified to
          // this upsert: the insert guard would force them.
          id: userId,
          ...(typeLocked ? {} : { user_type: userType }),
          full_name: fullName.trim() || null,
          current_city: city.trim() || null,
          country: country.trim() || null,
          state: stateField.trim() || null,
          ...(yearLocked ? {} : { graduation_year: gradYear ? Number(gradYear) : null }),
          ...(branchLocked ? {} : { branch: resolvedBranch }),
          company: isStudent ? null : company.trim() || null,
          job_title: isStudent ? null : jobTitle.trim() || null,
          industry: isStudent ? null : industry.trim() || null,
          bio: bio.trim() || null,
          linkedin_url: linkedinResult.ok ? linkedinResult.url : null,
          photo_url: nextPhotoUrl || null,
          // Only sent when it changed: the database rejects past dates and
          // any attempt by an alum to set one.
          ...(isStudent && !passingOutLocked && passingOut && passingOut !== (initial?.passing_out_date ?? "")
            ? { passing_out_date: passingOut }
            : {}),
          onboarded: true,
        },
        { onConflict: "id" }
      ).select("id");

      if (upsertErr) throw upsertErr;

      // Sync higher-education entries: replace the member's rows with the
      // current list. Non-fatal — the profile is already saved.
      try {
        const eduRows = education
          .filter((e) => e.degree.trim() && e.institution.trim())
          .map((e) => ({
            profile_id: userId,
            degree: e.degree.trim(),
            institution: e.institution.trim(),
            year: e.year && Number.isInteger(Number(e.year)) ? Number(e.year) : null,
          }));
        await supabase.from("education_entries").delete().eq("profile_id", userId);
        if (eduRows.length) {
          await supabase.from("education_entries").insert(eduRows);
        }
      } catch {
        // ignore — education is optional and the profile is saved
      }

      // Personal email is sensitive — it lives in member_contacts, never on the
      // profile row. Only college-email students provide one here.
      if (isCollegeEmail && personalEmail.trim()) {
        // Non-fatal: the profile is already saved. If this fails (e.g. the
        // hardening migration hasn't run yet), don't block onboarding.
        await supabase
          .from("member_contacts")
          .upsert(
            { member_id: userId, personal_email: personalEmail.trim() },
            { onConflict: "member_id" }
          );
      }

      // College-email students: move their login to the personal email so they
      // keep access after graduation. Supabase emails a confirmation link to
      // the new address; their verified-student status stays on the same
      // account.
      // Only when the address is new: an edit that leaves it alone must not
      // send another confirmation link.
      if (isCollegeEmail && personalEmail.trim() && (!editing || personalEmail.trim() !== initialPersonalEmail.trim())) {
        const { error: emailErr } = await supabase.auth.updateUser({
          email: personalEmail.trim(),
        });
        if (emailErr) {
          // Non-fatal: profile is saved, they can retry the email switch later.
          setError(
            `Profile saved, but we couldn't send the confirmation to your personal email: ${emailErr.message}`
          );
        }
        group?.setState({ ok: true });
        setDone(true);
        setSaving(false);
        return;
      }

      if (editing) {
        // Stay on the page: the member may want to keep editing.
        setPhotoFile(null);
        setSaving(false);
        group?.setState({ ok: true });
        router.refresh();
        return;
      }
      router.push(redirectTo);
      router.refresh();
    } catch (err) {
      const message = said(err) ?? "Could not save. Please try again.";
      setError(message);
      group?.setState({ error: message });
      setSaving(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-2xl border border-gold/40 bg-ivory-dim/40 px-6 py-8 text-center">
        <span className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-accent">
          You&rsquo;re all set
        </span>
        <p className="mx-auto mt-4 max-w-md font-display text-2xl italic leading-snug text-oxblood">
          Verified as a BMSCE student.
        </p>
        <p className="mx-auto mt-4 max-w-md font-sans text-sm leading-relaxed text-ink/70">
          We&rsquo;ve sent a confirmation link to{" "}
          <span className="font-medium text-ink">{personalEmail}</span>. Click it
          to make that your sign-in email. Until then you can keep using your
          college email. {error ? "" : ""}
        </p>
        {error && (
          <p className="mx-auto mt-4 max-w-md rounded-xl border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={() => {
            router.push(redirectTo);
            router.refresh();
          }}
          className="mt-8 inline-flex items-center justify-center rounded-sm bg-oxblood px-8 py-3.5 font-sans text-[13px] font-medium uppercase tracking-[0.14em] text-ivory transition-colors hover:bg-maroon"
        >
          Continue to the Network
        </button>
      </div>
    );
  }

  return (
    <form id={group?.formId} onSubmit={handleSubmit} noValidate className="flex flex-col gap-8">
      {/* Type toggle — hidden for college-email users (always verified students)
          and for profiles that are already set up (type is locked). */}
      {typeLocked ? (
        <div className="rounded-xl border border-gold/40 bg-ivory-dim/40 px-5 py-4">
          <span className={LABEL}>{userType === "alumni" ? "BMSCE alum" : "Current student"}</span>
          <p className="mt-2 font-sans text-sm leading-relaxed text-ink/70">
            Your membership moves from student to alumni on your passing-out date. Ask an admin if it is wrong.
          </p>
        </div>
      ) : isCollegeEmail ? (
        <div className="rounded-xl border border-gold/40 bg-gold/10 px-5 py-4">
          <span className="font-sans text-xs font-medium uppercase tracking-[0.16em] text-accent">
            ✓ Verified student
          </span>
          <p className="mt-2 font-sans text-sm leading-relaxed text-ink/70">
            Your <span className="font-medium">{email}</span> address verifies
            you as a current BMSCE student. Add a personal email below so you keep
            access after you graduate. We&rsquo;ll use it for future sign-ins.
          </p>
        </div>
      ) : (
        <div data-error={errors.userType ? "true" : undefined}>
          <span className={LABEL}>
            I am a…<span className="text-oxblood"> *</span>
          </span>
          <div className="mt-3 inline-flex rounded-xl border border-gold/40 p-1">
            {(["alumni", "student"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setUserType(t);
                  clearError("userType");
                }}
                className={`rounded-[2px] px-5 py-2 font-sans text-[12px] font-medium uppercase tracking-[0.12em] transition-colors ${
                  userType === t
                    ? "bg-oxblood text-ivory"
                    : "text-ink/70 hover:text-oxblood"
                }`}
              >
                {t === "alumni" ? "BMSCE alum" : "Current student"}
              </button>
            ))}
          </div>
          {errors.userType && (
            <p className="mt-2 font-sans text-xs text-oxblood">
              {errors.userType}
            </p>
          )}
        </div>
      )}

      {isCollegeEmail && (
        <Field label="Personal email" required error={errors.personalEmail}>
          <input
            className={fieldClass("personalEmail")}
            type="email"
            value={personalEmail}
            onChange={(e) => {
              setPersonalEmail(e.target.value);
              clearError("personalEmail");
            }}
            placeholder="you@gmail.com"
          />
        </Field>
      )}

      {/* Photo */}
      <div className="flex items-center gap-5">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-full border border-gold/40 bg-ivory-dim">
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl}
              alt="Your profile photo"
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="flex h-full w-full items-center justify-center font-display text-lg italic text-oxblood">
              {(fullName || "?").charAt(0)}
            </span>
          )}
        </div>
        <div>
          <label
            htmlFor="onboarding-photo-upload"
            className={`${LABEL} block cursor-pointer`}
          >
            Profile photo
          </label>
          <div className="mt-2 flex items-center">
            <label
              htmlFor="onboarding-photo-upload"
              className="mr-3 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-gold/40 bg-ivory-dim/60 px-4 font-sans text-sm font-semibold text-ink"
            >
              {photoUrl ? "Change photo" : "Choose file"}
            </label>
            <span className="text-sm text-ink/75">
              {photoFile
                ? photoFile.name
                : photoUrl
                ? "Current photo shown"
                : "no file selected"}
            </span>
          </div>
          <input
            id="onboarding-photo-upload"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            className="sr-only"
            onChange={async (e) => {
              const input = e.target;
              const f = input.files?.[0] ?? null;
              clearError("photo");
              if (!f) return;
              // Any photo straight off a phone (HEIC, 10 MB and up) is drawn
              // again here at 1024 px and saved as a fresh JPEG or WebP, which
              // also leaves its location and camera data (EXIF) behind.
              try {
                const blob = await resizeImage(f, 1024, 0.85);
                if (!AVATAR_MIME_EXT[blob.type] || blob.size > MAX_AVATAR) throw new Error("bad output");
                const ext = AVATAR_MIME_EXT[blob.type];
                const file = new File([blob], `avatar.${ext}`, { type: blob.type });
                setPhotoFile(file);
                setPhotoUrl(URL.createObjectURL(file));
              } catch {
                setErrors((p) => ({
                  ...p,
                  photo:
                    "This browser couldn't open that photo. Try a JPEG or PNG, or take a screenshot of it and choose that.",
                }));
              } finally {
                input.value = "";
              }
            }}
          />
          {errors.photo && (
            <p className="mt-1 font-sans text-sm text-oxblood">{errors.photo}</p>
          )}
        </div>
      </div>

      <Field label="Full name" required error={errors.fullName}>
        <input
          className={fieldClass("fullName")}
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            clearError("fullName");
          }}
          placeholder="Your name"
        />
      </Field>

      <Field label="Email" required error={errors.email}>
        <input className={`${FIELD} opacity-60`} value={email} disabled />
      </Field>

      <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
        <Field label="Current city" required error={errors.city}>
          <input
            className={fieldClass("city")}
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              clearError("city");
            }}
            placeholder="Bengaluru"
          />
        </Field>
        <Field label="Country" required error={errors.country}>
          <select
            className={fieldClass("country")}
            value={country}
            onChange={(e) => {
              handleCountryChange(e.target.value);
              clearError("country");
            }}
          >
            <option value="">Select a country…</option>
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="State / Province">
          {country === "India" ? (
            <select
              className={FIELD}
              value={stateField}
              onChange={(e) => setStateField(e.target.value)}
            >
              <option value="">Select a state…</option>
              {INDIA_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : (
            <input
              className={FIELD}
              value={stateField}
              onChange={(e) => setStateField(e.target.value)}
              placeholder="State / Province"
            />
          )}
        </Field>
        <Field
          label={isStudent ? "Expected year of graduation" : "Year of graduation"}
          required
          error={errors.gradYear}
        >
          <input
            className={fieldClass("gradYear")}
            type="number"
            min={1946}
            max={thisYear + 6}
            value={gradYear}
            disabled={yearLocked}
            title={yearLocked ? "Locked after verification. Ask an admin to correct it." : undefined}
            onChange={(e) => {
              setGradYear(e.target.value);
              clearError("gradYear");
            }}
            placeholder={String(isStudent ? thisYear + 2 : thisYear - 5)}
          />
        </Field>
      </div>

      {isStudent && (
        <Field label="Passing-out date" required error={errors.passingOut}>
          <input
            className={fieldClass("passingOut")}
            type="date"
            value={passingOut}
            disabled={passingOutLocked}
            onChange={(e) => {
              setPassingOut(e.target.value);
              clearError("passingOut");
            }}
          />
          <p className="mt-1.5 font-sans text-xs leading-relaxed text-ink/70">
            The day your final results or convocation make you a graduate. On that date your
            membership changes from student to alumni automatically. Nothing else about your
            account changes, and an admin can correct the date if it moves.
          </p>
        </Field>
      )}

      <Field label="Branch / degree" required error={errors.branch}>
        <select
          className={fieldClass("branch")}
          value={branch}
          disabled={branchLocked}
          onChange={(e) => {
            setBranch(e.target.value);
            clearError("branch");
          }}
        >
          <option value="">Select a branch…</option>
          {BRANCHES.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        {branch === "Other" && (
          <input
            className={`${fieldClass("branch")} mt-3`}
            value={branchOther}
            disabled={branchLocked}
            onChange={(e) => {
              setBranchOther(e.target.value);
              clearError("branch");
            }}
            placeholder="Your branch / degree"
          />
        )}
      </Field>

      {!isStudent && (
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
          <Field label="Current company">
            <input
              className={FIELD}
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company"
            />
          </Field>
          <Field label="Role / title">
            <input
              className={FIELD}
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Software Engineer"
            />
          </Field>
          <Field label="Industry">
            <select
              className={FIELD}
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            >
              <option value="">Select an industry…</option>
              {INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>
                  {ind}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      <Field label={isStudent ? "What are you looking for?" : "Short bio"}>
        <textarea
          className={`${FIELD} min-h-[110px] resize-y`}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder={
            isStudent
              ? "The kind of guidance or field you're hoping to explore…"
              : "A line or two about you and your work."
          }
        />
      </Field>

      <Field label="LinkedIn URL" error={errors.linkedin}>
        <input
          className={fieldClass("linkedin")}
          type="text"
          inputMode="url"
          autoComplete="url"
          maxLength={LINKEDIN_URL_MAX}
          value={linkedin}
          onChange={(e) => {
            setLinkedin(e.target.value);
            clearError("linkedin");
          }}
          placeholder="https://linkedin.com/in/you"
        />
        <span className="mt-1.5 block font-sans text-xs text-ink/70">
          Optional. It stays private unless you turn on “LinkedIn link” under privacy settings below.
        </span>
      </Field>

      {/* Higher education — optional, repeatable (Master's, MBA, PhD, …). */}
      <div>
        <span className={LABEL}>Higher education</span>
        <p className="mt-1 font-sans text-xs text-ink/70">
          Any degrees beyond your BMSCE degree, optional.
        </p>
        {education.length > 0 && (
          <div className="mt-3 flex flex-col gap-3">
            {education.map((ed, i) => (
              <div
                key={i}
                className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_90px_auto]"
              >
                <input
                  className={FIELD}
                  value={ed.degree}
                  placeholder="Degree (e.g. MBA)"
                  onChange={(e) =>
                    setEducation((cur) =>
                      cur.map((x, j) =>
                        j === i ? { ...x, degree: e.target.value } : x
                      )
                    )
                  }
                />
                <input
                  className={FIELD}
                  value={ed.institution}
                  placeholder="Institution"
                  onChange={(e) =>
                    setEducation((cur) =>
                      cur.map((x, j) =>
                        j === i ? { ...x, institution: e.target.value } : x
                      )
                    )
                  }
                />
                <input
                  className={FIELD}
                  value={ed.year}
                  placeholder="Year"
                  inputMode="numeric"
                  onChange={(e) =>
                    setEducation((cur) =>
                      cur.map((x, j) =>
                        j === i ? { ...x, year: e.target.value } : x
                      )
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    setEducation((cur) => cur.filter((_, j) => j !== i))
                  }
                  className="rounded-sm border border-gold/50 px-3 py-2 font-sans text-xs font-medium uppercase tracking-[0.12em] text-ink/70 transition-colors hover:border-oxblood hover:text-oxblood"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() =>
            setEducation((cur) => [
              ...cur,
              { degree: "", institution: "", year: "" },
            ])
          }
          className="mt-3 rounded-sm border border-gold/50 px-4 py-2 font-sans text-xs font-medium uppercase tracking-[0.12em] text-ink/70 transition-colors hover:border-oxblood hover:text-oxblood"
        >
          + Add education
        </button>
      </div>

      {error && (
        <p className="rounded-sm border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood">
          {error}
        </p>
      )}

      {Object.keys(errors).length > 0 && (
        <p
          role="alert"
          className="rounded-xl border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood"
        >
          Please fill in the required fields marked above before continuing.
        </p>
      )}

      <div className={`flex items-center gap-4 ${editing && group ? "hidden" : ""}`}>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center rounded-sm bg-oxblood px-8 py-3.5 font-sans text-[13px] font-medium uppercase tracking-[0.14em] text-ivory transition-colors hover:bg-maroon disabled:opacity-60"
        >
          {saving ? "Saving…" : editing ? "Save changes" : "Finish"}
        </button>
        {!isStudent && !editing && initial?.verification_status !== "verified" && (
          <p className="font-sans text-sm text-ink/75">
            You&rsquo;ll be reviewed before appearing in the directory.
          </p>
        )}
      </div>
    </form>
  );
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block" data-error={error ? "true" : undefined}>
      <span className={LABEL}>
        {label}
        {required && <span className="text-oxblood"> *</span>}
      </span>
      <div className="mt-2">{children}</div>
      {error && (
        <p className="mt-1.5 font-sans text-sm text-oxblood">{error}</p>
      )}
    </label>
  );
}
