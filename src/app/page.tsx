import { redirect } from "next/navigation";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import HomeFeed from "@/components/v2/HomeFeed";
import Landing from "@/components/v2/Landing";
import type { Metadata } from "next";
import ProfileNudge from "@/components/v2/ProfileNudge";
import AlumniDayBanner from "@/components/v2/AlumniDayBanner";
import VerifyNudge from "@/components/v2/VerifyNudge";
import { getMe } from "@/lib/me";
import { profileRows } from "@/lib/profileRows";

// Auth state decides which homepage is served, so this renders per request.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { alternates: { canonical: "/" } };

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; show?: string; n?: string }>;
}) {
  // If Supabase's Site URL points here, it can return the OAuth code to "/"
  // instead of /auth/callback. Forward it so sign-in still completes.
  const { code, show, n } = await searchParams;
  if (code && /^[\w-]{8,100}$/.test(code)) {
    redirect(`/auth/callback?code=${encodeURIComponent(code)}`);
  }

  const { supabase, user, me } = await getMe();

  // Signed in and onboarded: the personalised feed.
  if (user && me?.onboarded) {
    // A member who skipped the signup profile step is offered it again here.
    // Read on its own so a database without the column yet changes nothing.
    const { data: extra } = await profileRows(supabase)
      .eq("id", me.id)
      .select("profile_completed_at, photo_url, graduation_year, degree, branch, current_city, linkedin_url")
      .maybeSingle<Record<string, string | number | null>>();
    const parts = extra ? ["photo_url", "graduation_year", "degree", "branch", "current_city", "linkedin_url"] : [];
    const done = parts.filter((k) => extra?.[k]).length + 1;
    const nudge = extra && !extra.profile_completed_at;
    return (
      <>
        <main>
          <AlumniDayBanner supabase={supabase} />
          {me.verification_status !== "verified" && me.role !== "admin" && <VerifyNudge supabase={supabase} user={user} />}
          {nudge && <ProfileNudge done={done} total={parts.length + 1} firstName={me.full_name?.trim().split(/\s+/)[0] ?? null} />}
          <HomeFeed supabase={supabase} me={me} show={show ?? "all"} count={Number(n) || 0} />
        </main>
        <Footer />
      </>
    );
  }

  // Everyone else: the public homepage.
  return (
    <>
      <Nav />
      <main>
        <AlumniDayBanner supabase={supabase} />
        <Landing signedIn={Boolean(user)} />
      </main>
      <Footer />
    </>
  );
}
