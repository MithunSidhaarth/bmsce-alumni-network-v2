import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Message emails: BMSCE Alumni Network",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

// One click from any "new message" email. The token is unique per member.
export default async function MessageEmailUnsubscribe({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  let done = false;
  if (token && /^[0-9a-f-]{36}$/i.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("message_email_unsubscribe", { p_token: token });
    done = data === true;
  }
  return (
    <>
      <Nav />
      <main className="mx-auto max-w-xl px-5 py-24 text-center">
        <h1 className="font-display text-4xl">{done ? "No more message emails" : "That link did not work"}</h1>
        <p className="mt-4 text-ink/70">
          {done
            ? "We will not email you about new messages any more. They still arrive in Messages, and you can switch the emails back on there."
            : "The link is missing or has expired. Open it from your most recent message email, or change the setting in Messages."}
        </p>
        <Link href="/messages" className="btn mt-8">
          Go to Messages
        </Link>
      </main>
      <Footer />
    </>
  );
}
