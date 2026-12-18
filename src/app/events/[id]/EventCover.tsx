import { seeded } from "@/lib/format";

/**
 * The picture at the top of an event page: the event's own poster, taped to
 * the page, or a generated cover on the board when there is no poster.
 */
export default function EventCover({
  title,
  eventDate,
  cover,
  kicker,
}: {
  title: string;
  eventDate: string;
  cover: string | null;
  kicker: string;
}) {
  const d = new Date(eventDate);
  const valid = !isNaN(d.getTime());
  const day = valid ? d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric" }) : "";
  const month = valid ? d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", month: "long" }) : "";
  const tilt = ((seeded(title) - 0.5) * 1.6).toFixed(2);

  if (cover) {
    return (
      <figure className="sheet relative p-2.5 sm:p-3" style={{ transform: `rotate(${tilt}deg)` }}>
        <span className="tape tape-left" aria-hidden="true" />
        <span className="tape tape-right tape-lime" aria-hidden="true" />
        <div className="aspect-[4/3] overflow-hidden rounded-md bg-brand-ink sm:aspect-[16/9]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt={`Poster for ${title}`} className="h-full w-full object-cover" />
        </div>
      </figure>
    );
  }

  return (
    <div
      className="board relative aspect-[4/3] overflow-hidden rounded-box text-white sm:aspect-[16/9]"
      style={{ transform: `rotate(${tilt}deg)` }}
      aria-hidden="true"
    >
      {/* Rings, like a stamp pressed into the board. */}
      <svg viewBox="0 0 400 400" className="absolute -right-16 -top-16 h-[22rem] w-[22rem] opacity-25 sm:h-[30rem] sm:w-[30rem]">
        {[180, 150, 120, 90].map((r, i) => (
          <circle key={r} cx="200" cy="200" r={r} fill="none" stroke="currentColor" strokeWidth={i === 0 ? 2 : 1} strokeDasharray={i % 2 ? "4 8" : undefined} />
        ))}
      </svg>
      <span className="pin" style={{ top: "0.9rem", left: "1.4rem" }} />
      <div className="absolute inset-0 flex flex-col justify-between p-5 sm:p-8">
        <p className="label-mono text-white/70">{kicker}</p>
        <div className="flex items-end justify-between gap-4">
          <p className="max-w-[16ch] font-display text-[clamp(1.6rem,5vw,3rem)] font-extrabold leading-[0.95] [overflow-wrap:anywhere]">
            {title}
          </p>
          {valid && (
            <p className="shrink-0 text-right">
              <span className="block font-display text-[clamp(4rem,14vw,8rem)] font-extrabold leading-[0.8] text-sky">{day}</span>
              <span className="label-mono mt-2 block text-white/80">{month}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
