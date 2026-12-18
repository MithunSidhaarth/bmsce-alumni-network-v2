import type { Metadata } from "next";
import Link from "next/link";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Eyebrow from "@/components/Eyebrow";
import { getMe } from "@/lib/me";
import { SUPPORT_KINDS } from "@/lib/support";
import { longDate } from "@/lib/format";
import SupportForm from "./SupportForm";

const TITLE = "Support the Network: BMSCE Alumni Network";
const DESCRIPTION =
  "Sponsor an event, offer internships, give a guest lecture, pledge to a scholarship or mentor students. Tell the BMSCE alumni office how you would like to help.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/give-back" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/give-back",
    siteName: "BMSCE Alumni Network",
    type: "website",
    locale: "en_IN",
    images: ["/opengraph-image"],
  },
};

export const dynamic = "force-dynamic";

export default async function GiveBackPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const { kind } = await searchParams;
  const { supabase, user, me } = await getMe();
  const canOffer = Boolean(user && me?.onboarded && !me.banned_at && !me.suspended_at);

  // A member's own earlier offers (RLS lets them read only their own rows).
  let mine: { id: string; kind: string; status: string; created_at: string }[] = [];
  if (canOffer) {
    const { data } = await supabase
      .from("support_offers")
      .select("id, kind, status, created_at")
      .order("created_at", { ascending: false })
      .limit(5);
    mine = (data ?? []) as typeof mine;
  }
  const label = (v: string) => SUPPORT_KINDS.find((k) => k.value === v)?.label ?? v;
  const statusText: Record<string, string> = {
    new: "Received",
    in_progress: "The office is following up",
    done: "Done, thank you",
    declined: "Closed",
  };

  return (
    <>
      <Nav />
      <main>
        <section className="border-t border-ink/10">
          <div className="mx-auto max-w-7xl px-6 pb-16 pt-20 md:px-10 md:pt-28">
            <Eyebrow>Give back</Eyebrow>
            <h1 className="mt-6 max-w-3xl font-display text-[clamp(2.5rem,7vw,4.5rem)] leading-[1.02] tracking-tight text-ink">
              Support the Network.
            </h1>
            <p className="mt-6 max-w-2xl font-sans text-base leading-relaxed text-ink/75 md:text-lg">
              The most useful thing an alum can give is often time or a door held open, not money. Tell the alumni
              office what you can offer and someone will write back to plan it with you. This site does not take
              payments: any pledge is arranged directly with the office.
            </p>
          </div>
        </section>

        <section aria-labelledby="ways-title" className="border-t border-ink/10">
          <div className="mx-auto max-w-7xl px-6 py-16 md:px-10">
            <h2 id="ways-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
              Five ways to help.
            </h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {SUPPORT_KINDS.map((k) => (
                <li key={k.value} className="sheet flex flex-col rounded-2xl border border-ink/15 p-6 text-ink">
                  <h3 className="font-display text-xl leading-tight text-ink">{k.label}</h3>
                  <p className="mt-3 flex-1 font-sans text-base leading-relaxed text-ink/75">{k.blurb}</p>
                  <Link
                    href={`/give-back?kind=${k.value}#offer`}
                    className="mt-4 inline-flex min-h-11 items-center self-start font-sans text-sm font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink"
                  >
                    Offer this
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="offer" aria-labelledby="offer-title" className="scroll-mt-24 border-t border-ink/10">
          <div className="mx-auto grid max-w-7xl gap-12 px-6 py-16 md:px-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-20">
            <div>
              <h2 id="offer-title" className="font-display text-3xl leading-[1.05] text-ink md:text-4xl">
                Make an offer.
              </h2>
              {canOffer ? (
                <>
                  <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/75">
                    Signed in as {me?.full_name ?? "a member"}. The office replies to the email on your account.
                  </p>
                  <SupportForm defaultKind={kind} />
                </>
              ) : user ? (
                <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/75">
                  {me && !me.onboarded ? (
                    <>
                      Finish <Link href="/onboarding" className="font-semibold text-ink underline underline-offset-4">setting up your profile</Link> to send an offer.
                    </>
                  ) : (
                    <>This account cannot send offers right now. You can still write to the alumni office.</>
                  )}
                </p>
              ) : (
                <div className="mt-4 max-w-xl">
                  <p className="font-sans text-base leading-relaxed text-ink/75">
                    Offers come from members, so the office knows who is writing. Sign in, or join the Network first;
                    it is free for BMSCE students and alumni.
                  </p>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link href={`/login?next=${encodeURIComponent("/give-back#offer")}`} className="btn">
                      Sign in to offer
                    </Link>
                    <Link href="/join" className="btn btn-ghost">
                      Join the Network
                    </Link>
                  </div>
                </div>
              )}

              {mine.length > 0 && (
                <div className="mt-10 max-w-xl border-t border-ink/15 pt-6">
                  <h3 className="label-mono text-ink/75">Your recent offers</h3>
                  <ul className="mt-3 flex flex-col gap-2">
                    {mine.map((o) => (
                      <li key={o.id} className="font-sans text-sm text-ink/80">
                        {label(o.kind)} · {longDate(o.created_at)} · {statusText[o.status] ?? o.status}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <aside className="sheet h-fit rounded-2xl border border-ink/15 p-6 text-ink">
              <h3 className="label-mono text-ink/75">Prefer email?</h3>
              <p className="mt-3 font-sans text-base leading-relaxed text-ink/80">
                Write to the alumni office with what you have in mind.
              </p>
              <a
                href={`mailto:bmscealumni@bmsce.ac.in?subject=${encodeURIComponent("Supporting the BMSCE Alumni Network")}`}
                className="mt-3 inline-flex min-h-11 items-center font-sans text-base font-semibold text-ink underline decoration-ink/40 underline-offset-4 hover:decoration-ink"
              >
                bmscealumni@bmsce.ac.in
              </a>
              <p className="mt-4 font-sans text-sm leading-relaxed text-ink/75">
                Scholarships and other giving programmes are being set up with the college. Pledges sent here help
                the office plan them; nothing is charged through this site.
              </p>
            </aside>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
