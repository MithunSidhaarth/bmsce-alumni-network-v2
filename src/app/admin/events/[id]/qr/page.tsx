import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dayDate } from "@/lib/format";
import QrStudio from "../../QrStudio";

export const metadata: Metadata = {
  title: "Admin · QR and poster: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

const SITE = "https://bmscealumni.org";

export default async function EventQrPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, title, event_date")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string; event_date: string }>();
  if (!event) notFound();
  const { data: extra, error } = await supabase
    .from("events")
    .select("slug, checkin_enabled")
    .eq("id", id)
    .maybeSingle<{ slug: string | null; checkin_enabled: boolean | null }>();
  const slug = error ? null : extra?.slug ?? null;
  const url = slug ? `${SITE}/e/${slug}?src=qr` : null;

  return (
    <>
      <Link href="/admin/events" className="text-sm font-semibold text-ink/75 underline underline-offset-4 hover:text-ink">
        ← Events
      </Link>
      <div className="mt-4">
        <p className="label-mono text-accent">QR code and poster</p>
        <h1 className="mt-2 font-display text-[clamp(1.8rem,4vw,2.6rem)] leading-[1.02] tracking-tight text-ink">{event.title}</h1>
        <p className="mt-1 text-sm text-ink/75">{dayDate(event.event_date)}</p>
      </div>

      {!url ? (
        <div className="mt-8 rounded-2xl border border-dashed border-gold px-6 py-10 text-ink">
          <p className="font-display text-xl">This event has no short link yet.</p>
          <p className="mt-2 text-sm text-ink/75">
            {error ? "Apply migration 0052 first, then " : ""}Give it a short link in the event form, and switch on check-in so the QR code can mark attendance.
          </p>
          <Link href={`/admin/events/${id}/edit`} className="btn btn-sm mt-4">
            Edit the event
          </Link>
        </div>
      ) : (
        <>
          {!extra?.checkin_enabled && (
            <p className="mt-6 rounded-md border border-pin px-4 py-3 text-sm font-semibold text-ink">
              Check-in is switched off for this event: the QR code opens the event page, but nobody can mark attendance.
            </p>
          )}
          <div className="mt-8">
            <QrStudio url={url} fileBase={slug ?? "event"} />
          </div>
          <div className="mt-10 border-t border-ink/15 pt-6">
            <Link href={`/admin/events/${id}/poster`} className="btn">
              Open the printable poster (A4)
            </Link>
            <Link href={`/admin/events/${id}/attendance`} className="btn btn-ghost ml-3">
              Attendance and photos
            </Link>
          </div>
        </>
      )}
    </>
  );
}
