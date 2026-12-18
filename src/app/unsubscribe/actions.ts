"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The unsubscribe pages only show a button; unsubscribing happens here, on
// the POST that button makes. A GET (a link scanner, a prefetch, an image)
// therefore never changes anything.

export async function confirmDigestUnsubscribe(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  let ok = false;
  if (TOKEN_RE.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("newsletter_unsubscribe", { p_token: token });
    ok = data === true;
  }
  redirect(ok ? "/unsubscribe?done=1" : "/unsubscribe?failed=1");
}

export async function confirmMessageEmailUnsubscribe(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  let ok = false;
  if (TOKEN_RE.test(token)) {
    const supabase = await createClient();
    const { data } = await supabase.rpc("message_email_unsubscribe", { p_token: token });
    ok = data === true;
  }
  redirect(ok ? "/unsubscribe/messages?done=1" : "/unsubscribe/messages?failed=1");
}
