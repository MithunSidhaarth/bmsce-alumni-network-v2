import type { Metadata } from "next";

/**
 * Metadata for a public page: title, description, canonical URL and the
 * matching Open Graph and Twitter fields. A page's openGraph replaces the
 * root layout's as a whole, so the shared fields are repeated here.
 */
export function pageMeta({
  title,
  description,
  path,
  image = "/opengraph-image",
}: {
  title: string;
  description: string;
  path: string;
  image?: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: "BMSCE Alumni Network",
      type: "website",
      locale: "en_IN",
      images: [image],
    },
    twitter: { card: "summary_large_image", title, description },
  };
}
