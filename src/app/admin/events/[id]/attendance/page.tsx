import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { clockTime, dayDate } from "@/lib/format";
import { batchSummary, sourceLabel, type AdminAttendee } from "@/lib/eventCheckin";
import AdminForm, { Submit } from "@/components/v2/admin/AdminForm";
import { deleteEventPhoto, setEventPhotoHidden } from "../../photoActions";
import { removeCheckin } from "../../attendanceActions";
import WalkIn from "../../WalkIn";

type AdminPhoto = {
  id: string;
  thumbnail_url: string;
  image_url: string;
  caption: string | null;
  hidden: boolean;
  uploaded_at: string;
  uploader: { full_name: string | null } | null;
};

export const metadata: Metadata = {
  title: "Admin · Attendance: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

const SOURCE_STYLE: Record<string, string> = {
  Venue: "bg-[#e3f3e8] text-[#1d5e33]",
  Desk: "bg-[#e6effa] text-[#0b4f94]",
  Self: "bg-[#fdf1d8] text-[#7a4b00]",
};

function SourceTag({ source }: { source: string | null }) {
  const label = sourceLabel(source);
  return (
    <span className={`keep-day inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${SOURCE_STYLE[label]}`}>{label}</span>
  );
}

function RemoveButton({ eventId, member, name }: { eventId: string; member: string; name: string | null }) {
  return (
    <AdminForm action={removeCheckin} hidden={{ event: eventId, member }}>
      <Submit className="btn btn-ghost btn-sm min-h-10" confirm={`Remove ${name || "this member"}'s attendance? This is logged.`}>
        Remove
      </Submit>
    </AdminForm>
  );
}

// Who marked their attendance at an event. The admin layout has already
// checked the caller; admin_event_attendance() checks again in the database.
export default async function AttendancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();

  const { data: event } = await supabase
    .from("events")
    .select("id, title, event_date")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string; event_date: string }>();
  if (!event) notFound();

  const { data, error } = await supabase.rpc("admin_event_attendance", { p_event: id });
  const rows = (Array.isArray(data) ? data : []) as AdminAttendee[];
  const { data: photoRows } = await supabase
    .from("gallery_photos")
    .select("id, thumbnail_url, image_url, caption, hidden, uploaded_at, uploader:profiles!gallery_photos_uploaded_by_fkey(full_name)")
    .eq("event_id", id)
    .eq("source", "member")
    .order("uploaded_at", { ascending: false })
    .returns<AdminPhoto[]>();
  const photos = photoRows ?? [];
  const waiting = photos.filter((p) => p.hidden).length;

  const bySource = { Venue: 0, Desk: 0, Self: 0 };
  for (const r of rows) bySource[sourceLabel(r.source)] += 1;
  const batches = batchSummary(rows);

  return (
    <>
      <Link href="/admin/events" className="inline-flex min-h-11 items-center text-sm font-semibold text-ink/75 underline underline-offset-4 hover:text-ink">
        ← Events
      </Link>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-accent">Attendance</p>
          <h1 className="mt-1 font-display text-[clamp(1.8rem,4vw,2.6rem)] leading-[1.02] tracking-tight text-ink [overflow-wrap:anywhere]">{event.title}</h1>
          <p className="mt-1 text-sm text-ink/75">{dayDate(event.event_date)}</p>
        </div>
        <p className="text-right">
          <span className="block font-display text-5xl font-extrabold leading-none text-ink">{rows.length}</span>
          <span className="text-sm text-ink/75">here</span>
        </p>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link href={`/admin/events/${id}/venue`} className="btn btn-sm min-h-11">Venue screen</Link>
        <Link href={`/admin/events/${id}/live`} className="btn btn-ghost btn-sm min-h-11">Projector</Link>
        <a href={`/admin/events/${id}/attendance/csv`} className="btn btn-ghost btn-sm min-h-11" download>
          Download CSV
        </a>
      </div>

      {rows.length > 0 && (
        <dl className="mt-6 grid grid-cols-3 gap-3 sm:max-w-lg">
          {(["Venue", "Desk", "Self"] as const).map((k) => (
            <div key={k} className="rounded-box border border-ink/15 bg-paper px-3 py-3">
              <dt className="text-sm text-ink/75">{k === "Venue" ? "Venue code" : k === "Desk" ? "At the desk" : "Self-reported"}</dt>
              <dd className="font-display text-2xl font-bold text-ink">{bySource[k]}</dd>
            </div>
          ))}
        </dl>
      )}
      {bySource.Self > 0 && (
        <p className="mt-2 max-w-2xl text-sm text-ink/75">
          &ldquo;Self-reported&rdquo; means the member marked their attendance without the venue screen&rsquo;s code (for example from the poster QR), so it doesn&rsquo;t prove they were on campus.
        </p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <WalkIn eventId={id} checkedIn={rows.map((r) => r.member_id)} />
        {batches.length > 0 && (
          <section className="rounded-box border border-ink/15 bg-paper p-4 sm:p-5">
            <h2 className="font-display text-xl text-ink">By batch</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {batches.map((b) => (
                <li key={b.year ?? "none"} className="rounded-full border border-ink/20 px-3 py-1 text-sm text-ink">
                  <span className="font-semibold">{b.year ?? "No year"}</span> · {b.count}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {error ? (
        <p role="alert" className="mt-8 text-sm text-pin">
          Could not load attendance: {error.message}. Has migration 0052 been applied?
        </p>
      ) : rows.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-ink/25 px-6 py-12 text-center text-ink/75">Nobody has marked their attendance yet.</p>
      ) : (
        <>
          {/* Phones: one card each. */}
          <ul className="mt-8 flex flex-col gap-3 md:hidden">
            {rows.map((r, i) => (
              <li key={r.member_id} className="rounded-box border border-ink/15 bg-paper p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/p/${r.member_id}`} className="font-semibold text-ink underline-offset-4 hover:underline [overflow-wrap:anywhere]">
                      {i + 1}. {r.full_name || "Unnamed member"}
                    </Link>
                    <p className="mt-0.5 text-sm text-ink/75 [overflow-wrap:anywhere]">{r.email || "No email"}</p>
                    <p className="mt-0.5 text-sm text-ink/75">
                      {[r.branch, r.graduation_year].filter(Boolean).join(" · ") || "No batch"} · {clockTime(r.checked_in_at)}
                    </p>
                  </div>
                  <SourceTag source={r.source} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <span className="text-sm text-ink/75">{r.verification_status || "unverified"}</span>
                  <RemoveButton eventId={id} member={r.member_id} name={r.full_name} />
                </div>
              </li>
            ))}
          </ul>

          {/* Wider screens: a table. */}
          <div className="mt-8 hidden overflow-x-auto rounded-box border border-ink/15 md:block">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-ivory-dim text-ink/80">
                <tr>
                  <th className="px-4 py-3 font-semibold">#</th>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Batch</th>
                  <th className="px-4 py-3 font-semibold">Branch</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">How</th>
                  <th className="px-4 py-3 font-semibold">Time</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/10">
                {rows.map((r, i) => (
                  <tr key={r.member_id}>
                    <td className="px-4 py-2.5 text-ink/75">{i + 1}</td>
                    <td className="px-4 py-2.5 font-semibold">
                      <Link href={`/p/${r.member_id}`} className="hover:underline">{r.full_name || "Unnamed member"}</Link>
                    </td>
                    <td className="px-4 py-2.5">{r.email || "None"}</td>
                    <td className="px-4 py-2.5">{r.graduation_year ?? "None"}</td>
                    <td className="px-4 py-2.5">{r.branch || "None"}</td>
                    <td className="px-4 py-2.5">{r.verification_status || "unverified"}</td>
                    <td className="px-4 py-2.5"><SourceTag source={r.source} /></td>
                    <td className="whitespace-nowrap px-4 py-2.5">{clockTime(r.checked_in_at)}</td>
                    <td className="px-4 py-1.5 text-right"><RemoveButton eventId={id} member={r.member_id} name={r.full_name} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <section className="mt-12 border-t border-ink/15 pt-8">
        <h2 className="font-display text-2xl text-ink">Photos from members ({photos.length})</h2>
        <p className="mt-1 text-sm text-ink/75">
          {waiting > 0 ? `${waiting} hidden or waiting for approval. ` : ""}Hidden photos are seen by admins and the person who posted them. Deleting removes the files too.
        </p>
        {photos.length === 0 ? (
          <p className="mt-4 text-sm text-ink/75">None yet.</p>
        ) : (
          <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((p) => (
              <li key={p.id} className="keep-day rounded-box border border-ink/15 bg-white p-2 text-[#212529]">
                <a href={p.image_url} target="_blank" rel="noopener noreferrer" className="block aspect-square overflow-hidden rounded-md bg-[#f3f5f8]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumbnail_url} alt={p.caption ?? ""} loading="lazy" className={`h-full w-full object-cover ${p.hidden ? "grayscale" : ""}`} />
                </a>
                <p className="mt-2 text-xs font-semibold">{p.uploader?.full_name || "A member"}</p>
                {p.caption && <p className="mt-0.5 line-clamp-2 text-xs">{p.caption}</p>}
                {p.hidden && <p className="mt-1 text-xs font-semibold text-[#c8312c]">Hidden or awaiting approval</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <AdminForm action={setEventPhotoHidden} hidden={{ id: p.id, event: id, hidden: !p.hidden }}>
                    <Submit className="btn btn-ghost btn-sm">{p.hidden ? "Approve and show" : "Hide"}</Submit>
                  </AdminForm>
                  <AdminForm action={deleteEventPhoto} hidden={{ id: p.id, event: id }}>
                    <Submit className="btn btn-danger btn-sm" confirm="Delete this photo for good?">Delete</Submit>
                  </AdminForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
