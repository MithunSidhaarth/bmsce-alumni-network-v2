"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { said } from "@/lib/fail";
import Icon from "@/components/v2/Icon";

// ---------------------------------------------------------------------------
// Proof of being a BMSCE student or alum, for members who did not sign up with
// a college address. Files go to the PRIVATE `verification-proofs` bucket, in
// the member's own folder; only they and the admin team can open them, and
// they are deleted once an admin approves the member.
// ---------------------------------------------------------------------------

export type ProofKind = "id_card" | "fee_receipt" | "transcript" | "other";

export const PROOF_KIND_LABEL: Record<ProofKind, string> = {
  id_card: "College ID card",
  fee_receipt: "Fee receipt",
  transcript: "Transcript or marks card",
  other: "Other proof",
};

const KINDS: { value: ProofKind; label: string; hint: string }[] = [
  { value: "id_card", label: "ID card", hint: "College or alumni card, name visible" },
  { value: "fee_receipt", label: "Fee receipt", hint: "Any semester" },
  { value: "transcript", label: "Transcript", hint: "Or a marks card" },
  {
    value: "other",
    label: "Something else",
    hint: "Degree certificate, a letter",
  },
];

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};
const ACCEPT = Object.keys(MIME_EXT).join(",") + ",.heic,.heif";
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
export const MAX_PROOF_FILES = 5;

type Doc = {
  id: string;
  kind: ProofKind;
  path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
};

type Item =
  | {
      state: "uploading";
      key: string;
      name: string;
      kind: ProofKind;
      size: number;
      preview: string | null;
    }
  | {
      state: "done";
      key: string;
      doc: Doc;
      preview: string | null;
      fresh: boolean;
    };

// Some browsers leave HEIC files untyped; fall back to the extension.
function mimeOf(f: File): string {
  if (f.type) return f.type === "image/jpg" ? "image/jpeg" : f.type;
  const ext = f.name.split(".").pop()?.toLowerCase();
  if (ext === "heic") return "image/heic";
  if (ext === "heif") return "image/heif";
  return "";
}

// The browser shows JPEG/PNG/WebP inline; HEIC and PDF get a paper icon.
const previewable = (mime: string) =>
  mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";

