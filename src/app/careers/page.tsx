import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { getCareersEnabled } from "@/lib/settings";

export const metadata: Metadata = {
  title: "Careers: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

// While Careers is enabled, this lands on the jobs board. While it's off,
// all /careers/* subpaths are redirected here by middleware and this shows a
// simple "not available" state. The underlying pages/code are kept intact.
export default async function CareersUnavailablePage() {
  if (await getCareersEnabled()) {
    redirect("/careers/jobs");
  }

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-2xl px-5 py-24 text-center md:px-10">
        <p className="label-mono text-tangerine">Careers</p>
        <h1 className="mt-4 font-display text-[clamp(2rem,6vw,3.5rem)] leading-[1.05] tracking-tight text-ink">
          Careers is paused for now.
        </h1>
        <p className="mx-auto mt-5 max-w-md font-sans text-base leading-relaxed text-ink/75">
          The jobs, internships and mentorship boards are being reworked and are not open at the moment. Alumni who
          want to offer internships or mentoring can already say so on the Give Back page.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/give-back" className="btn">
            Offer internships or mentoring
          </Link>
          <Link href="/" className="btn btn-ghost">
            Back home
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
