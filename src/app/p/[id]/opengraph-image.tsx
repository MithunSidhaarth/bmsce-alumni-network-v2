import { OG_SIZE, ogCard } from "@/lib/og";
import { getProfileShare } from "@/lib/shareCard";

// The card a shared profile link shows: name, headline and class, no photo.
export const alt = "A member of the BMSCE Alumni Network";
export const size = OG_SIZE;
export const contentType = "image/png";

export default async function ProfileOg({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = await getProfileShare(id);
  return ogCard({
    eyebrow: p?.klass ?? "BMSCE Alumni Network",
    title: p?.name ?? "A BMSCE alum is on the Network",
    note: p?.headline ?? "Once BMSCE. Always BMSCE.",
  });
}
