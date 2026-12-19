import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/nav";
import NewPasswordForm from "./NewPasswordForm";

export const metadata: Metadata = {
  title: "Set a new password: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

// Reached from the "reset your password" email: /auth/callback exchanges the
// link's code for a session and sends the member here. Signed-in members can
// also open it directly to change their password.
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  // Where the member was going before "Forgot password?" (e.g. a QR check-in).
  const next = safeNextPath((await searchParams).next);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <>
      <Nav />
      <main className="relative overflow-hidden">
        <section className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center px-5 py-20">
          {user ? (
            <div className="sheet relative px-6 pb-8 pt-10 sm:px-8">
              <span className="tape" aria-hidden="true" />
              <p className="label-mono text-accent">Account</p>
              <h1 className="mt-3 font-display text-[clamp(2rem,6vw,2.6rem)] leading-[1.02]">
                Choose a new <span className="serif-accent hl">password</span>.
              </h1>
              <p className="mt-3 text-sm text-ink/70">
                For <span className="font-semibold text-ink">{user.email}</span>. You will stay signed in on this device.
              </p>
              <NewPasswordForm next={next} />
            </div>
          ) : (
            <div className="sheet relative px-6 pb-8 pt-10 text-center sm:px-8">
              <span className="tape" aria-hidden="true" />
              <h1 className="font-display text-3xl leading-tight">That link has expired</h1>
              <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-ink/70">
                Reset links work once, for about an hour, and only in the browser where you asked for them. Ask for a new one
                from the sign-in page.
              </p>
              <Link href={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`} className="btn mt-7">
                Back to sign in
              </Link>
            </div>
          )}
        </section>
      </main>
      <Footer />
    </>
  );
}
