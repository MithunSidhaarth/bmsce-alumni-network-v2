import type { Metadata } from "next";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import NotableAlumni from "@/components/v2/landing/NotableAlumni";
import JsonLd, { personListLd } from "@/lib/seo";
import { notableAlumni } from "@/data/notableAlumni";

// Everyone the page shows (those without a portrait get a monogram card),
// so the markup and the page never disagree.
const shown = notableAlumni;

const TITLE = "Notable Alumni: BMSCE Alumni Network";
const DESCRIPTION =
  "BMSCE alumni who went on to play cricket for India, fly fighter jets, win National Film Awards, run companies, lead research and serve in public life.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/notable-alumni" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/notable-alumni",
    siteName: "BMSCE Alumni Network",
    type: "website",
    locale: "en_IN",
    images: ["/opengraph-image"],
  },
};

export default function NotableAlumniPage() {
  return (
    <>
      <Nav />
      <JsonLd data={personListLd(shown)} />
      <main>
        <NotableAlumni heading="h1" />
      </main>
      <Footer />
    </>
  );
}
