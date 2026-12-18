import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

// Member-only and account areas, kept out of every crawler's index.
const MEMBER_PATHS = [
  "/admin",
  "/profile",
  "/onboarding",
  "/auth",
  "/careers/my-postings",
  // Sign-in-only pages: the member directory, member share pages, messages
  // and notifications. (/p/ pages also send noindex themselves.)
  "/directory",
  "/p/",
  "/messages",
  "/notifications",
];

// Answer engines and AI assistants, named explicitly so they are told the same
// thing as everyone else instead of falling back to a guess. They get the
// public pages and the same member-area disallows: the directory and member
// profiles stay closed to all of them.
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "PerplexityBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: MEMBER_PATHS },
      ...AI_CRAWLERS.map((userAgent) => ({ userAgent, allow: "/", disallow: MEMBER_PATHS })),
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
