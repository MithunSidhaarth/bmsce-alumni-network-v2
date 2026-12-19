"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { createClient } from "@/lib/supabase/client";
import GalleryLightbox from "./GalleryLightbox";
import type { GalleryPhoto } from "@/lib/types";
import { GALLERY_PAGE_SIZE, GALLERY_SELECT, GALLERY_SELECT_PLAIN, photoYearLabel, withYear, type GalleryRow } from "@/lib/gallery";

export default function GalleryGrid({
  initialPhotos,
  initialHasMore,
  adminOnly = false,
}: {
  initialPhotos: GalleryPhoto[];
  initialHasMore: boolean;
  /** Leave out members' event photos (they are shown grouped by event). */
  adminOnly?: boolean;
}) {
  const [photos, setPhotos] = useState(initialPhotos);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadingRef = useRef(false);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !hasMore) return;
    loadingRef.current = true;
    setLoadingMore(true);

    const supabase = createClient();
    const from = photos.length;
    const to = from + GALLERY_PAGE_SIZE - 1;
    const fetchPage = (select: string) => {
      let query = supabase.from("gallery_photos").select(select);
      if (adminOnly) query = query.eq("source", "admin");
      return query.order("uploaded_at", { ascending: false }).range(from, to).returns<GalleryRow[]>();
    };
    let { data, error } = await fetchPage(GALLERY_SELECT);
    // Without the event join (for example if events are not readable), still show the photos.
    if (error) ({ data, error } = await fetchPage(GALLERY_SELECT_PLAIN));
    if (error) console.error("gallery_photos fetch failed:", error.message);

    const batch: GalleryPhoto[] = withYear(data ?? []);
    setPhotos((cur) => [...cur, ...batch]);
    setHasMore(batch.length === GALLERY_PAGE_SIZE);
    setLoadingMore(false);
    loadingRef.current = false;
  }, [hasMore, photos.length, adminOnly]);

  // Infinite scroll: fetch the next batch only once the sentinel at the
  // bottom of the grid actually scrolls into view — nothing beyond the
  // current batch is fetched or rendered until then.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { rootMargin: "800px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [loadMore]);

  if (photos.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-gold/40 bg-ivory-dim/40 px-6 py-20 text-center">
        <p className="font-display text-xl italic text-ink">
          No photos yet.
        </p>
        <p className="mx-auto mt-3 max-w-sm font-sans text-sm leading-relaxed text-ink/70">
          Check back soon. This fills up as photos are added.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Bento mosaic instead of a flat uniform grid — every 6th tile runs
          big and every 4th runs wide, so the eye has somewhere to land
          instead of scanning a plain checkerboard. grid-flow-dense lets
          smaller tiles fill in around the bigger ones automatically. */}
      <div className="grid auto-rows-[120px] grid-cols-2 gap-3 [grid-auto-flow:dense] sm:auto-rows-[150px] sm:grid-cols-3 md:auto-rows-[170px] md:grid-cols-4 lg:auto-rows-[190px] lg:grid-cols-5">
        {photos.map((photo, i) => {
          const big = i % 6 === 0;
          const wide = !big && i % 4 === 0;
          return (
            <button
              key={photo.id}
              type="button"
              onClick={() => setOpenIndex(i)}
              aria-label={
                photo.caption
                  ? `Open photo: ${photo.caption}${photoYearLabel(photo) ? `, ${photoYearLabel(photo)}` : ""}`
                  : "Open photo"
              }
              style={{ animationDelay: `${(i % 12) * 45}ms` }}
              className={`group relative motion-ok:animate-fade-up overflow-hidden rounded-xl bg-ivory-dim ${
                big
                  ? "col-span-2 row-span-2"
                  : wide
                    ? "col-span-2 row-span-1"
                    : "col-span-1 row-span-1"
              }`}
            >
              <Image
                src={photo.thumbnail_url}
                alt={photo.caption ?? ""}
                fill
                sizes={big ? "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 40vw" : "(max-width: 640px) 50vw, (max-width: 768px) 33vw, (max-width: 1024px) 25vw, 20vw"}
                className="object-cover transition-transform duration-500 group-hover:scale-110"
                // Only the first row needs eager loading; next/image lazy-loads
                // (native loading="lazy") everything else by default.
                priority={i < 5}
              />
              {/* The caption reveals on hover/focus so the mosaic stays clean
                  at rest. Big tiles on touch screens (no hover) keep theirs
                  showing. The only date shown is the year of the photo's
                  event, when it has one: uploaded_at is when a photo was
                  added, not when it was taken. */}
              {(photo.caption || photoYearLabel(photo)) && (
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-brand-ink/85 via-brand-ink/10 to-transparent p-3 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100 md:p-4 ${
                    big ? "[@media(hover:none)]:opacity-100" : ""
                  }`}
                >
                  {photoYearLabel(photo) && <p className="label-mono text-white">{photoYearLabel(photo)}</p>}
                  {photo.caption && (
                    <p className={`line-clamp-2 font-display italic leading-snug text-white ${big ? "text-base md:text-lg" : "text-sm"}`}>
                      {photo.caption}
                    </p>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Sentinel: fires the next fetch when it scrolls near the viewport;
          renders nothing itself. */}
      <div ref={sentinelRef} className="h-1 w-full" aria-hidden="true" />

      {loadingMore && (
        <p className="mt-6 text-center font-sans text-xs font-medium uppercase tracking-[0.2em] text-ink/70">
          Loading more…
        </p>
      )}

      {openIndex !== null && (
        <GalleryLightbox
          photos={photos}
          index={openIndex}
          onClose={() => setOpenIndex(null)}
          onIndexChange={setOpenIndex}
          onNeedMore={hasMore ? loadMore : undefined}
        />
      )}
    </div>
  );
}
