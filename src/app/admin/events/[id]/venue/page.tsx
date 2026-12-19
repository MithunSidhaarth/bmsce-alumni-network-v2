import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import VenueScreen from "./VenueScreen";

export const metadata: Metadata = {
  title: "Admin · Venue screen: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

// A full-screen page for a laptop or TV at the entrance: a QR code that
// changes every 30 seconds. Scanning it marks attendance as "venue". The
// admin layout has already checked the caller; the database checks again.
export default async function VenuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, title, slug")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string; slug: string | null }>();
  if (!event) notFound();
  const { data: req } = await supabase
    .from("events")
    .select("checkin_requires_code")
    .eq("id", id)
    .maybeSingle<{ checkin_requires_code: boolean | null }>();

  return (
    <VenueScreen
      eventId={event.id}
      title={event.title}
      slug={event.slug}
      requiresCode={Boolean(req?.checkin_requires_code)}
    />
  );
}
