import Link from "next/link";
import Icon from "@/components/v2/Icon";

/**
 * Shown on /login and /join when the visitor came from an event's check-in
 * QR code: says what they are signing in for, and gives first-timers (or
 * members who already have an account) the other door.
 */
export default function CheckinBanner({
  title,
  mode,
  otherHref,
}: {
  title: string;
  mode: "login" | "join";
  /** /join?next=… on the login page, /login?next=… on the join page. */
  otherHref: string;
}) {
  return (
    <div className="keep-day mb-6 rounded-box border-2 border-blue/40 bg-paper p-4 text-ink sm:p-5">
      <p className="flex items-start gap-2.5 font-display text-xl font-bold leading-snug">
        <Icon name="pin" className="mt-1 h-5 w-5 shrink-0 text-red" />
        <span>
          {mode === "login" ? "Sign in to mark your attendance at " : "Join to mark your attendance at "}
          <span className="[overflow-wrap:anywhere]">{title}</span>
        </span>
      </p>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink/80">
        {mode === "login" ? (
          <>
            First time here?{" "}
            <Link href={otherHref} className="font-semibold text-blue underline underline-offset-4">
              Create your account
            </Link>
            . It takes a minute: your name, year and branch, and you&rsquo;re back here to mark your attendance.
          </>
        ) : (
          <>
            You only need your name, year and branch for today. Already a member?{" "}
            <Link href={otherHref} className="font-semibold text-blue underline underline-offset-4">
              Sign in instead
            </Link>
            .
          </>
        )}
      </p>
    </div>
  );
}
