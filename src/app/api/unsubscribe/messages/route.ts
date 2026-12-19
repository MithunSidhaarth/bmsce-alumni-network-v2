import { oneClickGet, oneClickPost } from "@/lib/server/oneClickUnsubscribe";

// The message email's List-Unsubscribe target (RFC 8058 one-click). See
// src/lib/server/oneClickUnsubscribe.ts.
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return oneClickPost(request, "message_email_unsubscribe");
}

export async function GET(request: Request) {
  return oneClickGet(request, "/unsubscribe/messages");
}
