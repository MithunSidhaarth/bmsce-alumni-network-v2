import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { confirmMessageEmailUnsubscribe } from "../actions";

export const metadata: Metadata = {
  title: "Message emails: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// From the link in any "new message" email. Opening the page changes nothing;
// the button does it. The token is unique per member. Mail clients that
// support one-click unsubscribe POST to /api/unsubscribe/messages instead.
export default async function MessageEmailUnsubscribe({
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
          {state === "done" ? "No more message emails" : state === "confirm" ? "Stop message emails?" : "That link did not work"}
        </h1>
        <p className="mt-4 text-ink/70">
          {state === "done"
            ? "We will not email you about new messages any more. They still arrive in Messages, and you can switch the emails back on there."
            : state === "confirm"
              ? "We will stop emailing you when someone sends you a message. Messages still arrive in the app, and you can switch the emails back on in Messages."
              : "The link is missing or has expired. Open it from your most recent message email, or change the setting in Messages."}
        </p>
        {state === "confirm" ? (
          <form action={confirmMessageEmailUnsubscribe} className="mt-8">
            <input type="hidden" name="token" value={token} />
            <button type="submit" className="btn">
              Stop message emails
            </button>
          </form>
        ) : (
          <Link href="/messages" className="btn mt-8">
            Go to Messages
          </Link>
        )}
      </main>
      <Footer />
    </>
  );
}
