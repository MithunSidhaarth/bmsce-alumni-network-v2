import type { ReactElement } from "react";
import { alumLine } from "@/lib/alumniLine";

// Structured data for the public pages. Everything below is built from data
// the app already has (the chapter rows, the FAQ list, the alumni data file),
// so the markup can never claim something the page does not say.

export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

// One @id for the Network, reused by every block, so Google reads one entity
// instead of a pile of unrelated objects.
export const ORG_ID = `${SITE_URL}/#organization`;
export const SITE_ID = `${SITE_URL}/#website`;

const COLLEGE = {
  "@type": "CollegeOrUniversity",
  name: "B.M.S. College of Engineering",
  alternateName: "BMSCE",
  url: "https://bmsce.ac.in/",
  sameAs: ["https://en.wikipedia.org/wiki/B._M._S._College_of_Engineering"],
  foundingDate: "1946",
};

export function organizationLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID,
    name: "BMSCE Alumni Network",
    alternateName: ["BMSCE Alumni", "BMS College of Engineering Alumni Network"],
    url: SITE_URL,
    logo: { "@type": "ImageObject", url: `${SITE_URL}/brand/logo.png` },
    description:
      "The alumni network of B.M.S. College of Engineering, Bengaluru: 31 city and region chapters, a member directory, events and The Wall.",
    parentOrganization: COLLEGE,
    // The Network's own founding year, as the About page states it.
    foundingDate: "2012",
    // The college's address, as the About page gives it.
    address: {
      "@type": "PostalAddress",
      postOfficeBoxNumber: "1908",
      streetAddress: "Bull Temple Road, Basavanagudi",
      addressLocality: "Bengaluru",
      addressRegion: "Karnataka",
      postalCode: "560019",
      addressCountry: "IN",
    },
    sameAs: [
      "https://www.linkedin.com/company/bmsce-an",
      "https://www.instagram.com/bmscealumni/",
    ],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "alumni relations",
      email: "bmscealumni@bmsce.ac.in",
      telephone: "+91-86602-30306",
      areaServed: "IN",
    },
  };
}

export function websiteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": SITE_ID,
    url: SITE_URL,
    name: "BMSCE Alumni Network",
    inLanguage: "en-IN",
    publisher: { "@id": ORG_ID },
    // Site search is the member directory's search box.
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${SITE_URL}/directory?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

export function breadcrumbLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: step.name,
      item: `${SITE_URL}${step.path}`,
    })),
  };
}

export function faqLd(faqs: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

export function personListLd(
  people: { name: string; role: string; batch?: string; dept?: string; photo?: string; bio?: string; passedAway?: string }[]
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: people.map((p, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Person",
        name: p.name,
        jobTitle: p.role,
        ...(p.bio ? { description: p.bio } : alumLine(p) ? { description: alumLine(p) } : {}),
        ...(p.passedAway ? { deathDate: p.passedAway } : {}),
        ...(p.photo ? { image: `${SITE_URL}${p.photo}` } : {}),
        ...(p.dept ? { knowsAbout: p.dept } : {}),
        alumniOf: COLLEGE,
      },
    })),
  };
}

/**
 * Renders one JSON-LD block. JSON.stringify output is escaped for the one
 * character that could otherwise close the script element early.
 */
export default function JsonLd({ data }: { data: unknown }): ReactElement {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
