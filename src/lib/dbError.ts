// Turns a raw database error into a sentence a member can act on. Postgres
// and PostgREST messages ("new row violates row-level security policy for
// table \"posts\"") mean nothing to the people reading them, so they are
// logged on the server and replaced here.
//
// Works on the server (with the error object Supabase returns) and in the
// browser (with the text a server action passed through, see lib/fail).

type DbError = { code?: string | null; message?: string | null } | null | undefined;

// Messages our own triggers raise on purpose are already written for people.
const OURS = /^(Only |A poll |You |Your |This |That |Keep |Please |Too many )/;

/** A friendly sentence for a database error, or `fallback` when we can't tell. */
export function friendlyDbError(error: DbError, fallback: string): string {
  if (!error) return fallback;
  const code = error.code ?? "";
  const message = (error.message ?? "").trim();
  if (code === "42501" || /row-level security|permission denied/i.test(message)) {
    return "You can't do that here any more. If you were removed from a chapter or your account changed, refresh the page.";
  }
  if (code === "23503" || /foreign key/i.test(message)) {
    return "That post or reply was deleted in the meantime.";
  }
  if (code === "23505" || /duplicate key/i.test(message)) {
    return "That's already done.";
  }
  if (code === "23514" || /check constraint/i.test(message)) {
    return "Something in that wasn't accepted. Check it and try again.";
  }
  if (/fetch failed|network|timeout|Failed to fetch/i.test(message)) {
    return "We couldn't reach the server. Check your connection and try again.";
  }
  if ((code === "P0001" || !code) && OURS.test(message) && message.length < 160) {
    return /[.!?]$/.test(message) ? message : `${message}.`;
  }
  return fallback;
}

/** For the browser: the text a failed action carried, made friendly. */
export function friendlyMessage(text: string | null | undefined, fallback: string): string {
  if (!text) return fallback;
  // Sentences we wrote ourselves (lib/fail) pass straight through.
  if (!/row-level security|violates|foreign key|duplicate key|permission denied|constraint|relation "|column "|syntax error|PGRST|JWT/i.test(text)) {
    return text;
  }
  return friendlyDbError({ message: text }, fallback);
}
