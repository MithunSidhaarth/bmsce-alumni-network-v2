import type { Metadata } from "next";
import Link from "next/link";
import AdminList, { type ProofDoc, type VerifyMethod } from "../AdminList";
import CareersToggle from "../CareersToggle";
import { createClient } from "@/lib/supabase/server";
import BlogToggle from "../BlogToggle";
import VerificationStepToggle from "../VerificationStepToggle";
import { getBlogEnabled, getCareersEnabled, getVerificationStepRequired } from "@/lib/settings";
import { PROFILE_COLUMNS, type Profile, type VerificationStatus } from "@/lib/types";
import { profileRows } from "@/lib/profileRows";

export const metadata: Metadata = {
  title: "Admin: BMSCE Alumni Network",
};

export const dynamic = "force-dynamic";

type Tab = "pending" | "rejected" | "verified";

const TABS: { key: Tab; label: string; status: VerificationStatus }[] = [
  { key: "pending", label: "Pending", status: "unverified" },
  { key: "rejected", label: "Rejected", status: "rejected" },
  { key: "verified", label: "Verified", status: "verified" },
];

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const supabase = await createClient();

  const tabKey = ((await searchParams).tab ?? "pending") as Tab;
  const active = TABS.find((t) => t.key === tabKey) ?? TABS[0];

  // Counts for the tab labels + overview stat cards.
  const counts: Record<Tab, number> = {
    pending: 0,
    rejected: 0,
    verified: 0,
  };
  const [, eventsUpcoming, galleryTotal] = await Promise.all([
    Promise.all(
      TABS.map(async (t) => {
        let q = supabase
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("verification_status", t.status);
        // Verified students come in automatically (college email); pending
        // and rejected include students who signed up with another address.
        if (t.key === "verified") q = q.eq("user_type", "alumni");
        const { count } = await q;
        counts[t.key] = count ?? 0;
      })
    ),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .gte("event_date", new Date().toISOString())
      .then((r) => r.count ?? 0),
    supabase
      .from("gallery_photos")
      .select("id", { count: "exact", head: true })
      .then((r) => r.count ?? 0),
  ]);

  let listQuery = profileRows(supabase)
    .eq("verification_status", active.status)
    .order("created_at", { ascending: false });
  // Pending and rejected include students; the verified list is alumni.
  if (active.key === "verified") {
    listQuery = listQuery.eq("user_type", "alumni");
  }
  const { data: members } = await listQuery.select(PROFILE_COLUMNS);
  const memberList = (members ?? []) as unknown as Profile[];

  // How each member signed up (Google, LinkedIn or email), so accounts made
  // with any email address stand out for a closer look.
  const methods: Record<string, { provider: string; email: string | null; confirmed: boolean }> = {};
  if (memberList.length && active.key !== "verified") {
    const { data: rows } = await supabase.rpc("admin_signin_methods", { p_ids: memberList.map((m) => m.id) });
    for (const r of (rows ?? []) as { id: string; provider: string; email: string | null; email_confirmed: boolean }[])
      methods[r.id] = { provider: r.provider, email: r.email, confirmed: r.email_confirmed };
  }

  // How each member did the verification step (0053): LinkedIn linked, with
  // what LinkedIn shared, or a document. Missing before the migration: then
  // the list simply shows no method.
  let verifyMethods: Record<string, VerifyMethod> | undefined;
  if (memberList.length && active.key !== "verified") {
    const { data: rows, error: vmError } = await supabase.rpc("admin_verification_methods", {
      p_ids: memberList.map((m) => m.id),
    });
    if (!vmError) {
      const found: Record<string, VerifyMethod> = {};
      for (const r of (rows ?? []) as (VerifyMethod & { id: string })[]) found[r.id] = r;
      verifyMethods = found;
    }
  }

  // Proof documents (ID cards, fee receipts, transcripts) sit in a private
  // bucket. Admins get links that expire in 10 minutes; nothing is public.
  const proofs: Record<string, ProofDoc[]> = {};
  if (memberList.length && active.key !== "verified") {
    const { data: docs } = await supabase
      .from("verification_documents")
      .select("id, member_id, kind, path, file_name, mime_type, size_bytes, created_at")
      .in("member_id", memberList.map((m) => m.id))
      .order("created_at", { ascending: true });
    const rows = (docs ?? []) as (Omit<ProofDoc, "url"> & { member_id: string; path: string })[];
    const signed = new Map<string, string>();
    if (rows.length) {
      const { data: urls } = await supabase.storage
        .from("verification-proofs")
        .createSignedUrls(rows.map((r) => r.path), 600);
      for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
    }
    for (const r of rows) {
      (proofs[r.member_id] ??= []).push({
        id: r.id,
        kind: r.kind,
        file_name: r.file_name,
        mime_type: r.mime_type,
        size_bytes: r.size_bytes,
        created_at: r.created_at,
        url: signed.get(r.path) ?? null,
      });
    }
    // Record which admin viewed whose ID documents (DPDP accountability).
    await Promise.all(
      Object.entries(proofs).map(([memberId, docs]) =>
        supabase.rpc("log_proof_access", { p_member: memberId, p_documents: docs.length })
      )
    );
  }

  const [careersEnabled, blogEnabled, verifyRequired] = await Promise.all([
    getCareersEnabled(),
    getBlogEnabled(),
    getVerificationStepRequired(),
  ]);

  // Contact info lives in member_contacts now; admins may read all of it.
  const contacts: Record<
    string,
    { personal_email: string | null; college_email: string | null }
  > = {};
  if (memberList.length) {
    const { data: contactRows } = await supabase
      .from("member_contacts")
      .select("member_id, personal_email, college_email")
      .in(
        "member_id",
        memberList.map((m) => m.id)
      );
    for (const c of contactRows ?? [])
      contacts[c.member_id as string] = {
        personal_email: (c.personal_email as string) ?? null,
        college_email: (c.college_email as string) ?? null,
      };
  }

  const stats: {
    label: string;
    value: number;
    href: string;
    tone?: "accent";
  }[] = [
    {
      label: "Pending review",
      value: counts.pending,
      href: "/admin/review?tab=pending",
      tone: counts.pending > 0 ? "accent" : undefined,
    },
    { label: "Verified alumni", value: counts.verified, href: "/admin/review?tab=verified" },
    { label: "Upcoming events", value: eventsUpcoming, href: "/admin/events" },
    { label: "Gallery photos", value: galleryTotal, href: "/admin/gallery" },
  ];

  return (
    <>
      <h1 className="slash font-display text-[clamp(2rem,5vw,3rem)] leading-[1.02] tracking-tight text-ink">
        Overview.
      </h1>
      <p className="mt-4 max-w-xl font-sans text-base leading-relaxed text-ink/70">
        Review members who signed up without a college address: people who
        joined with Google, LinkedIn or any email. Approving adds
        them to the directory; rejecting hides them with an optional note.
      </p>

      {/* Stat cards */}
      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-xl border border-gold/25 bg-ivory-dim/50 p-4 transition-colors hover:border-oxblood/40 hover:bg-ivory-dim"
          >
            <p
              className={`font-display text-3xl ${
                s.tone === "accent" ? "text-accent" : "text-ink"
              }`}
            >
              {s.value}
            </p>
            <p className="mt-1 font-sans text-xs font-medium uppercase tracking-[0.12em] text-ink/70">
              {s.label}
            </p>
          </Link>
        ))}
      </div>

      {/* Tabs */}
      <div className="mt-10 flex flex-wrap gap-1 border-b border-gold/30">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/review?tab=${t.key}`}
            className={`-mb-px border-b-2 px-4 py-3 font-sans text-[12px] font-medium uppercase tracking-[0.12em] transition-colors ${
              active.key === t.key
                ? "border-oxblood text-oxblood"
                : "border-transparent text-ink/70 hover:text-oxblood"
            }`}
          >
            {t.label}
            <span className="ml-2 text-ink/70">{counts[t.key]}</span>
          </Link>
        ))}
      </div>

      <div className="mt-8">
        <AdminList
          members={memberList}
          contacts={contacts}
          methods={methods}
          proofs={proofs}
          verifyMethods={verifyMethods}
          tab={active.key}
        />
      </div>

      {/* Site settings */}
      <div className="mt-16 border-t border-gold/25 pt-10">
        <h2 className="font-display text-2xl text-ink md:text-3xl">
          Site settings
        </h2>
        <div className="mt-6 flex flex-col gap-5">
          <CareersToggle enabled={careersEnabled} />
          <BlogToggle enabled={blogEnabled} />
          <VerificationStepToggle enabled={verifyRequired} />
        </div>
      </div>
    </>
  );
}
