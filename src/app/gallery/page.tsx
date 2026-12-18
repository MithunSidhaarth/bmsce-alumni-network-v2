import type { Metadata } from "next";
import Image from "next/image";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import Reveal from "@/components/Reveal";
import GalleryGrid from "@/components/GalleryGrid";
import { createClient } from "@/lib/supabase/server";
import type { GalleryPhoto } from "@/lib/types";
import { GALLERY_PAGE_SIZE, GALLERY_SELECT, GALLERY_SELECT_PLAIN, withYear, type GalleryRow } from "@/lib/gallery";
import { pageMeta } from "@/lib/pageMeta";
import Link from "next/link";
import { getMe } from "@/lib/me";
import EventPhotoGroups, { type EventGroup } from "./EventPhotoGroups";

export const metadata: Metadata = pageMeta({
  title: "Gallery: BMSCE Alumni Network",
  description: "Photos from the BMSCE campus in Bengaluru and from the Network's reunions and chapters around the world.",
  path: "/gallery",
});

export const dynamic = "force-dynamic";

// Where each cover print sits (back to front) and how far it is turned.
const PRINT_SPOTS = [
  "left-0 top-[6%] h-[62%] w-[58%] z-0",
  "right-0 top-0 h-[70%] w-[50%] z-10",
  "left-[22%] bottom-0 h-[58%] w-[56%] z-20",
];
const PRINT_TILTS = [-5, 4, -1.5];

type EventRef = { id: string; title: string; event_date: string };
type MemberPhotoRow = GalleryPhoto & { event_id: string; event: EventRef | EventRef[] | null };