function size(n: number) {
  return n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ProofUploader({
  userId,
  onCountChange,
  compact,
}: {
  userId: string;
  onCountChange?: (count: number) => void;
  /** Tighter layout for the profile page. */
  compact?: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [kind, setKind] = useState<ProofKind>("id_card");
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const camera = useRef<HTMLInputElement | null>(null);

  const doneCount = items.filter((i) => i.state === "done").length;
  useEffect(() => {
    if (!loading) onCountChange?.(doneCount);
  }, [doneCount, loading, onCountChange]);

  // Files already uploaded, with short-lived links for their thumbnails.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { data } = await supabase
          .from("verification_documents")
          .select(
            "id, kind, path, file_name, mime_type, size_bytes, created_at",
          )
          .eq("member_id", userId)
          .order("created_at", { ascending: true })
          .returns<Doc[]>();
        const docs = data ?? [];
        const imgs = docs
          .filter((d) => previewable(d.mime_type))
          .map((d) => d.path);
        const urls = new Map<string, string>();
        if (imgs.length) {
          const { data: signed } = await supabase.storage
            .from("verification-proofs")
            .createSignedUrls(imgs, 600);
          for (const s of signed ?? [])
            if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
        }
        if (!live) return;
        setItems(
          docs.map((d) => ({
            state: "done",
            key: d.id,
            doc: d,
            preview: urls.get(d.path) ?? null,
            fresh: false,
          })),
        );
      } catch {
        // Offline or blocked: start empty; uploads still report their own errors.
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [supabase, userId]);

  const add = useCallback(
    async (files: File[]) => {
      setError(null);
      const room = MAX_PROOF_FILES - items.length;
      if (room <= 0) {
        setError(
          `You can upload up to ${MAX_PROOF_FILES} files. Remove one first.`,
        );
        return;
      }
      const picked = files.slice(0, room);
      if (files.length > room)
        setError(
          `Only the first ${room} file${room === 1 ? "" : "s"} were added: the limit is ${MAX_PROOF_FILES}.`,
        );

      for (const f of picked) {
        const mime = mimeOf(f);
        const ext = MIME_EXT[mime];
        if (!ext) {
          setError(
            `${f.name} is not a photo or PDF. Use JPEG, PNG, WebP, HEIC or PDF.`,
          );
          continue;
        }
        if (f.size > MAX_PROOF_BYTES) {
          setError(`${f.name} is ${size(f.size)}. Files must be under 10 MB.`);
          continue;
        }
        const key = crypto.randomUUID();
        const preview = previewable(mime) ? URL.createObjectURL(f) : null;
        const fileKind = kind;
        setItems((xs) => [
          ...xs,
          {
            state: "uploading",
            key,
            name: f.name,
            kind: fileKind,
            size: f.size,
            preview,
          },
        ]);

        const path = `${userId}/${key}.${ext}`;
        try {
          const { error: upErr } = await supabase.storage
            .from("verification-proofs")
            .upload(path, f, { contentType: mime, upsert: false });
          if (upErr) throw upErr;
          const { data: row, error: rowErr } = await supabase
            .from("verification_documents")
            .insert({
              member_id: userId,
              kind: fileKind,
              path,
              file_name: f.name.slice(0, 200) || `proof.${ext}`,
              mime_type: mime,
              size_bytes: f.size,
            })
            .select(
              "id, kind, path, file_name, mime_type, size_bytes, created_at",
            )
            .single<Doc>();
          if (rowErr || !row) {
            await supabase.storage.from("verification-proofs").remove([path]);
            throw rowErr ?? new Error("Could not save the file.");
          }
          setItems((xs) =>
            xs.map((x) =>
              x.key === key
                ? { state: "done", key, doc: row, preview, fresh: true }
                : x,
            ),
          );
        } catch (e) {
          setItems((xs) => xs.filter((x) => x.key !== key));
          setError(said(e) ?? `Could not upload ${f.name}. Please try again.`);
        }
      }
    },
    [items.length, kind, supabase, userId],
  );

  const remove = async (item: Extract<Item, { state: "done" }>) => {
    setError(null);
    const before = items;
    setItems((xs) => xs.filter((x) => x.key !== item.key));
    const { error: rowErr } = await supabase
      .from("verification_documents")
      .delete()
      .eq("id", item.doc.id);
    if (rowErr) {
      setItems(before);
      setError(said(rowErr) ?? "Could not remove that file.");
      return;
    }
    await supabase.storage.from("verification-proofs").remove([item.doc.path]);
  };

  const full = items.length >= MAX_PROOF_FILES;

  return (
    <div className="flex flex-col gap-5">
      {/* What is it? */}
      <fieldset>
        <legend className="field-label">What are you uploading?</legend>
        <div
          className={`grid gap-2.5 ${compact ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}
        >
          {KINDS.map((k) => (
            <label key={k.value} className="ob-card-choice !p-3.5">
              <input
                type="radio"
                name="proof-kind"
                checked={kind === k.value}
                onChange={() => setKind(k.value)}
              />
              <span className="flex items-center justify-between gap-2">
                <span className="font-display text-base leading-tight">
                  {k.label}
                </span>
                <span
                  aria-hidden="true"
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-all duration-200 ${
                    kind === k.value
                      ? "scale-100 border-blue bg-blue text-white"
                      : "scale-90 border-ink/50 text-transparent"
                  }`}
                >
                  <Icon name="check" className="h-3 w-3" />
                </span>
              </span>
              <span className="mt-1 block text-xs text-ink/70">{k.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* Drop zone */}
      <div
        role="button"
        tabIndex={full ? -1 : 0}
        aria-disabled={full}
        aria-label="Upload a photo or PDF"
        onClick={() => !full && input.current?.click()}
        onKeyDown={(e) => {
          if (!full && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            input.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!full) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!full) add(Array.from(e.dataTransfer.files));
        }}
        className={`proof-drop group ${over ? "is-over" : ""} ${full ? "is-full" : ""}`}
      >
        <span className="proof-drop-icon" aria-hidden="true">
          <Icon name={full ? "check" : "plus"} className="h-5 w-5" />
        </span>
        <span className="mt-3 block font-display text-lg">
          {full ? (
            "That's the maximum."
          ) : over ? (
            "Drop it here."
          ) : (
            <>
              Drop a photo or PDF, or{" "}
              <span className="text-blue underline decoration-blue/40 underline-offset-4">
                browse
              </span>
            </>
          )}
        </span>
        <span className="mt-1 block text-xs text-ink/70">
          {full
            ? "Remove a file to add another."
            : `${PROOF_KIND_LABEL[kind]} · JPEG, PNG, HEIC or PDF · up to 10 MB`}
        </span>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (fs.length) add(fs);
          }}
        />
      </div>

      {/* Phones: open the camera straight away. The drop zone above still
          offers the photo library and files (PDFs included). */}
      {!full && (
        <div className="-mt-2 flex sm:hidden">
          <button
            type="button"
            onClick={() => camera.current?.click()}
            className="btn btn-ghost w-full justify-center"
          >
            <Icon name="image" className="h-4 w-4" /> Take a photo of it
          </button>
          <input
            ref={camera}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (fs.length) add(fs);
            }}
          />
        </div>
      )}

      {/* Files */}
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-ink/70">
          <span className="ob-spinner" aria-hidden="true" /> Checking for files
          you already sent…
        </p>
      ) : (
        items.length > 0 && (
          <ul className="flex flex-col gap-2.5" aria-live="polite">
            {items.map((it) => {
              const name = it.state === "done" ? it.doc.file_name : it.name;
              const k = it.state === "done" ? it.doc.kind : it.kind;
              const bytes = it.state === "done" ? it.doc.size_bytes : it.size;
              return (
                <li key={it.key} className="proof-item">
                  <span className="proof-thumb">
                    {it.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={it.preview}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Icon name="book" className="h-5 w-5 text-ink/70" />
                    )}
                    {it.state === "uploading" && (
                      <span className="absolute inset-0 grid place-items-center bg-ivory/70">
                        <span className="ob-spinner" aria-hidden="true" />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {name}
                    </span>
                    <span className="block text-xs text-ink/70">
                      {PROOF_KIND_LABEL[k]} · {size(bytes)}
                      {it.state === "uploading" ? " · Uploading…" : ""}
                    </span>
                  </span>
                  {it.state === "done" ? (
                    <>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full bg-forest/10 px-2.5 py-1 text-[0.6875rem] font-semibold text-forest ${
                          it.fresh
                            ? "motion-ok:animate-[chip-in_0.45s_var(--ease-pop)_both]"
                            : ""
                        }`}
                      >
                        <Icon name="check" className="h-3 w-3" /> Sent
                      </span>
                      <button
                        type="button"
                        onClick={() => remove(it)}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink/70 transition-colors duration-150 hover:bg-pin/10 hover:text-pin focus-visible:outline-2 focus-visible:outline-blue"
                        aria-label={`Remove ${name}`}
                      >
                        <Icon name="trash" className="h-4 w-4" />
                      </button>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-pin/30 bg-pin/5 px-4 py-3 text-sm text-pin"
        >
          {error}
        </p>
      )}

      <p className="flex items-start gap-2.5 text-xs leading-relaxed text-ink/70">
        <Icon name="lock" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink/70" />
        <span>
          Only the admin team can open these files, through links that expire in
          minutes. Nobody else in the Network can see them, and they are deleted
          as soon as you are approved.
        </span>
      </p>
    </div>
  );
}
