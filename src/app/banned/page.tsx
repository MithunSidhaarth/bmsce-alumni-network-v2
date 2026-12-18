import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { createClient } from "@/lib/supabase/server";
import BannedSignOut from "./BannedSignOut";
import { profileRows } from "@/lib/profileRows";

export const metadata: Metadata = {
  title: "Account unavailable: BMSCE Alumni Network",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

// Where a banned member lands. Anyone else is sent home.
export default async function BannedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const { data: profile } = await profileRows(supabase)
    .eq("id", user.id)
    .select("banned_at, banned_reason")
    .maybeSingle();
  if (!profile?.banned_at) redirect("/");

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-xl px-6 pb-24 pt-16 md:pt-24">
        <h1 className="font-display text-[clamp(2rem,6vw,3.25rem)] leading-[1.02] tracking-tight text-ink">
          This account has been removed from the Network.
        </h1>
        <p className="mt-5 text-base leading-relaxed text-ink/75">
          An admin banned this account for breaking the community guidelines, so you can no longer post, message or use
          member pages.
        </p>
        {profile.banned_reason && (
          <p className="mt-4 rounded-lg border border-ink/10 bg-paper px-4 py-3 text-sm text-ink/80">
            Reason given: {profile.banned_reason}
          </p>
        )}
        <p className="mt-4 text-base leading-relaxed text-ink/75">
          If you think this is a mistake, write to the admin team through the contact details on the{" "}
          <Link href="/about#contact" className="underline underline-offset-4">
            About page
          </Link>
          .
        </p>
        <div className="mt-8">
          <BannedSignOut />
        </div>
      </main>
      <Footer />
    </>
  );
}
