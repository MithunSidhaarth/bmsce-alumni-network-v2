import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import { pageMeta } from "@/lib/pageMeta";

export const metadata: Metadata = pageMeta({
  title: "Leadership and governance: BMSCE Alumni Network",
  description:
    "Who runs the BMSCE Alumni Network: the B.M.S. College of Engineering Alumni Association and the college's alumni-relations office, its office-bearer roles, and how to reach them.",
  path: "/leadership",
});

const EMAIL = "bmscealumni@bmsce.ac.in";

// Office-bearer roles only. Names are published once the association
// confirms them and the people concerned agree; nothing here is invented.
const ROLES: [string, string][] = [
  ["President", "Leads the association and chairs its executive committee."],
  ["Vice-President", "Supports the President and stands in when needed."],
  ["Honorary Secretary", "Runs the association's meetings, records and correspondence."],
  ["Honorary Treasurer", "Keeps the accounts and oversees any funds raised for the college and students."],
  ["Executive committee", "Elected alumni who plan events, programmes and the Network's direction."],
  ["Chapter leads", "Volunteers who run each city and region chapter; shown on each chapter's page."],
];

const LINK = "font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink";

export default function LeadershipPage() {
  return (
    <>
      <Nav />
      <main>
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 pb-12 pt-20 md:px-10 md:pt-28">
            <Eyebrow>Leadership</Eyebrow>
            <h1 className="mt-6 font-display text-[clamp(2.5rem,7vw,4.5rem)] leading-[1.02] tracking-tight text-ink">
              Who runs the Network.
            </h1>
            <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-ink/75 md:text-lg">
              The BMSCE Alumni Network is the official alumni network of B.M.S. College of Engineering, endorsed by the
              college. It is run by the B.M.S. College of Engineering Alumni Association together with the
              college&rsquo;s alumni-relations office. The association is the operator of this website and is
              responsible for it, including the personal data it holds.
            </p>
          </div>
        </section>

        <section aria-labelledby="operator-title" className="border-t border-ink/10">
          <div className="mx-auto grid max-w-4xl gap-6 px-6 py-12 md:grid-cols-2 md:px-10">
            <h2 id="operator-title" className="sr-only">
              Operator and contact
            </h2>
            <div className="sheet rounded-2xl border border-ink/15 p-6 text-ink">
              <p className="label-mono text-ink/75">Operator</p>
              <p className="mt-3 font-display text-xl leading-tight text-ink">
                B.M.S. College of Engineering Alumni Association
              </p>
              <p className="mt-2 font-sans text-base leading-relaxed text-ink/80">
                with the alumni-relations office of B.M.S. College of Engineering
              </p>
              <address className="mt-4 font-sans text-base not-italic leading-relaxed text-ink/80">
                P.O. Box No. 1908, Bull Temple Road,
                <br />
                Basavanagudi, Bengaluru 560019,
                <br />
                Karnataka, India
              </address>
            </div>
            <div className="sheet rounded-2xl border border-ink/15 p-6 text-ink">
              <p className="label-mono text-ink/75">Contact</p>
              <p className="mt-3 font-sans text-base leading-relaxed text-ink/80">
                For the Network, membership, events, or to serve on a committee:
              </p>
              <a href={`mailto:${EMAIL}?subject=${encodeURIComponent("BMSCE Alumni Network")}`} className={`mt-2 inline-flex min-h-11 items-center font-sans text-base ${LINK}`}>
                {EMAIL}
              </a>
              <p className="mt-4 font-sans text-sm leading-relaxed text-ink/75">
                Data and privacy requests go to the Grievance Officer, BMSCE Alumni Network, at the same address. See the{" "}
                <Link href="/privacy" className={LINK}>
                  Privacy policy
                </Link>
                .
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="roles-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="roles-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Office bearers.
            </h2>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              The association is led by elected office bearers. Their names will be listed here once confirmed and with
              their consent; until then, write to the office to reach any of them.
            </p>
            <dl className="mt-8 grid gap-x-10 gap-y-6 border-t border-ink/15 pt-8 sm:grid-cols-2">
              {ROLES.map(([role, body]) => (
                <div key={role}>
                  <dt className="font-display text-lg text-ink">{role}</dt>
                  <dd className="mt-1 font-sans text-base leading-relaxed text-ink/75">{body}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-10 font-sans text-base text-ink/75">
              Chapters and their leads are on the{" "}
              <Link href="/chapters" className={LINK}>
                chapters page
              </Link>
              . To help the Network in other ways, see{" "}
              <Link href="/give-back" className={LINK}>
                Support the Network
              </Link>
              .
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
