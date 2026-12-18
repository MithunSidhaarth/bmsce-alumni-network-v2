"use client";

import { dateTime } from "@/lib/format";
import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createEvent, updateEvent } from "./actions";
import { COUNTRIES, INDIA_STATES } from "@/lib/constants";
import type { EventRow } from "@/lib/types";
import { said } from "@/lib/fail";
import { slugify } from "@/lib/format";
import { readPeople, readProgramme, type EventExtras, type EventExtras2 } from "@/lib/eventCheckin";

const FIELD =
  "w-full rounded-xl border border-gold/40 bg-ivory-dim/40 px-4 py-3 font-sans text-sm text-ink placeholder:text-ink/70 transition-colors focus:border-gold focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const LABEL =
  "font-sans text-xs font-medium uppercase tracking-[0.16em] text-ink/70";

// ISO -> datetime-local value in India Standard Time.
function toIstInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("sv-SE", { timeZone: "Asia/Kolkata" }).replace(" ", "T").slice(0, 16);
}
// datetime-local value, read as IST -> ISO.
function fromIstInput(v: string): string {
  if (!v) return "";
  const d = new Date(`${v}:00+05:30`);
  return isNaN(d.getTime()) ? "" : d.toISOString();
}
const lines = (rows: string[][]) => rows.map((r) => r.join(" | ").replace(/( \| )+$/, "")).join("\n");
const cells = (text: string, n: number) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const parts = l.split("|").map((x) => x.trim());
      while (parts.length < n) parts.push("");
      return parts.slice(0, n - 1).concat(parts.slice(n - 1).join(" | "));
    });

