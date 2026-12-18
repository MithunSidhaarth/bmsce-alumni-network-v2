"use client";

// Client-side resize/compress via <canvas>, run entirely in the browser
// before upload. This is what keeps gallery uploads fast and reliable at
// scale: the raw photo (which can be 10-20MB straight off a phone) never
// leaves the browser or hits a server — only the already-small derivative
// blob gets uploaded to storage. `createImageBitmap`'s `imageOrientation:
// "from-image"` option auto-applies EXIF rotation so photos don't come out
// sideways.
//
// WebP where the browser can encode it. Safari (macOS and iOS) cannot: its
// canvas quietly hands back a PNG, several MB at 1600 px. There we fall
// back to JPEG, and the blob's type says so: use `imageExtension(blob)` and
// `blob.type` for the file name and content type.

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    // Older Safari: no createImageBitmap options. An <img> applies EXIF
    // orientation itself in every current browser.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        done: () => URL.revokeObjectURL(url),
      };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error("This photo could not be opened. Try a JPEG or PNG, or take a screenshot of it.");
    }
  }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function resizeImage(
  file: File,
  maxDimension: number,
  quality: number
): Promise<Blob> {
  const img = await decode(file);

  const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    img.done();
    throw new Error("Canvas is not supported in this browser.");
  }
  ctx.drawImage(img.source, 0, 0, width, height);
  img.done();

  let blob = await encode(canvas, "image/webp", quality);
  if (!blob || blob.type !== "image/webp") {
    blob = await encode(canvas, "image/jpeg", quality);
  }
  if (!blob) throw new Error("Could not encode the resized image.");
  return blob;
}

/** "webp" or "jpg", from what resizeImage actually produced. */
export function imageExtension(blob: Blob): "webp" | "jpg" {
  return blob.type === "image/webp" ? "webp" : "jpg";
}

// Tuned for a gallery: thumbnails cover a small grid tile, medium covers a
// full-viewport lightbox without ever needing the raw original.
export const THUMBNAIL_MAX_DIMENSION = 400;
export const THUMBNAIL_QUALITY = 0.7;
export const MEDIUM_MAX_DIMENSION = 1600;
export const MEDIUM_QUALITY = 0.82;
