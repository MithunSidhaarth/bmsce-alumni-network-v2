import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/audit";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Open one proof document (ID card, marks card...) from the verification
// queue. Staff only: the row and the file are readable only by the member,
// admins and verifiers (0046, 0062 policies), so anyone else gets a 404.
// Every view is written to the audit log, and the link it hands out works
// for one minute.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Sign in first", { status: 401 });

  const { data: isStaff, error: staffError } = await supabase.rpc("is_verifier");
  let allowed = isStaff === true;
  if (staffError) {
    // Before migration 0062: admins only.
    const { data: me } = await supabase.from("profiles").select("role, suspended_at").eq("id", user.id).maybeSingle();
    allowed = me?.role === "admin" && !me?.suspended_at;
  }
  if (!allowed) return new NextResponse("Not found", { status: 404 });

  const { data: doc } = await supabase
    .from("verification_documents")
    .select("id, member_id, path, kind")
    .eq("id", id)
    .maybeSingle<{ id: string; member_id: string; path: string; kind: string }>();
  if (!doc) return new NextResponse("This file is no longer available.", { status: 404 });

  const { data: signed, error } = await supabase.storage.from("verification-proofs").createSignedUrl(doc.path, 60);
  if (error || !signed?.signedUrl) return new NextResponse("The file could not be opened. Try again.", { status: 502 });

  await logAdminAction(supabase, "verification.view_proof", doc.member_id, { document: doc.id, kind: doc.kind });

  return NextResponse.redirect(signed.signedUrl, {
    status: 303,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}
