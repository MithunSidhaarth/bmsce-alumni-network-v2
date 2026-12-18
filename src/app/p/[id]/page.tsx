import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProfileShare } from "@/lib/shareCard";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

// The link people share for a member. The apps that unfurl links (WhatsApp,
// Gmail, Instagram, LinkedIn, X) cannot sign in, and the profile itself is for
// members only, so they read this page instead: it carries the preview card
// and then sends people on to the real profile.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const p = await getProfileShare(id);
  const title = p ? `${p.name} on the BMSCE Alumni Network` : "A BMSCE alum on the Network";
  const description = p
    ? [p.headline, p.klass].filter(Boolean).join(" · ") || "Once BMSCE. Always BMSCE. Join the Network to connect."
    : "Once BMSCE. Always BMSCE. Join the BMSCE Alumni Network to connect.";
  return {
    title,
    description,
    alternates: { canonical: `/p/${id}` },
    robots: { index: false, follow: false },
    openGraph: { title, description, type: "profile", url: `/p/${id}`, siteName: "BMSCE Alumni Network", locale: "en_IN" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function SharedProfile({ params }: Props) {
  const { id } = await params;
  // A malformed id can never name a profile, so 404 rather than serve a page.
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await getProfileShare(id);
  const to = `/directory/${id}`;
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-start justify-center gap-4 px-5 py-20">
      {/* Browsers go straight on; link previews read this page and stay. */}
      <meta httpEquiv="refresh" content={`0;url=${to}`} />
      <p className="label-mono text-tangerine">BMSCE Alumni Network</p>
      <h1 className="font-display text-[clamp(2rem,6vw,3rem)] leading-[0.98]">{p ? p.name : "A BMSCE alum"}</h1>
      {p && [p.headline, p.klass].filter(Boolean).length > 0 && <p className="text-lg text-ink/75">{[p.headline, p.klass].filter(Boolean).join(" · ")}</p>}
      <Link href={to} className="btn">
        Open profile
      </Link>
      <p className="text-sm text-ink/70">Profiles are for verified members. You will be asked to sign in.</p>
    </main>
  );
}
