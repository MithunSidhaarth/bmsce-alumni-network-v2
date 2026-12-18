import Avatar from "@/components/v2/Avatar";
import { safeUrl } from "@/lib/url";
import type { EventPerson, ProgrammeItem } from "@/lib/eventCheckin";

/**
 * The formal parts of an event invitation: who is gracing the occasion, and
 * the order of the programme. Plain, well-spaced type; no props.
 */
export function EventPeople({ people }: { people: EventPerson[] }) {
  // Chief guests first and large; every other role grouped in order of appearance.
  const chief = people.filter((p) => /chief\s*guest/i.test(p.role ?? ""));
  const rest = people.filter((p) => !/chief\s*guest/i.test(p.role ?? ""));
  const groups: { role: string; people: EventPerson[] }[] = [];
  for (const p of rest) {
    const role = p.role || "Guests";
    const g = groups.find((x) => x.role === role);
    if (g) g.people.push(p);
    else groups.push({ role, people: [p] });
  }

  return (
    <div>
      <p className="label-mono text-accent">In the presence of</p>
      {chief.length > 0 && (
        <div className="mt-8 grid gap-6">
          {chief.map((p, i) => (
            <article key={i} className="sheet flex flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8">
              <Portrait person={p} size={128} />
              <div className="min-w-0">
                <p className="label-mono text-red">{p.role}</p>
                <h2 className="mt-2 font-display text-[clamp(1.8rem,4.5vw,2.6rem)] font-extrabold leading-[1.02] tracking-tight">
                  {p.name}
                </h2>
                {p.title && <p className="mt-3 max-w-2xl text-[1.0625rem] leading-relaxed text-ink/80">{p.title}</p>}
              </div>
            </article>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <div className="mt-10 grid gap-10">
          {groups.map((g) => (
            <div key={g.role}>
              <h3 className="font-serif text-xl italic text-ink">{g.role}</h3>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {g.people.map((p, i) => (
                  <li key={i} className="sheet flex items-center gap-4 p-4">
                    <Portrait person={p} size={64} />
                    <div className="min-w-0">
                      <p className="font-display text-lg font-bold leading-tight">{p.name}</p>
                      {p.title && <p className="mt-1 text-sm leading-snug text-ink/75">{p.title}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Portrait({ person, size }: { person: EventPerson; size: number }) {
  const src = safeUrl(person.photo_url ?? null);
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={person.name ?? ""}
        width={size}
        height={size}
        className="shrink-0 rounded-full object-cover ring-4 ring-ivory-dim"
        style={{ width: size, height: size }}
      />
    );
  }
  return <Avatar name={person.name} size={size} />;
}

export function Programme({ items }: { items: ProgrammeItem[] }) {
  return (
    <div className="grid gap-8 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div>
        <p className="label-mono text-accent">Programme</p>
        <h2 className="mt-3 font-display text-[clamp(2rem,5vw,3rem)] leading-[1] tracking-tight text-ink">
          Order of <span className="serif-accent">the day</span>
        </h2>
      </div>
      <ol className="relative border-l-2 border-gold pl-6 md:pl-8">
        {items.map((it, i) => (
          <li key={i} className="relative pb-7 last:pb-0">
            <span className="absolute -left-[calc(1.5rem+7px)] top-1.5 h-3 w-3 rounded-full border-2 border-blue bg-ivory md:-left-[calc(2rem+7px)]" aria-hidden="true" />
            {it.time && <p className="label-mono text-ink/75">{it.time}</p>}
            <p className="mt-1 font-display text-xl font-bold leading-snug text-ink">{it.title}</p>
            {it.note && <p className="mt-1 text-ink/75">{it.note}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}
