"use client";

// An on/off switch with a sliding knob. A real checkbox underneath (role
// "switch"), so keyboard, screen readers and forms all work as usual.
export default function Switch({
  checked,
  onChange,
  disabled,
  busy,
  label,
  hint,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Shows a soft pulse on the knob while a change is saving. */
  busy?: boolean;
  label: string;
  hint?: string;
  id: string;
}) {
  return (
    <label htmlFor={id} className={`group flex cursor-pointer items-start gap-3 ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
      <span className="relative mt-0.5 inline-flex h-6 w-11 shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-checked={checked}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer absolute inset-0 h-full w-full cursor-[inherit] opacity-0"
        />
        <span
          aria-hidden
          className="absolute inset-0 rounded-full bg-cloud transition-colors duration-300 ease-[var(--ease-settle)] group-hover:bg-mist/60 peer-checked:bg-blue peer-checked:group-hover:bg-maroon peer-focus-visible:ring-2 peer-focus-visible:ring-blue/40 peer-focus-visible:ring-offset-2"
        />
        <span
          aria-hidden
          className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(33,37,41,0.25)] transition-transform duration-300 ease-[var(--ease-pop)] peer-checked:translate-x-5 group-active:scale-90 ${
            busy ? "animate-pulse" : ""
          }`}
        />
      </span>
      <span className="text-sm leading-snug">
        {label}
        {hint && <span className="mt-0.5 block text-xs text-ink/70">{hint}</span>}
      </span>
    </label>
  );
}
