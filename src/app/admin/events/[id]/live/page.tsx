import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import LiveBoard from "./LiveBoard";

export const metadata: Metadata = {
  title: "Admin · Projector: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

// The projector view: the count, batches as tiles, and who just arrived.
export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id, title")
    .eq("id", id)
    .maybeSingle<{ id: string; title: string }>();
  if (!event) notFound();
  return <LiveBoard eventId={event.id} title={event.title} />;
}
