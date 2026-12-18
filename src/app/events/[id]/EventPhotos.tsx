"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import GalleryLightbox from "@/components/GalleryLightbox";
import Icon from "@/components/v2/Icon";
import {
  MEDIUM_MAX_DIMENSION,
  MEDIUM_QUALITY,
  THUMBNAIL_MAX_DIMENSION,
  THUMBNAIL_QUALITY,
  resizeImage,
} from "@/lib/resizeImage";
import type { EventPhoto } from "@/lib/eventCheckin";

const BUCKET = "gallery-photos";

function storagePath(url: string): string | null {
  const i = url.indexOf(`/${BUCKET}/`);
  return i === -1 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split("?")[0]);
}

/**
 * "You're in! Want to post a picture of you here?" A native <dialog>: it
 * traps focus, closes on Escape and is announced as a modal. Opened right
 * after a check-in (`ask`) or from the "Post a photo" button (`pick`).
 */
export function PhotoDialog({
  open,
  mode,
  onClose,
  onPosted,
  supabase,
  eventId,
  userId,
}: {
  open: boolean;
  mode: "ask" | "pick";
  onClose: () => void;
  onPosted: () => void;
  supabase: SupabaseClient;
  eventId: string;
  userId: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setCaption("");
      setError(null);
      setBusy(false);
    }
  }, [open]);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) {
      setError("Choose a photo (JPEG, PNG, WebP or HEIC).");
      return;
    }
    setError(null);
    setFile(f);
  };

  const post = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const [medium, thumb] = await Promise.all([
        resizeImage(file, MEDIUM_MAX_DIMENSION, MEDIUM_QUALITY),
        resizeImage(file, THUMBNAIL_MAX_DIMENSION, THUMBNAIL_QUALITY),
      ]);
      const id = crypto.randomUUID();
      const path = `${eventId}/${userId}/${id}.webp`;
      const thumbPath = `${eventId}/${userId}/${id}-thumb.webp`;
      const bucket = supabase.storage.from(BUCKET);
      const up1 = await bucket.upload(path, medium, { contentType: "image/webp", upsert: false });
      if (up1.error) throw up1.error;
      const up2 = await bucket.upload(thumbPath, thumb, { contentType: "image/webp", upsert: false });
      if (up2.error) throw up2.error;
      const base = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://invalid.supabase.co").origin;
      const { error: rpcError } = await supabase.rpc("event_photo_add", {
        p_event: eventId,
        p_path: path,
        p_caption: caption.trim() || null,
        p_base: base,
      });
      if (rpcError) {
        await bucket.remove([path, thumbPath]);
        throw rpcError;
      }
      onPosted();
      onClose();
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setError(msg || "That photo did not upload. Please try again.");
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="photo-dialog-title"
      className="keep-day m-auto w-[min(32rem,calc(100vw-2rem))] rounded-box border border-ink/15 bg-white p-0 text-ink shadow-[var(--shadow-lift)] backdrop:bg-black/70"
    >
      <div className="p-6 sm:p-7">
        {mode === "ask" && !file ? (
          <>
            <p>
              <span className="stamp text-forest">
                <Icon name="check" className="h-3.5 w-3.5" /> You&rsquo;re in
              </span>
            </p>
            <h2 id="photo-dialog-title" className="mt-4 font-display text-[1.75rem] font-bold leading-tight">
              Want to post a picture of you here?
            </h2>
            <p className="mt-2 text-ink/75">It goes on this event&rsquo;s wall and in the Gallery, for members to see.</p>
          </>
        ) : (
          <h2 id="photo-dialog-title" className="font-display text-[1.6rem] font-bold leading-tight">
            Post a photo from the day
          </h2>
        )}

        <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={choose} />

        {file && preview && (
          <div className="mt-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Your photo, ready to post" className="max-h-72 w-full rounded-md bg-ivory-dim object-contain" />
            <label htmlFor="photo-caption" className="field-label mt-4">
              Caption (optional)
            </label>
            <input
              id="photo-caption"
              className="field"
              maxLength={200}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="With the class of 2004 at the gate"
            />
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm font-semibold text-pin">
            {error}
          </p>
        )}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-ghost min-h-12" onClick={onClose} disabled={busy}>
            {mode === "ask" && !file ? "Maybe later" : "Cancel"}
          </button>
          {file ? (
            <button type="button" className="btn min-h-12" onClick={post} disabled={busy}>
              {busy ? "Posting…" : "Post photo"}
            </button>
          ) : (
            <button type="button" className="btn min-h-12" onClick={() => input.current?.click()}>
              <Icon name="image" className="h-5 w-5" /> Add a photo
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}

/** The photographs members posted from the event, with a lightbox. */
export function PhotoWall({
  photos,
  userId,
  supabase,
  onChanged,
}: {
  photos: EventPhoto[];
  userId: string | null;
  supabase: SupabaseClient;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const remove = async (p: EventPhoto) => {
    if (!window.confirm("Delete this photo?")) return;
    setError(null);
    const { error: err } = await supabase.from("gallery_photos").delete().eq("id", p.id);
    if (err) {
      setError(err.message);
      return;
    }
    const paths = [storagePath(p.image_url), storagePath(p.thumbnail_url)].filter((x): x is string => Boolean(x));
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    onChanged();
  };

  if (photos.length === 0) return null;
  return (
    <div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {photos.map((p, i) => (
          <li key={p.id} className="relative overflow-hidden rounded-md bg-white p-1.5 pb-2 shadow-[var(--shadow-sheet)]">
            <button
              type="button"
              onClick={() => setOpen(i)}
              className="block aspect-square w-full overflow-hidden rounded-sm bg-ivory-dim"
              aria-label={p.caption ? `Open photo: ${p.caption}` : "Open photo"}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.thumbnail_url} alt={p.caption ?? ""} loading="lazy" className="h-full w-full object-cover" />
            </button>
            {p.caption && <p className="mt-1.5 line-clamp-2 px-1 text-xs leading-snug text-brand-ink">{p.caption}</p>}
            {userId && p.uploaded_by === userId && (
              <button
                type="button"
                onClick={() => remove(p)}
                className="mt-1 inline-flex min-h-9 items-center gap-1 px-1 text-xs font-semibold text-pin underline underline-offset-2"
              >
                <Icon name="trash" className="h-3.5 w-3.5" /> Delete
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-3 inline-block rounded-md bg-white px-3 py-2 text-sm font-semibold text-pin">
          {error}
        </p>
      )}
      {open !== null && (
        <GalleryLightbox photos={photos} index={open} onClose={() => setOpen(null)} onIndexChange={setOpen} />
      )}
    </div>
  );
}
