import type { Metadata } from "next";
import HappeningAdmin from "./HappeningAdmin";
import { UPDATE_COLUMNS, type CampusUpdate } from "@/components/UpdateCard";
import { requireAdminPage } from "@/lib/staff";

export const metadata: Metadata = {
  title: "Campus updates · Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminHappeningPage() {
  const { supabase } = await requireAdminPage("/admin/happening");
  const { data } = await supabase
    .from("campus_updates")
    .select(UPDATE_COLUMNS)
    .order("published_at", { ascending: false })
    .returns<CampusUpdate[]>();
  return (
    <>
      <h1 className="slash font-display text-[clamp(2rem,5vw,3rem)] leading-[1.02] tracking-tight text-ink">
        Campus updates.
      </h1>
      <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/70">
        News from campus and alumni initiatives. Posts appear on the Events page and the home page.
      </p>
      <div className="mt-10">
        <HappeningAdmin items={data ?? []} />
      </div>
    </>
  );
}
