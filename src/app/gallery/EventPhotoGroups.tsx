"use client";

import { useState } from "react";
import Link from "next/link";
import GalleryLightbox from "@/components/GalleryLightbox";
import { longDate } from "@/lib/format";
import type { GalleryPhoto } from "@/lib/types";

export type EventGroup = { id: string; title: string; eventDate: string; photos: GalleryPhoto[] };

/** Members' photos from events, one strip per event. Signed-in members only. */
export default function EventPhotoGroups({ groups }: { groups: EventGroup[] }) {
  const [open, setOpen] = useState<{ g: number; i: number } | null>(null);
  return (
    <section className="border-t border-gold/30" aria-label="Photos from events">
      <div className="mx-auto max-w-7xl px-6 py-12 md:px-10 md:py-16">
        <p className="label-mono text-accent">From members</p>
        <h2 className="mt-3 font-display text-3xl leading-[1.05] text-ink md:text-4xl">Photos from events</h2>
        <div className="mt-8 grid gap-12">
          {groups.map((g, gi) => (
            <div key={g.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="font-display text-xl text-ink">
                  <Link href={`/events/${g.id}`} className="underline decoration-accent underline-offset-4 hover:no-underline">
                    {g.title}
                  </Link>
                </h3>
                <span className="label-mono text-ink/75">
                  {longDate(g.eventDate)} · {g.photos.length} {g.photos.length === 1 ? "photo" : "photos"}
                </span>
              </div>
              <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {g.photos.map((p, i) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setOpen({ g: gi, i })}
                      className="block aspect-square w-full overflow-hidden rounded-md bg-ivory-dim"
                      aria-label={p.caption ? `Open photo: ${p.caption}` : "Open photo"}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.thumbnail_url} alt={p.caption ?? ""} loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      {open && (
        <GalleryLightbox
          photos={groups[open.g].photos}
          index={open.i}
          onClose={() => setOpen(null)}
          onIndexChange={(i) => setOpen({ g: open.g, i })}
        />
      )}
    </section>
  );
}
