import type { NotableAlum } from "@/data/notableAlumni";
import { alumLine, passedAwayLine } from "@/lib/alumniLine";

const TILTS = [-1.6, 1.2, -0.8, 1.8, -1.2];

/** "VH" from "Vasant Honavar", "N" from "Naren". */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/**
 * One notable alum as a photo print: portrait, name, role, then the
 * "Branch · Class of YYYY" line. Without a portrait the print carries a
 * monogram instead. Anyone who has passed away gets a plain, untilted card
 * with no tape.
 */
export default function AlumCard({
  person,
  index,
  showBio,
  nameAs,
}: {
  person: NotableAlum;
  index: number;
  showBio: boolean;
  nameAs: "h2" | "h3";
}) {
  const Name = nameAs;
  const memoriam = Boolean(person.passedAway || person.members?.every((m) => m.passedAway));

  // The lines under the role: each member's own for a joint entry.
  const lines: string[] = [];
  if (person.members) {
    for (const m of person.members) {
      const parts = [alumLine(m), passedAwayLine(m.passedAway)].filter(Boolean);
      lines.push([m.name, ...parts].join(" · "));
    }
  } else {
    const line = alumLine(person);
    if (line) lines.push(line);
  }
  const gone = person.members ? null : passedAwayLine(person.passedAway);

  const monogram = person.members ? person.members.map((m) => initialsOf(m.name)).join(" & ") : initialsOf(person.name);

  return (
    <figure
      className={`na-card relative flex h-full w-full flex-col rounded-print bg-white p-3 pb-5 ${
        memoriam
          ? "na-memoriam border border-ink/15 border-t-[3px] border-t-dusk shadow-[var(--shadow-sheet)]"
          : "pinned shadow-[0_22px_38px_-20px_rgb(33_37_41/0.5)]"
      }`}
      style={memoriam ? undefined : { ["--tilt" as string]: `${TILTS[index % TILTS.length]}deg` }}
    >
      {!memoriam && <span className={`tape ${index % 2 ? "tape-lime" : ""}`} aria-hidden="true" />}

      <div className="aspect-[4/5] w-full shrink-0 overflow-hidden">
        {person.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={person.photo}
            alt=""
            loading="lazy"
            draggable={false}
            className="na-photo h-full w-full object-cover object-top"
          />
        ) : (
          <div className="na-monogram h-full w-full" aria-hidden="true">
            <span className={`na-monogram-letters ${monogram.length > 3 ? "na-monogram-pair" : ""}`}>{monogram}</span>
            <span className="na-monogram-rule" />
            <span className="label-mono text-dusk">BMSCE</span>
          </div>
        )}
      </div>

      <figcaption className="flex flex-1 flex-col px-1 pt-4">
        {memoriam && <p className="label-mono mb-2 text-dusk">In memoriam</p>}
        <Name className="font-display text-[1.375rem] leading-[1.15] text-ink">{person.name}</Name>
        <p className="mt-1.5 text-[0.9375rem] leading-snug text-ink/80">{person.role}</p>

        {(lines.length > 0 || gone) && (
          <div className="mt-auto pt-4">
            <div className="space-y-1.5 border-t border-ink/15 pt-3">
              {lines.map((l) => (
                <p key={l} className="label-mono leading-relaxed text-ink/80">
                  {l}
                </p>
              ))}
              {gone && <p className="label-mono leading-relaxed text-ink/80">{gone}</p>}
            </div>
          </div>
        )}

        {showBio && person.bio && <p className="mt-4 text-[0.9375rem] leading-relaxed text-ink/80">{person.bio}</p>}
        {person.photoCredit && <p className="mt-3 text-xs text-ink/75">{person.photoCredit}</p>}
      </figcaption>
    </figure>
  );
}
