import { encodeQr } from "@/lib/qr";

// The Network's QR code: round dots in a blue-to-dusk wash, rounded finder
// eyes in Network Blue with BMSCE Red pupils, and the BMSCE gear on a white
// disc in the middle. Error correction is HIGH, and the disc covers under 7%
// of the symbol, well inside what level H can recover.

export const QR_BLUE = "#016ed2";
export const QR_DUSK = "#2f2543";
export const QR_RED = "#c8312c";

const U = 10; // viewBox units per module
const QUIET = 4; // modules of white around the code

export function qrSvg(text: string, opts: { logoHref?: string | null; title?: string } = {}): string {
  const { size, modules } = encodeQr(text, "H");
  const full = (size + QUIET * 2) * U;
  const o = QUIET * U;

  // Centre disc: diameter about 28% of the symbol (area ≈ 6%).
  const discModules = Math.max(5, Math.floor(size * 0.28));
  const discR = (discModules / 2) * U;
  const c = o + (size * U) / 2;

  const inFinder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= size - 7 && y < 7) || (x < 7 && y >= size - 7);

  const dots: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules[y][x] || inFinder(x, y)) continue;
      const cx = o + x * U + U / 2;
      const cy = o + y * U + U / 2;
      if (Math.hypot(cx - c, cy - c) < discR + U * 0.6) continue;
      dots.push(`<circle cx="${cx}" cy="${cy}" r="${(U * 0.47).toFixed(2)}"/>`);
    }
  }

  const eye = (mx: number, my: number) => {
    const x = o + mx * U;
    const y = o + my * U;
    return (
      `<rect x="${x + U / 2}" y="${y + U / 2}" width="${6 * U}" height="${6 * U}" rx="${1.2 * U}" fill="none" stroke="${QR_BLUE}" stroke-width="${U}"/>` +
      `<rect x="${x + 2 * U}" y="${y + 2 * U}" width="${3 * U}" height="${3 * U}" rx="${0.6 * U}" fill="${QR_RED}"/>`
    );
  };

  const logo = opts.logoHref
    ? `<circle cx="${c}" cy="${c}" r="${discR}" fill="#ffffff"/>` +
      `<image href="${opts.logoHref}" x="${c - discR * 0.84}" y="${c - discR * 0.84}" width="${discR * 1.68}" height="${discR * 1.68}" preserveAspectRatio="xMidYMid meet"/>`
    : `<circle cx="${c}" cy="${c}" r="${discR}" fill="#ffffff"/>` +
      `<circle cx="${c}" cy="${c}" r="${discR * 0.8}" fill="${QR_DUSK}"/>` +
      `<circle cx="${c}" cy="${c}" r="${discR * 0.32}" fill="none" stroke="#ffffff" stroke-width="${U * 0.9}"/>`;

  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="${full}" height="${full}" shape-rendering="geometricPrecision">` +
    title +
    `<defs><linearGradient id="qr-wash" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${QR_BLUE}"/><stop offset="1" stop-color="${QR_DUSK}"/></linearGradient></defs>` +
    `<rect width="${full}" height="${full}" rx="${U * 2}" fill="#ffffff"/>` +
    `<g fill="url(#qr-wash)">${dots.join("")}</g>` +
    eye(0, 0) +
    eye(size - 7, 0) +
    eye(0, size - 7) +
    logo +
    `</svg>`
  );
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[ch] as string);
}
