import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import JsonLd, { breadcrumbLd, faqLd } from "@/lib/seo";
import { pageMeta } from "@/lib/pageMeta";
import { notableAlumni } from "@/data/notableAlumni";
import { AS_OF, DEPARTMENTS, DIRECTORY, departmentBySlug } from "@/data/departments";

// One page per branch, built from src/data/departments.ts. Nothing here reads
// the database at request time: the counts are a snapshot, so the pages are
// static, fast, and identical for a crawler and a visitor. A slug that is not
// in the file is a 404 rather than an empty page.
export const dynamicParams = false;

export function generateStaticParams() {
  return DEPARTMENTS.map((d) => ({ slug: d.slug }));
}

const LINK =
  "font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink";

// The notable-alumni file writes some branches the way the profile picker used
// to ("Electronics & Communication"), so match those to the current wording.
const DEPT_ALIAS: Record<string, string> = {
  "Electronics & Communication": "Electronics & Communication (ECE)",
};

type Notable = { name: string; role: string; batch?: string };

/** "a Computer Science branch", "an Architecture branch". */
function article(name: string): string {
  return /^[aeiou]/i.test(name) ? "an" : "a";
}

/** "1 current student", "482 current students". */
function pluralWord(n: number, one: string): string {
  return n === 1 ? one : `${one}s`;
}

