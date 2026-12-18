import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EventForm from "../../EventForm";
import { EXTRAS2_COLUMNS, EXTRAS_COLUMNS, type EventExtras, type EventExtras2 } from "@/lib/eventCheckin";
import { createClient } from "@/lib/supabase/server";
import type { EventRow } from "@/lib/types";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { featureOnWall, setEventChapter } from "../../../manage";

export const metadata: Metadata = {
  title: "Edit event: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select(
      "id, title, description, event_date, location, country, state, cover_image_url, rsvp_url, created_by, created_at"
    )
    .eq("id", id)
    .maybeSingle<EventRow>();
  if (!event) notFound();
  const [{ data: chapters }, { data: link }, extrasRes, extras2Res] = await Promise.all([
    supabase.from("chapters").select("id, name").eq("status", "active").order("name"),
    supabase.from("events").select("chapter_id").eq("id", id).maybeSingle(),
    // Check-in and invitation columns (migration 0052); absent before it.
    supabase.from("events").select(EXTRAS_COLUMNS).eq("id", id).maybeSingle<EventExtras>(),
    // End time and the venue-code and photo-approval switches (migration 0059).
    supabase.from("events").select(EXTRAS2_COLUMNS).eq("id", id).maybeSingle<EventExtras2>(),
  ]);
  const extras = extrasRes.error ? null : extrasRes.data;
  const extras2 = extras2Res.error ? null : extras2Res.data;

  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="slash font-display text-[clamp(2rem,5vw,3rem)] leading-[1.02] tracking-tight text-ink">
          Edit event.
        </h1>
        <Link
          href="/admin/events"
          className="font-sans text-[12px] font-medium uppercase tracking-[0.12em] text-oxblood underline decoration-accent underline-offset-4 hover:text-maroon"
        >
          ← All events
        </Link>
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href={`/admin/events/${id}/attendance`} className="btn btn-ghost btn-sm">Attendance and photos</Link>
        <Link href={`/admin/events/${id}/qr`} className="btn btn-ghost btn-sm">QR and poster</Link>
        <Link href={`/admin/events/${id}/venue`} className="btn btn-ghost btn-sm">Venue screen</Link>
        <Link href={`/events/${id}`} className="btn btn-ghost btn-sm">View the page</Link>
      </div>
      <div className="mt-10">
        <EventForm event={event} extras={extras} extras2={extras2} />
      </div>
      <div className="mt-10 grid gap-6 border-t border-ink/15 pt-8 sm:grid-cols-2">
        <AdminForm action={setEventChapter} hidden={{ id }} className="flex flex-wrap items-end gap-2">
          <label className="min-w-[12rem] flex-1">
            <span className="field-label">Hosting chapter</span>
            <select name="chapter_id" defaultValue={link?.chapter_id ?? ""} className="field">
              <option value="">Network-wide (no chapter)</option>
              {(chapters ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <Submit>Save chapter</Submit>
        </AdminForm>
        <AdminForm action={featureOnWall} hidden={{ source: "event", ref: id }} className="flex flex-wrap items-end gap-2">
          <p className="basis-full text-sm text-ink/70">Pin this event to The Wall as a ticket.</p>
          <Submit className="btn btn-ghost btn-sm">Add to The Wall</Submit>
        </AdminForm>
      </div>
    </>
  );
}
