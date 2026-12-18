import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import { pageMeta } from "@/lib/pageMeta";

export const metadata: Metadata = pageMeta({
  title: "Press: BMSCE Alumni Network",
  description:
    "Press kit for the BMSCE Alumni Network, the alumni network of B.M.S. College of Engineering, Bengaluru: logo pack, boilerplate, coverage of alumni and media contacts.",
  path: "/press",
});

// The brand files already published under /public/brand.
const LOGOS: { file: string; label: string; note: string; dark: boolean; size: string }[] = [
  { file: "/brand/logo.png", label: "Logo, full colour", note: "PNG, 503 × 177, for light backgrounds", dark: false, size: "18 KB" },
  { file: "/brand/logo-white.png", label: "Logo, white", note: "PNG, 503 × 177, for dark backgrounds and photos", dark: true, size: "24 KB" },
  { file: "/brand/logo-master.jpeg", label: "Logo, square master", note: "JPEG, 526 × 526, for avatars and social", dark: false, size: "23 KB" },
  { file: "/brand/gear-white.png", label: "Gear mark, white", note: "PNG, 856 × 978, transparent background", dark: true, size: "44 KB" },
  { file: "/brand/gear-on-ink.png", label: "Gear mark on ink", note: "PNG, 256 × 256, app-icon style", dark: true, size: "14 KB" },
];

// Published coverage of BMSCE alumni, as already cited in src/data/notableAlumni.ts.
// Only links that exist in the repository; nothing here is invented.
const COVERAGE: { title: string; outlet: string; href: string }[] = [
  { title: "Bhawana Kanth, one of India's first women fighter pilots", outlet: "Wikipedia", href: "https://en.wikipedia.org/wiki/Bhawana_Kanth" },
  { title: "Vasant Honavar, AI and data-science researcher", outlet: "Wikipedia", href: "https://en.wikipedia.org/wiki/Vasant_Honavar" },
  { title: "Sanchari Vijay, National Film Award-winning actor", outlet: "Wikipedia", href: "https://en.wikipedia.org/wiki/Sanchari_Vijay" },
  { title: "Dinesh Gundu Rao, Member of the Karnataka Legislative Assembly", outlet: "Wikipedia", href: "https://en.wikipedia.org/wiki/Dinesh_Gundu_Rao" },
  { title: "Nikhil Chinapa, DJ, VJ and Sunburn co-founder", outlet: "Wikipedia", href: "https://en.wikipedia.org/wiki/Nikhil_Chinapa" },
  {
    title: "Vasudeva Adiga on building Adiga's and Paakashala",
    outlet: "YourStory",
    href: "https://yourstory.com/smbstory/restaurant-chain-vasudev-adiga-paakashala-food-business",
  },
  {
    title: "Narayan Subramaniam, Ultraviolette CEO, on the future of mobility",
    outlet: "evo India",
    href: "https://www.evoindia.com/top-news/electric-is-the-way-forward-says-narayan-subramaniam-ultraviolette-ceo-and-head-of-design-on-the-future-of-mobility",
  },
];

const BOILERPLATE =
  "The BMSCE Alumni Network is the alumni network of B.M.S. College of Engineering (BMSCE), Bengaluru, founded in 1946 as the first private-sector initiative in engineering education in India. Founded in 2012 and run by the B.M.S. College of Engineering Alumni Association with the college's alumni-relations office, the Network connects BMSCE graduates and current students through 31 city and region chapters across 12 countries, reunions and events such as Alumni Day, a members-only directory and The Wall. Membership is free for every BMSCE graduate and student. More at bmscealumni.org.";

const LINK = "font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink";

