import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { confirmDigestUnsubscribe } from "./actions";

export const metadata: Metadata = {
  title: "Unsubscribe: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// From the link in any digest email. Opening the page changes nothing (link
// scanners and prefetchers open links too); the button does it. The token is
// unique per subscriber, so no sign-in is needed. Mail clients that support
// one-click unsubscribe POST to /api/unsubscribe instead.
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string; failed?: string }>;
}) {
  const { token, done, failed } = await searchParams;
  const valid = Boolean(token && TOKEN_RE.test(token));
  const state = done ? "done" : failed || !valid ? "failed" : "confirm";

  return (
    <>
      <Nav />
      <main className="mx-auto max-w-xl px-5 py-24 text-center">
        <h1 className="font-display text-4xl">
          {state === "done" ? "You are unsubscribed" : state === "confirm" ? "Unsubscribe from the digest?" : "That link did not work"}
        </h1>
        <p className="mt-4 text-ink/70">
          {state === "done"
            ? "You will not receive the BMSCE Alumni Network digest any more. If that was a mistake, switch it back on in Edit profile at any time."
            : state === "confirm"
              ? "You will stop receiving the BMSCE Alumni Network email digest. You can switch it back on in Edit profile at any time."
              : "The unsubscribe link is missing or has expired. Open the link from your most recent digest email and try again."}
        </p>
        {state === "confirm" ? (
          <form action={confirmDigestUnsubscribe} className="mt-8">
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="btn">
              Unsubscribe
            </button>
          </form>
        ) : (
          <Link href="/blog" className="btn mt-8">
            Go to Blog &amp; Insights
          </Link>
        )}
      </main>
      <Footer />
    </>
  );
}
