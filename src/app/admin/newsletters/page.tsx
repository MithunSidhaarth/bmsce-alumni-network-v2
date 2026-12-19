import type { Metadata } from "next";
import Link from "next/link";
import NewsletterAdmin from "./NewsletterAdmin";
import { requireAdminPage } from "@/lib/staff";
import type { Newsletter } from "@/lib/types";

export const metadata: Metadata = {
  title: "PDF archive · Admin",
};

export const dynamic = "force-dynamic";

export default async function AdminNewslettersPage() {
  const { supabase } = await requireAdminPage("/admin/newsletters");

  const { data: existing } = await supabase
    .from("newsletters")
    .select("id, year, title, pdf_url, uploaded_by, uploaded_at")
    .order("year", { ascending: false })
    .order("uploaded_at", { ascending: false })
    .returns<Newsletter[]>();

  return (
    <>
      <h1 className="slash font-display text-[clamp(2rem,5vw,3rem)] leading-[1.02] tracking-tight text-ink">
        Upload a newsletter.
      </h1>
      <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/70">
        Add a past newsletter as a PDF and tag it with a year (and an
        optional title if there&rsquo;s more than one that year). It appears
        in the{" "}
        <Link
          href="/blog#archive"
          className="text-oxblood underline decoration-accent underline-offset-4 hover:text-maroon"
        >
          newsletter archive on Blog &amp; Insights
        </Link>{" "}
        right away. While Blog &amp; Insights is switched off in Settings, the archive is hidden with it.
      </p>
      <div className="mt-10">
        <NewsletterAdmin existing={existing ?? []} />
      </div>
    </>
  );
}