export default function PressPage() {
  return (
    <>
      <Nav />
      <main>
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 pb-12 pt-20 md:px-10 md:pt-28">
            <Eyebrow>Press</Eyebrow>
            <h1 className="slash mt-6 font-display text-[clamp(2.5rem,7vw,4.5rem)] leading-[1.02] tracking-tight text-ink">
              Press and media.
            </h1>
            <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-ink/75 md:text-lg">
              Logos, a short description you can quote, and coverage of BMSCE alumni. For interviews, alumni stories,
              photography or details about the college, write to the alumni office.
            </p>
          </div>
        </section>

        <section aria-labelledby="boilerplate-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="boilerplate-title" className="font-display text-3xl leading-[1.05] text-ink">
              About the Network
            </h2>
            <p className="mt-2 font-sans text-sm text-ink/75">Boilerplate, free to quote as is.</p>
            <blockquote className="sheet mt-5 rounded-2xl border border-ink/15 p-6 font-sans text-base leading-relaxed text-ink/85">
              {BOILERPLATE}
            </blockquote>
          </div>
        </section>

        <section aria-labelledby="logos-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="logos-title" className="font-display text-3xl leading-[1.05] text-ink">
              Logo pack
            </h2>
            <p className="mt-2 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              Use the logos as supplied: don&rsquo;t stretch, recolour or crop them, and leave clear space around them.
              Use the white versions on dark backgrounds or photos.
            </p>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {LOGOS.map((l) => (
                <li key={l.file} className="sheet flex flex-col overflow-hidden rounded-2xl border border-ink/15 text-ink">
                  <div className={`flex h-36 items-center justify-center p-6 ${l.dark ? "bg-brand-ink" : "bg-white"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.file} alt={`${l.label} preview`} loading="lazy" className="max-h-full max-w-full object-contain" />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <p className="font-display text-lg leading-tight text-ink">{l.label}</p>
                    <p className="mt-1 font-sans text-sm text-ink/75">{l.note}</p>
                    <a href={l.file} download className={`mt-2 inline-flex min-h-11 items-center self-start font-sans text-sm ${LINK}`}>
                      Download ({l.size})
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="coverage-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="coverage-title" className="font-display text-3xl leading-[1.05] text-ink">
              Alumni in the news
            </h2>
            <ul className="mt-6 divide-y divide-ink/15 border-y border-ink/15">
              {COVERAGE.map((c) => (
                <li key={c.href} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4">
                  <a href={c.href} target="_blank" rel="noopener noreferrer" className={`font-sans text-base ${LINK}`}>
                    {c.title}
                  </a>
                  <span className="label-mono text-ink/75">{c.outlet}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 font-sans text-sm text-ink/75">
              Bhawana Kanth&rsquo;s portrait on this site is from the Ministry of Defence via the Press Information
              Bureau (PIB), under the Government Open Data Licence &ndash; India. More on the{" "}
              <Link href="/notable-alumni" className={LINK}>
                notable alumni page
              </Link>
              .
            </p>
          </div>
        </section>

        <section aria-labelledby="contact-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 pb-24 pt-12 md:px-10">
            <div className="sheet rounded-2xl border border-ink/15 p-6 text-ink md:p-8">
              <h2 id="contact-title" className="label-mono text-ink/75">
                Media enquiries
              </h2>
              <dl className="mt-5 grid gap-5 sm:grid-cols-3">
                <div>
                  <dt className="label-mono text-ink/75">Email</dt>
                  <dd className="mt-1">
                    <a href="mailto:bmscealumni@bmsce.ac.in?subject=Press%20enquiry" className={`inline-flex min-h-11 items-center break-all font-sans text-base ${LINK}`}>
                      bmscealumni@bmsce.ac.in
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="label-mono text-ink/75">Phone</dt>
                  <dd className="mt-1">
                    <a href="tel:+918660230306" className={`inline-flex min-h-11 items-center font-sans text-base ${LINK}`}>
                      +91 86602 30306
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="label-mono text-ink/75">Address</dt>
                  <dd className="mt-1">
                    <address className="font-sans text-base not-italic leading-relaxed text-ink/80">
                      B.M.S. College of Engineering, P.O. Box No. 1908, Bull Temple Road, Basavanagudi, Bengaluru 560019,
                      Karnataka, India
                    </address>
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
