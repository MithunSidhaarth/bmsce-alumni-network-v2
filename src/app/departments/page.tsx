import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import JsonLd, { breadcrumbLd } from "@/lib/seo";
import { pageMeta } from "@/lib/pageMeta";
import { AS_OF, DEPARTMENTS, DIRECTORY } from "@/data/departments";

export const metadata: Metadata = pageMeta({
  title: "BMSCE alumni by department: every branch: BMSCE Alumni Network",
  description:
    `How many BMSCE alumni each branch has, from Computer Science to Architecture: ${DEPARTMENTS.length} branches, ${DIRECTORY.withBranch.toLocaleString("en-IN")} people with a branch on record, the batches they graduated in and the employers they went to.`,
  path: "/departments",
});

const LINK =
  "font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink";

export default function DepartmentsPage() {
  const people = DEPARTMENTS.reduce((n, d) => n + d.total, 0);
  const graduates = DEPARTMENTS.reduce((n, d) => n + d.alumni, 0);
  const students = DEPARTMENTS.reduce((n, d) => n + d.students, 0);

  // The standfirst is assembled here rather than in the JSX so the numbers and
  // the table below can never drift apart.
  const standfirst =
    `${people.toLocaleString("en-IN")} people with a branch on record: ` +
    `${graduates.toLocaleString("en-IN")} graduates and ${students.toLocaleString("en-IN")} current students, ` +
    `across ${DEPARTMENTS.length} branches, from the class of ${DIRECTORY.firstYear} to ${DIRECTORY.lastYear}.`;

  return (
    <>
      <Nav />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Departments", path: "/departments" },
        ])}
      />
      <main>
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 pb-12 pt-20 md:px-10 md:pt-28">
            <Eyebrow>Departments</Eyebrow>
            <h1 className="mt-6 font-display text-[clamp(2.5rem,7vw,4.5rem)] leading-[1.02] tracking-tight text-ink">
              Every branch, and where its people went.
            </h1>
            <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-ink/75 md:text-lg">{standfirst}</p>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              Each branch has its own page: how many people are on record, the batches they graduated in, the cities they
              live in and the employers they went to. The counts come from the college&rsquo;s alumni directory, read on{" "}
              {AS_OF}.
            </p>
          </div>
        </section>

        <section aria-labelledby="figures-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-10 md:px-10">
            <h2 id="figures-title" className="sr-only">
              The directory in figures
            </h2>
            <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                [DEPARTMENTS.length.toString(), "branches"],
                [people.toLocaleString("en-IN"), "people with a branch"],
                [DIRECTORY.companies.toLocaleString("en-IN"), "employers on record"],
                [DIRECTORY.countries.toString(), "countries"],
              ].map(([n, label]) => (
                <div key={label}>
                  <dt className="label-mono text-ink/60">{label}</dt>
                  <dd className="mt-1 font-display text-3xl leading-none text-ink md:text-4xl">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="branches-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="branches-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Branch by branch.
            </h2>
            <div className="mt-8 overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-left font-sans text-base">
                <thead>
                  <tr className="label-mono border-b-[1.5px] border-ink pb-2 text-ink/60">
                    <th scope="col" className="py-2 pr-4 font-normal">
                      Branch
                    </th>
                    <th scope="col" className="py-2 pr-4 text-right font-normal">
                      People
                    </th>
                    <th scope="col" className="py-2 pr-4 text-right font-normal">
                      Graduates
                    </th>
                    <th scope="col" className="py-2 pr-4 text-right font-normal">
                      Students
                    </th>
                    <th scope="col" className="py-2 pr-4 font-normal">
                      Batches
                    </th>
                    <th scope="col" className="py-2 font-normal">
                      Most common employer
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {DEPARTMENTS.map((d) => (
                    <tr key={d.slug} className="border-b border-ink/15 align-baseline">
                      <th scope="row" className="py-3 pr-4 font-normal">
                        <Link href={`/departments/${d.slug}`} className={LINK}>
                          {d.name}
                        </Link>
                        {d.short !== d.name && !d.name.includes(`(${d.short})`) && (
                          <span className="ml-2 text-ink/50">{d.short}</span>
                        )}
                      </th>
                      <td className="py-3 pr-4 text-right tabular-nums text-ink">{d.total.toLocaleString("en-IN")}</td>
                      <td className="py-3 pr-4 text-right tabular-nums text-ink/75">
                        {d.alumni.toLocaleString("en-IN")}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums text-ink/75">
                        {d.students.toLocaleString("en-IN")}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-ink/75">
                        {d.firstYear}&ndash;{d.lastYear}
                      </td>
                      <td className="py-3 text-ink/75">
                        {d.companies[0] ? `${d.companies[0].name} (${d.companies[0].count})` : "None on record"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-8 max-w-2xl font-sans text-sm leading-relaxed text-ink/70">
              {DIRECTORY.withoutBranch.toLocaleString("en-IN")} more people are on record without a branch, so they are
              not counted on any branch page. Where a branch has few employers on record its page says so rather than
              padding the list. Employer names appear as the directory records them.
            </p>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              The full list of names, classes and companies is in the{" "}
              <Link href="/directory" className={LINK}>
                member directory
              </Link>
              , open to verified members. To find people by city instead, see{" "}
              <Link href="/chapters" className={LINK}>
                chapters
              </Link>
              .
            </p>
          </div>
        </section>

        <section aria-labelledby="join-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-4xl px-6 py-12 md:px-10">
            <h2 id="join-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Not on record yet?
            </h2>
            <p className="mt-4 max-w-2xl font-sans text-base leading-relaxed text-ink/75">
              If you graduated from BMSCE, claiming your profile takes a minute and puts you in your branch and batch
              where the rest of your class can find you. Students can join the same way.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/join" className="btn btn-sm">
                Join the Network
              </Link>
              <Link href="/login" className="btn btn-ghost btn-sm">
                Sign in
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
