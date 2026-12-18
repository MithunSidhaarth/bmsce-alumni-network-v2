import type { Metadata } from "next";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import NotableAlumni from "@/components/v2/landing/NotableAlumni";
import JsonLd, { personListLd } from "@/lib/seo";
import { notableAlumni } from "@/data/notableAlumni";

// Everyone the page shows (those without a portrait get a monogram card),
// so the markup and the page never disagree.
const shown = notableAlumni;

export const metadata: Metadata = {
  title: "Notable Alumni: BMSCE Alumni Network",
  alternates: { canonical: "/notable-alumni" },
  description:
    "BMSCE alumni who went on to play cricket for India, fly fighter jets, win National Film Awards, run companies and serve in public life.",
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
