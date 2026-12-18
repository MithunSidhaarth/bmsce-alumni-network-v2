"use client";

import { useMemo, useState } from "react";
import { qrSvg } from "@/lib/qrSvg";

const GEAR = "/brand/gear-on-ink.png";

async function gearDataUrl(): Promise<string> {
  const res = await fetch(GEAR);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** The event's QR code on screen, plus SVG and PNG downloads. */
export function QrImage({ url, className = "" }: { url: string; className?: string }) {
  // On screen the gear is loaded from the site; downloads embed it.
  const svg = useMemo(() => qrSvg(url, { logoHref: GEAR, title: url }), [url]);
  return <div className={className} role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function QrStudio({ url, fileBase }: { url: string; fileBase: string }) {
  const [busy, setBusy] = useState<"" | "svg" | "png">("");
  const [error, setError] = useState<string | null>(null);

  const standalone = async () => qrSvg(url, { logoHref: await gearDataUrl(), title: url });

  const downloadSvg = async () => {
    setBusy("svg");
    setError(null);
    try {
      save(new Blob([await standalone()], { type: "image/svg+xml" }), `${fileBase}-qr.svg`);
    } catch {
      setError("Could not build the SVG.");
    }
    setBusy("");
  };

  const downloadPng = async () => {
    setBusy("png");
    setError(null);
    try {
      const svg = await standalone();
      const src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("load"));
        img.src = src;
      });
      const size = 2048;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      URL.revokeObjectURL(src);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("png");
      save(blob, `${fileBase}-qr.png`);
    } catch {
      setError("Could not build the PNG. Try the SVG instead.");
    }
    setBusy("");
  };

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] md:items-start">
      <div className="keep-day rounded-box border border-ink/15 bg-white p-4 shadow-[var(--shadow-sheet)]">
        <QrImage url={url} className="[&>svg]:h-auto [&>svg]:w-full" />
      </div>
      <div>
        <p className="label-mono text-ink/75">Points to</p>
        <p className="mt-1 break-all font-mono text-sm text-ink">{url}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className="btn" onClick={downloadSvg} disabled={busy !== ""}>
            {busy === "svg" ? "Preparing…" : "Download SVG"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={downloadPng} disabled={busy !== ""}>
            {busy === "png" ? "Preparing…" : "Download PNG (2048 px)"}
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm font-semibold text-pin">
            {error}
          </p>
        )}
        <p className="mt-5 max-w-md text-sm text-ink/75">
          Error correction is set to high, so the gear in the middle does not get in the way. Print it at least 3 cm
          wide, on white, and test it with a phone before printing many copies.
        </p>
      </div>
    </div>
  );
}

export function PrintButton() {
  return (
    <button type="button" className="btn" onClick={() => window.print()}>
      Print or save as PDF
    </button>
  );
}
