"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import GalleryLightbox from "@/components/GalleryLightbox";
import Icon from "@/components/v2/Icon";
import {
  MEDIUM_MAX_DIMENSION,
  MEDIUM_QUALITY,
  THUMBNAIL_MAX_DIMENSION,
  THUMBNAIL_QUALITY,
  imageExtension,
  resizeImage,
} from "@/lib/resizeImage";
import { friendlyError, PHOTO_LIMIT, type EventPhoto } from "@/lib/eventCheckin";

const BUCKET = "gallery-photos";

function storagePath(url: string): string | null {
  const i = url.indexOf(`/${BUCKET}/`);
  return i === -1 ? null : decodeURIComponent(url.slice(i + BUCKET.length + 2).split("?")[0]);
}

/**
 * "You're in! Want to post a picture of you here?" A native <dialog>: it
 * traps focus and is announced as a modal. On phones it is a bottom sheet;
 * it is dark in both themes, so it never flashes white in a dark hall.
 * Opened right after a check-in (`ask`) or from "Post a photo" (`pick`).
 * While a photo is uploading it cannot be closed (Escape is ignored).
 */
export function PhotoDialog({
  open,
  mode,
  onClose,
  onPosted,
  supabase,
  eventId,
  userId,
  posted,
  needsApproval = false,
}: {
  open: boolean;
  mode: "ask" | "pick";
  onClose: () => void;
  onPosted: (pending: boolean) => void;
  supabase: SupabaseClient;
  eventId: string;
  userId: string;
  /** How many photos this member has already posted for the event. */
  posted: number;
  /** Member photos wait for an admin before they show. */
  needsApproval?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const selfie = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  const left = Math.max(0, PHOTO_LIMIT - posted);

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
      setDone(false);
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

  const close = () => {
    if (busyRef.current) return;
    onClose();
  };

  const choose = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!f) return;
    if (f.type && !/^image\//.test(f.type)) {
      setError("Choose a photo (JPEG, PNG, WebP or HEIC).");
      return;
    }
    if (f.size > 40 * 1024 * 1024) {
      setError("That file is too large. Choose a photo under 40 MB.");
      return;
    }
    setError(null);
    setFile(f);
  };

  const post = async () => {
    if (!file || busy) return;
    if (left <= 0) {
      setError(`You have posted ${PHOTO_LIMIT} photos for this event, which is the limit.`);
      return;
    }
    setBusy(true);
    busyRef.current = true;
    setError(null);
    const bucket = supabase.storage.from(BUCKET);
    const uploaded: string[] = [];
    try {
      const [medium, thumb] = await Promise.all([
        resizeImage(file, MEDIUM_MAX_DIMENSION, MEDIUM_QUALITY),
        resizeImage(file, THUMBNAIL_MAX_DIMENSION, THUMBNAIL_QUALITY),
      ]);
      const id = crypto.randomUUID();
      const base = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://invalid.supabase.co").origin;

      const send = async (ext: string) => {
        const path = `${eventId}/${userId}/${id}.${ext}`;
        const thumbPath = `${eventId}/${userId}/${id}-thumb.${ext}`;
        const up1 = await bucket.upload(path, medium, { contentType: medium.type || "image/jpeg", upsert: false });
        if (up1.error) throw up1.error;
        uploaded.push(path);
        const up2 = await bucket.upload(thumbPath, thumb, { contentType: thumb.type || "image/jpeg", upsert: false });
        if (up2.error) throw up2.error;
        uploaded.push(thumbPath);
        return supabase.rpc("event_photo_add", {
          p_event: eventId,
          p_path: path,
          p_caption: caption.trim() || null,
          p_base: base,
        });
      };

      const ext = imageExtension(medium);
      let { error: rpcError } = await send(ext);
      // A database without migration 0059 accepts only .webp names. The
      // bytes are still JPEG and their content type says so.
      if (rpcError && ext === "jpg" && /path is not allowed/i.test(rpcError.message)) {
        await bucket.remove(uploaded.splice(0));
        ({ error: rpcError } = await send("webp"));
      }
      if (rpcError) throw rpcError;
      uploaded.length = 0;
      busyRef.current = false;
      setBusy(false);
      onPosted(needsApproval);
      if (needsApproval) setDone(true);
      else onClose();
    } catch (e) {
      // Never leave half an upload behind.
      if (uploaded.length) await bucket.remove(uploaded).catch(() => undefined);
      setError(friendlyError(e, "That photo did not upload. Please try again."));
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        // Escape while uploading would lose track of the upload.
        if (busyRef.current) e.preventDefault();
      }}
      aria-labelledby="photo-dialog-title"
      aria-busy={busy}
      className="keep-dark mb-0 mt-auto w-full max-w-none rounded-t-[1.25rem] border-0 bg-brand-ink p-0 text-white shadow-[var(--shadow-lift)] backdrop:bg-black/75 sm:m-auto sm:w-[min(32rem,calc(100vw-2rem))] sm:rounded-box sm:border sm:border-white/15"
    >
      <div className="max-h-[88dvh] overflow-y-auto px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:p-7">
        <span aria-hidden="true" className="mx-auto mb-4 block h-1.5 w-12 rounded-full bg-white/40 sm:hidden" />
        {done ? (
          <>
            <h2 id="photo-dialog-title" className="font-display text-[1.6rem] font-bold leading-tight">
              Thanks! Your photo is in.
            </h2>
            <p className="mt-2 text-white/85">It will appear on the wall once an organiser approves it.</p>
            <div className="mt-6 flex">
              <button type="button" className="btn btn-paper min-h-12 w-full sm:w-auto" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            {mode === "ask" && !file ? (
              <>
                <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">
                  <Icon name="check" className="h-4 w-4" /> You&rsquo;re in
                </p>
                <h2 id="photo-dialog-title" className="mt-3 font-display text-[1.75rem] font-bold leading-tight">
                  Want to post a picture of you here?
                </h2>
                <p className="mt-2 text-white/85">
                  It goes on this event&rsquo;s wall and in the Gallery, for members to see.
                  {needsApproval ? " An organiser approves photos before they show." : ""}
                </p>
              </>
            ) : (
              <h2 id="photo-dialog-title" className="font-display text-[1.6rem] font-bold leading-tight">
                Post a photo from the day
              </h2>
            )}

            <p className="mt-3 text-sm font-semibold text-white/85">
              {left > 0
                ? `You can post ${left} more ${left === 1 ? "photo" : "photos"} (${posted} of ${PHOTO_LIMIT} used).`
                : `${PHOTO_LIMIT} of ${PHOTO_LIMIT} posted: that is the limit for this event.`}
            </p>

            <input ref={selfie} type="file" accept="image/*" capture="user" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={choose} />
            <input ref={library} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={choose} />

            {file && preview && (
              <div className="mt-5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="Your photo, ready to post" className="max-h-64 w-full rounded-md bg-black/40 object-contain" />
                <label htmlFor="photo-caption" className="mt-4 block text-sm font-semibold text-white">
                  Caption (optional)
                </label>
                <input
                  id="photo-caption"
                  className="field mt-1.5"
                  maxLength={200}
                  value={caption}
                  disabled={busy}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="With the class of 2004 at the gate"
                />
              </div>
            )}

            {error && (
              <p role="alert" className="mt-4 rounded-md bg-white px-3 py-2 text-sm font-semibold text-pin">
                {error}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-3">
              {file ? (
                <>
                  <button type="button" className="btn btn-paper min-h-12" onClick={post} disabled={busy || left <= 0}>
                    {busy ? "Posting… keep this open" : "Post photo"}
                  </button>
                  <button
                    type="button"
                    className="btn min-h-12 border-white/60 bg-transparent text-white hover:bg-white/10"
                    onClick={() => setFile(null)}
                    disabled={busy}
                  >
                    Pick a different photo
                  </button>
                </>
              ) : left > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button type="button" className="btn btn-paper min-h-12" onClick={() => selfie.current?.click()}>
                    <Icon name="user" className="h-5 w-5" /> Take a selfie
                  </button>
                  <button
                    type="button"
                    className="btn min-h-12 border-white/60 bg-transparent text-white hover:bg-white/10"
                    onClick={() => library.current?.click()}
                  >
                    <Icon name="image" className="h-5 w-5" /> Choose a photo
                  </button>
                </div>
              ) : null}
              <button
                type="button"
                className="min-h-11 text-sm font-semibold text-white underline underline-offset-4 hover:no-underline disabled:opacity-60"
                onClick={close}
                disabled={busy}
              >
                {mode === "ask" && !file ? "Maybe later" : "Cancel"}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

/**
 * The photographs members posted from the event, with a lightbox. The open
 * photo is tracked by id, and the list is frozen while the lightbox is open,
 * so the wall's polling can neither swap the photo on screen nor crash it.
 */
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [frozen, setFrozen] = useState<EventPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const shown = frozen ?? photos;
  const index = useMemo(() => (openId ? shown.findIndex((p) => p.id === openId) : -1), [openId, shown]);

  const openPhoto = (id: string) => {
    setFrozen(photos);
    setOpenId(id);
  };
  const closePhoto = () => {
    setOpenId(null);
    setFrozen(null);
  };

  const remove = async (p: EventPhoto) => {
    if (!window.confirm("Delete this photo?")) return;
    setError(null);
    const { error: err } = await supabase.from("gallery_photos").delete().eq("id", p.id);
    if (err) {
      setError(friendlyError(err, "Could not delete that photo. Please try again."));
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
        {photos.map((p) => (
          <li key={p.id} className="relative overflow-hidden rounded-md bg-white p-1.5 pb-2 shadow-[var(--shadow-sheet)]">
            <button
              type="button"
              onClick={() => openPhoto(p.id)}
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
      {openId !== null && index >= 0 && (
        <GalleryLightbox
          photos={shown}
          index={index}
          onClose={closePhoto}
          onIndexChange={(i) => {
            const next = shown[i];
            if (next) setOpenId(next.id);
          }}
        />
      )}
    </div>
  );
}