export default function EventForm({
  event,
  extras,
  extras2,
}: {
  event?: EventRow;
  extras?: EventExtras | null;
  /** Migration 0059's columns, when present. */
  extras2?: EventExtras2 | null;
}) {
  const router = useRouter();
  const editing = !!event;

  const [title, setTitle] = useState(event?.title ?? "");
  const [date, setDate] = useState(toIstInput(event?.event_date ?? null));
  const [endsAt, setEndsAt] = useState(toIstInput(extras2?.ends_at));
  const [location, setLocation] = useState(event?.location ?? "");
  const [country, setCountry] = useState(event?.country ?? "");
  const [stateField, setStateField] = useState(event?.state ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [coverImageUrl, setCoverImageUrl] = useState(
    event?.cover_image_url ?? ""
  );
  // One link: registration or more details (the older register_url is folded in).
  const [rsvpUrl, setRsvpUrl] = useState(extras?.register_url || event?.rsvp_url || "");

  // Check-in and invitation (migration 0052).
  const [slug, setSlug] = useState(extras?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(extras?.slug));
  const [featured, setFeatured] = useState(Boolean(extras?.featured));
  const [checkinEnabled, setCheckinEnabled] = useState(Boolean(extras?.checkin_enabled));
  const [opensAt, setOpensAt] = useState(toIstInput(extras?.checkin_opens_at));
  const [closesAt, setClosesAt] = useState(toIstInput(extras?.checkin_closes_at));
  const [subtitle, setSubtitle] = useState(extras?.subtitle ?? "");
  const [requiresCode, setRequiresCode] = useState(Boolean(extras2?.checkin_requires_code));
  const [photosNeedApproval, setPhotosNeedApproval] = useState(Boolean(extras2?.photos_need_approval));
  const [contactEmail, setContactEmail] = useState(extras?.contact_email ?? "");
  const [programmeText, setProgrammeText] = useState(
    lines(readProgramme(extras?.programme).map((p) => [p.time ?? "", p.title ?? "", p.note ?? ""]))
  );
  const [peopleText, setPeopleText] = useState(
    lines(readPeople(extras?.people).map((p) => [p.role ?? "", p.name ?? "", p.title ?? "", p.photo_url ?? ""]))
  );
  // The short link fills itself in from the title only for a new event, or
  // when attendance is switched on (it is what the QR code points to).
  const shownSlug = slugTouched ? slug : !editing || checkinEnabled ? slugify(title).slice(0, 60) : "";

  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const canSave = title.trim() && date && location.trim() && country;

  // Switching Country to/away from India changes what State means (a select
  // of Indian states vs. free text) — clear it so a stale value from the
  // other mode doesn't linger.
  const handleCountryChange = (value: string) => {
    const wasIndia = country === "India";
    const isIndia = value === "India";
    setCountry(value);
    if (wasIndia !== isIndia) setStateField("");
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (!canSave) {
      setError("Title, date, location, and country are required.");
      return;
    }
    const input = {
      title,
      description,
      // Every time on this form is India Standard Time.
      eventDate: fromIstInput(date),
      location,
      country,
      state: stateField,
      coverImageUrl,
      rsvpUrl,
      extras: {
        slug: shownSlug,
        featured,
        checkinEnabled,
        checkinOpensAt: fromIstInput(opensAt),
        checkinClosesAt: fromIstInput(closesAt),
        subtitle,
        registerUrl: "",
        contactEmail,
        endsAt: fromIstInput(endsAt),
        requiresCode,
        photosNeedApproval,
        programme: cells(programmeText, 3).map(([time, title, note]) => ({ time, title, note })),
        people: cells(peopleText, 4).map(([role, name, title, photo_url]) => ({ role, name, title, photo_url })),
      },
    };
    startTransition(async () => {
      try {
        if (editing) {
          await updateEvent(event!.id, input);
        } else {
          await createEvent(input);
        }
        router.push("/admin/events");
        router.refresh();
      } catch (err) {
        setError(said(err) ?? "Could not save.");
      }
    });
  };

  const previewDate = date && fromIstInput(date) ? dateTime(fromIstInput(date)) : "Date and time";

  return (
    <div className="grid grid-cols-1 gap-12 lg:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="flex flex-col gap-8">
        {/* Basics */}
        <div className="flex flex-col gap-6">
          <p className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-accent">
            Basics
          </p>
          <Field label="Event title" required>
            <input
              className={FIELD}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Bengaluru Chapter Reunion 2026"
            />
          </Field>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <Field label="Starts (IST)" required>
              <input
                className={FIELD}
                type="datetime-local"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Ends (IST)">
              <input
                className={FIELD}
                type="datetime-local"
                value={endsAt}
                min={date || undefined}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </Field>
            <Field label="Location" required>
              <input
                className={FIELD}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="BMSCE Campus, Basavanagudi"
              />
            </Field>
            <Field label="Country" required>
              <select
                className={FIELD}
                value={country}
                onChange={(e) => handleCountryChange(e.target.value)}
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
          </div>
        </div>

        {/* Details */}
        <div className="flex flex-col gap-6 border-t border-gold/25 pt-8">
          <p className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-accent">
            Details <span className="text-ink/70">(all optional)</span>
          </p>
          <Field label="Description">
            <textarea
              className={`${FIELD} min-h-[120px] resize-y`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's happening, who it's for, what to expect."
            />
          </Field>
          <Field label="Cover image URL">
            <input
              className={FIELD}
              type="url"
              value={coverImageUrl}
              onChange={(e) => setCoverImageUrl(e.target.value)}
              placeholder="https://…"
            />
          </Field>
          <Field label="Registration or details link">
            <input
              className={FIELD}
              type="url"
              value={rsvpUrl}
              onChange={(e) => setRsvpUrl(e.target.value)}
              placeholder="https://…"
            />
          </Field>
        </div>

        {/* Check-in and invitation */}
        <div className="flex flex-col gap-6 border-t border-gold/25 pt-8">
          <p className="font-sans text-xs font-medium uppercase tracking-[0.2em] text-accent">
            Attendance and invitation <span className="text-ink/70">(optional)</span>
          </p>
          <Field label="Short link (for the QR code)">
            <div className="flex items-center gap-2">
              <span className="shrink-0 font-mono text-sm text-ink/75">/e/</span>
              <input
                className={FIELD}
                value={shownSlug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
                }}
                placeholder="alumni-day-2026"
              />
            </div>
          </Field>
          <div className="flex flex-col gap-3">
            <label className="flex min-h-11 items-center gap-3 font-sans text-sm text-ink">
              <input type="checkbox" className="h-5 w-5 accent-[#016ed2]" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
              Featured: the formal invitation page, and the banner on the home page on the day and the day before
            </label>
            <label className="flex min-h-11 items-center gap-3 font-sans text-sm text-ink">
              <input type="checkbox" className="h-5 w-5 accent-[#016ed2]" checked={checkinEnabled} onChange={(e) => setCheckinEnabled(e.target.checked)} />
              Attendance: members can mark their attendance and post photos
            </label>
            {checkinEnabled && (
              <>
                <label className="flex min-h-11 items-center gap-3 font-sans text-sm text-ink">
                  <input type="checkbox" className="h-5 w-5 accent-[#016ed2]" checked={requiresCode} onChange={(e) => setRequiresCode(e.target.checked)} />
                  Require the venue code: attendance only counts when scanned from the Venue screen (or today&rsquo;s PIN)
                </label>
                <label className="flex min-h-11 items-center gap-3 font-sans text-sm text-ink">
                  <input type="checkbox" className="h-5 w-5 accent-[#016ed2]" checked={photosNeedApproval} onChange={(e) => setPhotosNeedApproval(e.target.checked)} />
                  Approve photos first: members&rsquo; photos stay hidden until an admin shows them
                </label>
              </>
            )}
          </div>
          {checkinEnabled && (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <Field label="Attendance opens (IST)">
                <input className={FIELD} type="datetime-local" value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
              </Field>
              <Field label="Attendance closes (IST)">
                <input className={FIELD} type="datetime-local" value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
              </Field>
              <p className="font-sans text-xs text-ink/75 sm:col-span-2">Leave both empty to keep attendance open for the whole event day (IST).</p>
            </div>
          )}
          <Field label="Subtitle">
            <input className={FIELD} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="13th Annual Alumni Day" />
          </Field>
          <Field label="Contact email">
            <input className={FIELD} type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="bmscealumni@bmsce.ac.in" />
          </Field>
          <Field label="Programme: one line each, time | item | note">
            <textarea
              className={`${FIELD} min-h-[120px] resize-y font-mono`}
              value={programmeText}
              onChange={(e) => setProgrammeText(e.target.value)}
              placeholder={"5:00 pm | Welcome address\n5:20 pm | Address by the Chief Guest | Main stage"}
            />
          </Field>
          <Field label="People: one line each, role | name | title or bio | photo URL">
            <textarea
              className={`${FIELD} min-h-[120px] resize-y font-mono`}
              value={peopleText}
              onChange={(e) => setPeopleText(e.target.value)}
              placeholder={"Chief Guest | Name | Designation and a line of bio | https://…\nPresided by | Name | Principal, BMSCE"}
            />
          </Field>
        </div>

        {error && (
          <p className="rounded-xl border border-oxblood/30 bg-paper px-4 py-3 font-sans text-sm text-oxblood">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-4 border-t border-gold/25 pt-6">
          <button
            type="submit"
            disabled={busy || !canSave}
            className="rounded-sm bg-oxblood px-8 py-3 font-sans text-[12px] font-medium uppercase tracking-[0.14em] text-ivory transition-colors hover:bg-maroon disabled:opacity-50"
          >
            {busy ? "Saving…" : editing ? "Save changes" : "Publish event"}
          </button>
          <button
            type="button"
            onClick={() => router.push("/admin/events")}
            className="font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-ink/70 underline decoration-accent underline-offset-4 hover:text-oxblood"
          >
            Cancel
          </button>
        </div>
      </form>

      {/* Live preview */}
      <aside className="lg:sticky lg:top-28 lg:self-start">
        <p className={LABEL}>Live preview</p>
        <div className="mt-3 flex flex-col overflow-hidden rounded-2xl border border-gold/25 bg-ivory-dim/60">
          {coverImageUrl && (
            <div className="aspect-[16/9] overflow-hidden bg-ivory-dim">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverImageUrl}
                alt="Preview of the event poster"
                className="h-full w-full object-cover"
              />
            </div>
          )}
          <div className="p-6">
            <span className="font-sans text-xs font-medium uppercase tracking-[0.16em] text-accent">
              {previewDate}
            </span>
            <h3 className="mt-3 font-display text-xl text-ink">
              {title || "Event title"}
            </h3>
            {location && (
              <p className="mt-1 font-sans text-sm text-ink/70">{location}</p>
            )}
            {description && (
              <p className="mt-3 font-sans text-sm leading-relaxed text-ink/70">
                {description}
              </p>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className={LABEL}>
        {label}
        {required && <span className="text-oxblood"> *</span>}
      </span>
      <div className="mt-2">{children}</div>
    </label>
  );
}
