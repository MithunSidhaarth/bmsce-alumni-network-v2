import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

// Content-Security-Policy is set per-request in src/middleware.ts instead of
// here, because it needs a fresh nonce on every request to allow Next.js's
// inline/streaming scripts (RSC hydration payloads, etc.) without falling
// back to 'unsafe-inline'. A static header can't carry a per-request value.
// (An earlier version of this file tried covering that gap with
// `experimental.sri` — Subresource Integrity on external `<script src>`
// bundles — but SRI has no effect on CSP and grants inline scripts no
// allowance at all, so it didn't actually solve the problem.)
const securityHeaders = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  // Belt-and-suspenders for older browsers that don't support the CSP
  // frame-ancestors directive above; frame-ancestors 'none' supersedes it in
  // modern browsers.
  { key: "X-Frame-Options", value: "DENY" },
];

// Share cards and the ID card image read fonts, the logo or crest, and
// archive photographs from disk when they are drawn, so exactly those files
// are bundled with the routes that draw them (src/lib/og.tsx).
const FONTS = "./src/assets/og/*.ttf";
// ogCard(): fonts and the logo.
const CARD_FILES = [FONTS, "./public/brand/logo.png"];

// The site-wide card (src/app/opengraph-image.tsx) draws one archive photo:
// the newest square one. Work out which, the same way, so only that file is
// bundled rather than the whole 9 MB archive. Falls back to every archive JPEG
// if the data cannot be read.
function siteCardPhoto(): string[] {
  try {
    type Shot = { short_code: string; image_url: string | null; posted_at: string | null };
    const archive = JSON.parse(readFileSync("./src/data/instagram-archive.json", "utf8")) as Shot[];
    const sizes = JSON.parse(readFileSync("./src/data/instagram-sizes.json", "utf8")) as Record<string, number[]>;
    const blankSrc = readFileSync("./src/data/instagram-blank.ts", "utf8");
    const blank = new Set(Array.from(blankSrc.matchAll(/"([\w-]+)"/g), (m) => m[1]));
    const cover = archive
      .filter((p) => p.image_url && p.posted_at && sizes[p.short_code] && !blank.has(p.short_code))
      .filter((p) => Math.abs(sizes[p.short_code][0] / sizes[p.short_code][1] - 1) < 0.02)
      .sort((a, b) => (a.posted_at! < b.posted_at! ? 1 : -1))[0];
    if (cover?.image_url && /^\/instagram\/[\w-]+\.jpg$/.test(cover.image_url)) return [`./public${cover.image_url}`];
  } catch {
    // fall through
  }
  return ["./public/instagram/*.jpg"];
}

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/opengraph-image": [...CARD_FILES, ...siteCardPhoto()],
    // Any item on The Wall can be an archive photo: the JPEGs only, not the
    // WebP copies in public/instagram/w/.
    "/noticeboard/card/[id]": [...CARD_FILES, "./public/instagram/*.jpg"],
    "/blog/[slug]/opengraph-image": CARD_FILES,
    "/events/[id]/opengraph-image": CARD_FILES,
    // The ID card: fonts and the crest, no logo.
    "/profile/card": [FONTS, "./public/bmsce-crest.png"],
  },
  // Don't advertise the framework in the `X-Powered-By` response header —
  // minor info-disclosure that makes framework-specific CVEs easier to
  // shortlist against this site.
  poweredByHeader: false,
  // Development only: lets the dev server be opened as 127.0.0.1 as well as
  // localhost. Handy for a second, signed-out session next to a signed-in one.
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    // Gallery thumbnails/medium images live in Supabase Storage — next/image
    // needs the host allowlisted to optimize/serve them.
    remotePatterns: [
      {
        protocol: "https",
        hostname: new URL(
          process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://invalid.supabase.co"
        ).hostname,
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  experimental: {
    // Without this, a page fetched via client-side <Link> navigation can be
    // served from the router cache for up to 30s even though it reads
    // request-scoped state (the signed-in user) — so a page visited right
    // after signing in/out can flash the pre-auth version until a hard
    // reload. Every page here that depends on auth already opts into
    // per-request rendering (`export const dynamic = "force-dynamic"`); this
    // makes the client cache honor that instead of second-guessing it.
    // Sign-in is always a full page load and sign-out calls router.refresh(),
    // both of which reset this cache, so a short window is safe and makes
    // back/forward and repeat visits instant instead of re-showing a loader.
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },
  // The standalone /happening page was folded into /events.
  async redirects() {
    return [
      { source: "/happening", destination: "/events", permanent: true },
      // The newsletter archive now lives inside Blog & Insights.
      { source: "/newsletter", destination: "/blog#archive", permanent: false },
      { source: "/network", destination: "/directory", permanent: false },
      // The forum index was retired; discussions live in the home feed. Post
      // pages keep their /community/<id> addresses.
      { source: "/community", destination: "/?show=discussion", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // Archive photographs and app icons change rarely: a week in the
      // browser, and a stale copy is fine while a fresh one is fetched.
      {
        source: "/instagram/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }],
      },
      {
        source: "/icons/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" }],
      },
    ];
  },
};

export default nextConfig;
