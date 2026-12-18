import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { clockTime, dayDate } from "@/lib/format";
import { PrintButton, QrImage } from "../../QrStudio";

export const metadata: Metadata = {
  title: "Admin · Poster: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

const SITE = "https://bmscealumni.org";

// Only the poster prints: the admin chrome around it is hidden on paper.
const PRINT_CSS = `
@page { size: A4 portrait; margin: 0; }
@media print {
  html, body { background: #ffffff !important; }
  body * { visibility: hidden !important; }
  .a4-poster, .a4-poster * { visibility: visible !important; }
  .a4-poster { position: absolute !important; left: 0; top: 0; margin: 0 !important; box-shadow: none !important; }
}
.a4-poster { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

export default async function PosterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, title, event_date, location")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string; event_date: string; location: string | null }>();
  if (!event) notFound();
  const { data: extra, error } = await supabase
    .from("events")
    .select("slug, subtitle, contact_email")
    .eq("id", id)
    .maybeSingle<{ slug: string | null; subtitle: string | null; contact_email: string | null }>();
  const slug = error ? null : extra?.slug ?? null;
  if (!slug) {
    return (
      <p className="text-ink">
        Give this event a short link first.{" "}
        <Link href={`/admin/events/${id}/edit`} className="font-semibold underline">
          Edit the event
        </Link>
      </p>
    );
  }
  const url = `${SITE}/e/${slug}?src=qr`;
  const shortUrl = `bmscealumni.org/e/${slug}`;
  const steps = [
    { n: "1", t: "Scan", d: "Point your phone camera at the code." },
    { n: "2", t: "Sign in", d: "With Google, LinkedIn or your email. New here? Join in a minute." },
    { n: "3", t: "Tap \u201cI\u2019m here\u201d", d: "You are on the wall for your batchmates to see." },
  ];

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Link href={`/admin/events/${id}/qr`} className="text-sm font-semibold text-ink/75 underline underline-offset-4 hover:text-ink">
          ← QR code
        </Link>
        <PrintButton />
        <p className="text-sm text-ink/75">A4 portrait. In the print dialog, turn on background graphics and set margins to none.</p>
      </div>

      <div className="overflow-x-auto pb-6">
        <article
          className="a4-poster keep-day relative mx-auto flex flex-col overflow-hidden bg-white text-[#212529] shadow-[var(--shadow-lift)]"
          style={{ width: "210mm", height: "297mm" }}
        >
          {/* Header band */}
          <header className="relative px-[16mm] pb-[12mm] pt-[14mm] text-white" style={{ background: "linear-gradient(160deg, #2f2543 0%, #2f2543 55%, #212529 100%)" }}>
            <div className="flex items-center justify-between gap-6">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-white.png" alt="BMSCE Alumni Network" style={{ height: "14mm", width: "auto" }} />
              <p className="text-right font-mono text-[9pt] uppercase tracking-[0.18em] text-white/85">
                B.M.S. College of Engineering
                <br />
                Alumni Association
              </p>
            </div>
            {extra?.subtitle && (
              <p className="mt-[10mm] font-serif text-[20pt] italic text-[#7cc4f0]">{extra.subtitle}</p>
            )}
            <h1 className={`${extra?.subtitle ? "mt-[2mm]" : "mt-[10mm]"} font-display text-[52pt] font-extrabold leading-[0.95] tracking-tight`}>
              {event.title}
            </h1>
            <p className="mt-[4mm] font-serif text-[22pt] italic text-white">Welcome home.</p>
            <div className="mt-[7mm] flex flex-wrap gap-x-[8mm] gap-y-[2mm] border-t border-white/30 pt-[5mm] font-sans text-[12pt] text-white">
              <span className="font-semibold">{dayDate(event.event_date)}</span>
              <span>{clockTime(event.event_date)}</span>
              {event.location && <span>{event.location}</span>}
            </div>
            <span aria-hidden="true" className="absolute bottom-0 left-0 h-[2.5mm] w-full" style={{ background: "linear-gradient(90deg, #c8312c 0 33%, #016ed2 33% 100%)" }} />
          </header>

          {/* QR */}
          <div className="flex flex-1 flex-col items-center justify-center px-[16mm]">
            <p className="font-mono text-[11pt] uppercase tracking-[0.24em] text-[#c8312c]">Scan to check in</p>
            <div className="mt-[5mm] rounded-[6mm] border-[0.6mm] border-[#dadde2] p-[3mm]" style={{ width: "112mm" }}>
              <QrImage url={url} className="[&>svg]:h-auto [&>svg]:w-full" />
            </div>
            <p className="mt-[5mm] font-mono text-[13pt] font-medium text-[#212529]">{shortUrl}</p>
          </div>

          {/* Steps */}
          <ol className="grid grid-cols-3 gap-[6mm] border-t border-[#dadde2] px-[16mm] py-[9mm]">
            {steps.map((s) => (
              <li key={s.n}>
                <span className="flex h-[11mm] w-[11mm] items-center justify-center rounded-full bg-[#016ed2] font-display text-[16pt] font-extrabold text-white">
                  {s.n}
                </span>
                <p className="mt-[3mm] font-display text-[15pt] font-bold leading-tight text-[#212529]">{s.t}</p>
                <p className="mt-[1.5mm] font-sans text-[10pt] leading-snug text-[#50555b]">{s.d}</p>
              </li>
            ))}
          </ol>

          <footer className="flex items-center justify-between bg-[#f3f5f8] px-[16mm] py-[5mm] font-sans text-[9.5pt] text-[#50555b]">
            <span>Post a photo after you check in: it goes to the Gallery.</span>
            {extra?.contact_email && <span>{extra.contact_email}</span>}
          </footer>
        </article>
      </div>
    </>
  );
}