function notableFor(branch: string): Notable[] {
  const match = (dept?: string) => Boolean(dept) && (DEPT_ALIAS[dept as string] ?? dept) === branch;
  return notableAlumni
    .filter((a) => (a.members ? a.members.some((m) => match(m.dept)) : match(a.dept)))
    // A joint entry keeps its joint name and role: splitting it would put one
    // person's title on the other's card.
    .map((a) => ({ name: a.name, role: a.role, batch: a.batch }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const d = departmentBySlug(slug);
  if (!d) return {};
  const n = (v: number) => v.toLocaleString("en-IN");
  return pageMeta({
    title: `BMSCE ${d.short} alumni: batches, cities and employers: BMSCE Alumni Network`,
    description:
      `${n(d.total)} people with ${article(d.name)} ${d.name} branch at BMSCE are on record: ${n(d.alumni)} ` +
      `${pluralWord(d.alumni, "graduate")} and ${n(d.students)} ${pluralWord(d.students, "current student")}, ` +
      `from the class of ${d.firstYear} to ${d.lastYear}` +
      (d.companies[0] ? `, the most common employer being ${d.companies[0].name}.` : `.`),
    path: `/departments/${d.slug}`,
  });
}

export default async function DepartmentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = departmentBySlug(slug);
  if (!d) notFound();

  const n = (v: number) => v.toLocaleString("en-IN");
  const notable = notableFor(d.name);
  const withYears = d.decades.reduce((t, x) => t + x.count, 0);
  const biggestDecade = d.decades.reduce((a, b) => (b.count > a.count ? b : a), d.decades[0]);
  const topCity = d.cities[0];
  const shortName = d.short;

  const faqs = [
    {
      q: `How many BMSCE ${shortName} alumni are there?`,
      a:
        `${n(d.total)} people with ${article(d.name)} ${d.name} branch at B.M.S. College of Engineering are on ` +
        `record in the Network's alumni directory: ${n(d.alumni)} ${pluralWord(d.alumni, "graduate")} and ` +
        `${n(d.students)} ${pluralWord(d.students, "current student")}.`,
    },
    ...(d.companies.length > 0
      ? [
          {
            q: `Which companies employ the most BMSCE ${shortName} graduates?`,
            a:
              `On record, the most common employers are ` +
              d.companies
                .slice(0, 3)
                .map((c) => `${c.name} (${c.count})`)
                .join(", ") +
              `. ${n(d.employersOnRecord)} of the ${n(d.total)} people in this branch have an employer on record.`,
          },
        ]
      : []),
    ...(biggestDecade
      ? [
          {
            q: `Which batch has the most BMSCE ${shortName} graduates?`,
            a:
              `The ${biggestDecade.decade}s account for ${n(biggestDecade.count)} of the ${n(withYears)} people with a ` +
              `graduation year on record. The oldest is ${d.firstYear} and the newest ${d.lastYear}.`,
          },
        ]
      : []),
    ...(topCity
      ? [
          {
            q: `Where do BMSCE ${shortName} alumni live?`,
            a:
              `${n(d.citiesOnRecord)} of the ${n(d.total)} people in this branch have a city on record. ` +
              `Most are in ${topCity.name} (${n(topCity.count)}), followed by ` +
              d.cities
                .slice(1, 4)
                .map((c) => `${c.name} (${c.count})`)
                .join(", ") +
              `.`,
          },
        ]
      : []),
  ];

  return (
    <>
      <Nav />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Departments", path: "/departments" },
          { name: `${d.name} alumni`, path: `/departments/${d.slug}` },
        ])}
      />
      <JsonLd data={faqLd(faqs)} />
      <main>
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 pb-12 pt-20 md:px-10 md:pt-28">
            <Eyebrow>
              <Link href="/departments" className="hover:text-oxblood">
                Departments
              </Link>
            </Eyebrow>
            <h1 className="mt-6 font-display text-[clamp(2.5rem,7vw,4.5rem)] leading-[1.02] tracking-tight text-ink">
              {d.name} alumni
            </h1>
            <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-ink/75 md:text-lg">
              {n(d.total)} people with {article(d.name)} {d.name} branch at B.M.S. College of Engineering are on
              record: {n(d.alumni)} {pluralWord(d.alumni, "graduate")} and {n(d.students)}{" "}
              {pluralWord(d.students, "current student")}, from the class of {d.firstYear} to {d.lastYear}.
            </p>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">{d.blurb}</p>
          </div>
        </section>

        <section aria-labelledby="figures-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-10 md:px-10">
            <h2 id="figures-title" className="sr-only">
              {d.name} in figures
            </h2>
            <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                [n(d.total), "people on record"],
                [n(d.alumni), "graduates"],
                [n(d.students), "current students"],
                [`${d.firstYear}–${d.lastYear}`, "batches"],
              ].map(([value, label]) => (
                <div key={label}>
                  <dt className="label-mono text-ink/60">{label}</dt>
                  <dd className="mt-1 font-display text-3xl leading-none text-ink md:text-4xl">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="work-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="work-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Where they work.
            </h2>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              {n(d.employersOnRecord)} of the {n(d.total)} people in this branch have an employer on record. The most
              common:
            </p>
            {d.companies.length > 0 ? (
              <table className="mt-6 w-full max-w-xl border-collapse text-left font-sans text-base">
                <thead>
                  <tr className="label-mono border-b-[1.5px] border-ink text-ink/60">
                    <th scope="col" className="py-2 font-normal">
                      Employer
                    </th>
                    <th scope="col" className="py-2 text-right font-normal">
                      People
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.companies.map((c) => (
                    <tr key={c.name} className="border-b border-ink/15">
                      <td className="py-2.5 pr-4 text-ink">{c.name}</td>
                      <td className="py-2.5 text-right tabular-nums text-ink/75">{c.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-6 font-sans text-base text-ink/70">
                Nobody in this branch has an employer on record yet, so there is no list to show.
              </p>
            )}
            <p className="mt-4 max-w-2xl font-sans text-sm leading-relaxed text-ink/70">
              {d.companies.length > 0 && d.companies.length < 4
                ? "Few people in this branch have an employer on record, so this list is short rather than complete. "
                : ""}
              Employer names appear as the directory records them, so the same company can appear twice under two
              spellings. Across the whole directory, {n(DIRECTORY.companies)} employers appear.
            </p>
          </div>
        </section>

        <section aria-labelledby="city-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="city-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Where they live.
            </h2>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              {n(d.citiesOnRecord)} of the {n(d.total)} people in this branch have a city on record.
            </p>
            {d.cities.length > 0 ? (
              <ul className="mt-6 grid gap-x-10 gap-y-3 sm:grid-cols-2">
                {d.cities.map((c) => (
                  <li key={c.name} className="flex items-baseline justify-between border-b border-ink/15 py-2">
                    <span className="font-sans text-base text-ink">{c.name}</span>
                    <span className="font-sans text-base tabular-nums text-ink/75">{n(c.count)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-6 font-sans text-base text-ink/70">
                Nobody in this branch has a city on record yet.
              </p>
            )}
            <p className="mt-6 max-w-2xl font-sans text-sm leading-relaxed text-ink/70">
              Cities are as the directory records them, with the usual spellings of Bengaluru folded into one. To find
              people by city instead, see{" "}
              <Link href="/chapters" className={LINK}>
                chapters
              </Link>
              .
            </p>
          </div>
        </section>

        <section aria-labelledby="batch-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="batch-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              When they graduated.
            </h2>
            {d.decades.length > 0 ? (
              <>
                <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
                  {n(withYears)} of the {n(d.total)} people in this branch have a graduation year on record.
                </p>
                <ul className="mt-6 space-y-3">
                  {d.decades.map((x) => {
                    const max = Math.max(...d.decades.map((y) => y.count));
                    return (
                      <li key={x.decade} className="flex items-center gap-4">
                        <span className="label-mono w-14 shrink-0 text-ink/60">{x.decade}s</span>
                        <span className="h-3 flex-1 overflow-hidden rounded-full bg-ink/[0.06]">
                          <span
                            className="block h-full rounded-full bg-oxblood"
                            style={{ width: `${Math.max(2, Math.round((x.count / max) * 100))}%` }}
                          />
                        </span>
                        <span className="w-14 shrink-0 text-right font-sans text-sm tabular-nums text-ink/75">
                          {n(x.count)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="mt-4 max-w-2xl font-sans text-base text-ink/70">
                Nobody in this branch has a graduation year on record yet.
              </p>
            )}
          </div>
        </section>

        {notable.length > 0 && (
          <section aria-labelledby="notable-title" className="border-t border-ink/10">
            <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
              <h2 id="notable-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
                Notable {shortName} alumni.
              </h2>
              <dl className="mt-6 grid gap-x-10 gap-y-6 sm:grid-cols-2">
                {notable.map((p) => (
                  <div key={p.name}>
                    <dt className="font-display text-lg text-ink">{p.name}</dt>
                    <dd className="mt-1 font-sans text-base leading-relaxed text-ink/75">
                      {p.role}
                      {p.batch ? ` · ${p.batch}` : ""}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-6 max-w-2xl font-sans text-sm leading-relaxed text-ink/70">
                Only alumni whose branch is on record appear here. The full list, with sources, is on{" "}
                <Link href="/notable-alumni" className={LINK}>
                  notable alumni
                </Link>
                .
              </p>
            </div>
          </section>
        )}

        <section aria-labelledby="find-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="find-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Find them by name.
            </h2>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              These are counts, not a list: the names, classes and companies behind them are in the{" "}
              <Link href="/directory" className={LINK}>
                member directory
              </Link>
              , which opens once your profile is verified. If you are {article(d.name)} {d.name} graduate, claiming
              your profile puts you in this branch and batch where the rest of your class can find you.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/join" className="btn btn-sm">
                Join the Network
              </Link>
              <Link href="/departments" className="btn btn-ghost btn-sm">
                All departments
              </Link>
            </div>
          </div>
        </section>

        {faqs.length > 0 && (
          <section aria-labelledby="faq-title" className="border-t border-ink/10">
            <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
              <h2 id="faq-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
                Questions people ask.
              </h2>
              <dl className="mt-8 grid gap-x-10 gap-y-6 border-t border-ink/15 pt-8 sm:grid-cols-2">
                {faqs.map((f) => (
                  <div key={f.q}>
                    <dt className="font-display text-lg text-ink">{f.q}</dt>
                    <dd className="mt-1 font-sans text-base leading-relaxed text-ink/75">{f.a}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-8 max-w-2xl font-sans text-sm leading-relaxed text-ink/70">
                Counts are from the college&rsquo;s alumni directory as the Network holds it, read on {AS_OF}. They count
                directory records, not claimed profiles, and change as people join. The{" "}
                <Link href="/departments" className={LINK}>
                  departments page
                </Link>{" "}
                has every branch side by side.
              </p>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
