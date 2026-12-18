import { NextResponse } from "next/server";
import { serverClient } from "@/lib/server/cron";

const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * RFC 8058 one-click unsubscribe. Mail clients (Gmail, Apple Mail, …) POST to
 * the List-Unsubscribe URL with the body "List-Unsubscribe=One-Click". The
 * token in the URL is unique per subscriber, so no session is needed.
 */
export async function oneClickPost(request: Request, rpc: "newsletter_unsubscribe" | "message_email_unsubscribe") {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!TOKEN_RE.test(token)) {
    return new NextResponse("Invalid unsubscribe link.", { status: 400, headers: { "cache-control": "no-store" } });
  }
  const { data, error } = await serverClient().rpc(rpc, { p_token: token });
  if (error) {
    return new NextResponse("Could not unsubscribe. Try again later.", { status: 500, headers: { "cache-control": "no-store" } });
  }
  if (data !== true) {
    return new NextResponse("Unknown unsubscribe link.", { status: 404, headers: { "cache-control": "no-store" } });
  }
  return new NextResponse("Unsubscribed.", { status: 200, headers: { "cache-control": "no-store" } });
}

/** A person (or a client without one-click support) opening the URL gets the confirm page. */
export function oneClickGet(request: Request, pagePath: string) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const to = new URL(pagePath, request.url);
  if (TOKEN_RE.test(token)) to.searchParams.set("token", token);
  return NextResponse.redirect(to, 303);
}
