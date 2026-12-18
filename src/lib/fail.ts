// Messages meant for the person using the site, raised by server actions.
//
// A production build hides the text of every error thrown on the server: the
// browser is handed a generic one. What it does pass through is the error's
// "digest" (the same field redirects travel in). fail() puts the message
// there, and said() reads it back in the browser.
//
//   server:  throw fail("A discussion needs a title.");
//   browser: catch (e) { setError(said(e) ?? "Could not publish that."); }
//
// ponytail: this rides on the digest field. If a future Next.js stops passing
// custom digests through, said() returns null and the caller's fallback text
// is shown; the upgrade path is returning { error } from each action instead.
const MARK = "SAID:";

export function fail(message: string): Error {
  const error = new Error(message);
  (error as Error & { digest?: string }).digest = MARK + message;
  return error;
}

/** The message a server action meant for the user, or the error's own message, or null. */
export function said(e: unknown): string | null {
  const digest = (e as { digest?: unknown } | null)?.digest;
  if (typeof digest === "string" && digest.startsWith(MARK)) return digest.slice(MARK.length);
  if (!(e instanceof Error)) return null;
  // The generic stand-in a production build substitutes says nothing useful.
  if (/Server Components render|Minified React error/.test(e.message)) return null;
  return e.message;
}

type DbError = { code?: string | null; message?: string | null } | null | undefined;

/**
 * A friendly error for a failed database call. Raw Postgres/PostgREST text
 * ("new row violates row-level security policy for table …", "invalid input
 * syntax for type uuid") names tables, columns and policies, so it is logged
 * on the server and never shown. Only messages our own functions raise on
 * purpose (P0001, `raise exception '…'`) are passed through, and only when
 * they read like a sentence for a person.
 */
export function failDb(error: DbError, fallback = "That could not be saved. Please try again."): Error {
  const code = error?.code ?? "";
  const message = (error?.message ?? "").trim();
  if (error) console.error("[db]", code, message);
  if (code === "P0001" && message && message.length <= 200 && !/\b(relation|column|function|policy|constraint|violates|syntax)\b/i.test(message)) {
    return fail(message);
  }
  switch (code) {
    case "23505":
      return fail("That already exists.");
    case "23503":
      return fail("That is no longer available.");
    case "23514":
    case "22001":
    case "22P02":
      return fail("Some of that was not accepted. Check it and try again.");
    case "42501":
      return fail("You don't have permission to do that.");
    case "PGRST116":
      return fail("That could not be found.");
    default:
      return fail(fallback);
  }
}
