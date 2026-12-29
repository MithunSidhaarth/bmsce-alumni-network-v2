import type { MetadataRoute } from "next";
import { getBlogEnabled, getCareersEnabled } from "@/lib/settings";
import { DEPARTMENTS } from "@/data/departments";

// Rebuild the sitemap hourly so an admin toggling Blog or Careers shows up
// without waiting for the next deploy.
export const revalidate = 3600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

// Public, indexable pages only. Member-only areas (the feed, forum, chapters'
// posts, messages, profiles, admin) are intentionally left out.
const ROUTES = [
  "",
  "/about",
  "/campus",
  "/notable-alumni",
  "/events",
  "/chapters",
  "/departments",
  "/noticeboard",
  "/gallery",
  "/faqs",
  "/press",
  "/give-back",
  "/leadership",
  "/login",
  "/join",
  "/privacy",
  "/terms",
];

// Only advertised while Careers is enabled: otherwise these redirect to the
// "not available" gate, so they stay out of the sitemap entirely.
// Same for Blog & Insights while an admin has it hidden.
const BLOG_ROUTE = "/blog";

const CAREERS_ROUTES = ["/careers/jobs", "/careers/internships", "/careers/mentorship"];

type Row = { slug: string; updated_at?: string };

// Published articles and active chapters, read with the public key. Row Level
// Security only returns what a signed-out visitor may see.
async function publicRows(table: string, query: string): Promise<Row[]> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return [];
    const res = await fetch(`${url}/rest/v1/${table}?${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      next: { revalidate: 3600 },
    });
    return res.ok ? ((await res.json()) as Row[]) : [];
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const [careersEnabled, blogEnabled, articles, chapters] = await Promise.all([
    getCareersEnabled(),
    getBlogEnabled(),
    publicRows("articles", "select=slug,updated_at&status=eq.published&order=published_at.desc&limit=500"),
    publicRows("chapters", "select=slug&status=eq.active&limit=500"),
  ]);
  const routes = [...ROUTES, ...(blogEnabled ? [BLOG_ROUTE] : []), ...(careersEnabled ? CAREERS_ROUTES : [])];
  return [
    // No lastModified on the fixed routes: it would only ever say "now", and a
    // lastmod that is always the build time teaches Google to ignore the field.
    // Pages that really change carry a date from the database instead.
    ...routes.map((path) => ({
      url: `${siteUrl}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.7,
    })),
    ...(blogEnabled ? articles : []).map((a) => ({
      url: `${siteUrl}/blog/${a.slug}`,
      lastModified: a.updated_at ? new Date(a.updated_at) : now,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...chapters.map((c) => ({
      url: `${siteUrl}/chapters/${c.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
    // One page per branch, from the file the pages themselves read, so the
    // sitemap can never advertise a department page that does not exist.
    ...DEPARTMENTS.map((d) => ({
      url: `${siteUrl}/departments/${d.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