export default async function GalleryPage() {
  const supabase = await createClient();
  const select = "id, image_url, thumbnail_url, caption, uploaded_by, uploaded_at";
  // The main grid is the association's own photographs. Members' photos from
  // events are grouped under their event below. Before migration 0052 there
  // is no "source" column: fall back to every photo.
  // The grid rows carry their event's date (for the year beside a caption)
  // when the join works; otherwise plain rows.
  let adminOnly = true;
  let { data, error } = await supabase
    .from("gallery_photos")
    .select(GALLERY_SELECT)
    .eq("source", "admin")
    .order("uploaded_at", { ascending: false })
    .range(0, GALLERY_PAGE_SIZE - 1)
    .returns<GalleryRow[]>();
  if (error) {
    ({ data, error } = await supabase
      .from("gallery_photos")
      .select(GALLERY_SELECT_PLAIN)
      .eq("source", "admin")
      .order("uploaded_at", { ascending: false })
      .range(0, GALLERY_PAGE_SIZE - 1)
      .returns<GalleryRow[]>());
  }
  if (error) {
    adminOnly = false;
    ({ data, error } = await supabase
      .from("gallery_photos")
      .select(GALLERY_SELECT_PLAIN)
      .order("uploaded_at", { ascending: false })
      .range(0, GALLERY_PAGE_SIZE - 1)
      .returns<GalleryRow[]>());
  }

  // Signed-in members also see photos members posted from events.
  const { me } = await getMe();
  let groups: EventGroup[] = [];
  if (adminOnly && me?.onboarded && !me.banned_at) {
    const { data: memberRows } = await supabase
      .from("gallery_photos")
      .select(`${select}, event_id, event:events(id, title, event_date)`)
      .eq("source", "member")
      .eq("hidden", false)
      .not("event_id", "is", null)
      .order("uploaded_at", { ascending: false })
      .limit(300)
      .returns<MemberPhotoRow[]>();
    const byEvent = new Map<string, EventGroup>();
    for (const r of memberRows ?? []) {
      const ev = Array.isArray(r.event) ? r.event[0] : r.event;
      if (!ev) continue;
      const g: EventGroup = byEvent.get(ev.id) ?? { id: ev.id, title: ev.title, eventDate: ev.event_date, photos: [] };
      g.photos.push({ id: r.id, image_url: r.image_url, thumbnail_url: r.thumbnail_url, caption: r.caption, uploaded_by: r.uploaded_by, uploaded_at: r.uploaded_at });
      byEvent.set(ev.id, g);
    }
    groups = [...byEvent.values()].sort((a, b) => (a.eventDate < b.eventDate ? 1 : -1));
  }

  // Surfaced instead of silently swallowed — an empty array from a query
  // error looks identical to a genuinely empty gallery otherwise.
  if (error) console.error("gallery_photos fetch failed:", error.message);

  const initialPhotos: GalleryPhoto[] = withYear(data ?? []);

  // The hero prints are the three OLDEST photos, not the newest, so they do
  // not repeat the first tiles of the grid below. With a small gallery
  // (everything fits on the first page) any pick would repeat a tile, so
  // only photos beyond the first row of the grid are used.
  let cover: GalleryPhoto[] = [];
  {
    let q = supabase.from("gallery_photos").select(GALLERY_SELECT_PLAIN);
    if (adminOnly) q = q.eq("source", "admin");
    const { data: oldest } = await q.order("uploaded_at", { ascending: true }).limit(3).returns<GalleryPhoto[]>();
    const firstRow = new Set(initialPhotos.slice(0, 10).map((p) => p.id));
    cover = (oldest ?? []).filter((p) => !firstRow.has(p.id));
  }
  const signedInMember = Boolean(me?.onboarded && !me.banned_at);

  return (
    <>
      <Nav />
      <main>
        <section id="top" className="overflow-hidden">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-6 pb-10 pt-16 md:px-10 md:pb-14 md:pt-24 lg:grid-cols-[1fr_minmax(0,30rem)]">
            <div>
              <Reveal>
                <Eyebrow>Gallery</Eyebrow>
              </Reveal>
              <Reveal delay={80}>
                <h1 className="slash mt-6 max-w-3xl font-display text-[clamp(2.5rem,7vw,5rem)] leading-[1.02] tracking-tight text-ink">
                  Moments from the Network.
                </h1>
              </Reveal>
              <Reveal delay={160}>
                <p className="mt-6 max-w-xl font-sans text-base leading-relaxed text-ink/70 md:text-lg">
                  From the 1946 gate to this year&rsquo;s festival day: campus,
                  chapters, reunions, and everything in between. Tap any photo
                  for a closer look.
                </p>
              </Reveal>
            </div>

            {/* Three of the oldest photos, laid on the page as pinned prints. */}
            {cover.length === 3 && (
              <Reveal delay={240}>
                <div aria-hidden="true" className="relative mx-auto aspect-[5/4] w-full max-w-[30rem]">
                  {cover.map((photo, i) => (
                    <figure
                      key={photo.id}
                      className={`pinned absolute rounded-print bg-white p-2.5 pb-8 shadow-[0_22px_38px_-18px_rgb(33_37_41/0.55)] ${PRINT_SPOTS[i]}`}
                      style={{ ["--tilt" as string]: `${PRINT_TILTS[i]}deg` }}
                    >
                      <span className={`tape ${i === 1 ? "tape-lime" : ""}`} />
                      <div className="relative h-full w-full overflow-hidden bg-ivory-dim">
                        <Image src={photo.thumbnail_url} alt="" fill sizes="(max-width: 1024px) 60vw, 18rem" className="object-cover" priority />
                      </div>
                    </figure>
                  ))}
                </div>
              </Reveal>
            )}
          </div>
        </section>

        {groups.length > 0 && <EventPhotoGroups groups={groups} />}

        {!signedInMember && adminOnly && (
          <section aria-labelledby="member-photos-title" className="border-t border-gold/30">
            <div className="mx-auto max-w-7xl px-6 py-10 md:px-10">
              <div className="sheet flex flex-col gap-4 rounded-2xl border border-ink/15 p-6 text-ink md:flex-row md:items-center md:justify-between md:p-8">
                <div className="max-w-xl">
                  <p className="label-mono text-ink/75">From members</p>
                  <h2 id="member-photos-title" className="mt-2 font-display text-2xl leading-tight text-ink">
                    Photos from events, posted by members.
                  </h2>
                  <p className="mt-2 font-sans text-base leading-relaxed text-ink/80">
                    Members share their own photos from Alumni Day, reunions and chapter meetups. They are visible to
                    signed-in members only.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-3">
                  <Link href={`/login?next=${encodeURIComponent("/gallery")}`} className="btn">
                    Sign in to see them
                  </Link>
                  <Link href="/join" className="btn btn-ghost">
                    Join the Network
                  </Link>
                </div>
              </div>
            </div>
          </section>
        )}

        <section className="border-t border-gold/30">
          <div className="mx-auto max-w-7xl px-6 py-12 md:px-10 md:py-16">
            <GalleryGrid
              initialPhotos={initialPhotos}
              initialHasMore={initialPhotos.length === GALLERY_PAGE_SIZE}
              adminOnly={adminOnly}
            />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
