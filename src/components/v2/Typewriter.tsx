"use client";

import { useEffect, useRef, useState } from "react";

// ---------------------------------------------------------------------------
// Typing effects, used sparingly: a rotating headline word, placeholders that
// type example answers, and fields that type themselves in when Google or
// LinkedIn filled them. With "reduce motion" on, everything shows at once.
// ---------------------------------------------------------------------------

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Types each word, holds it, deletes it, moves to the next. */
export function useTypewriter(
  words: string[],
  { typeMs = 75, deleteMs = 38, holdMs = 2000, startDelayMs = 500, paused = false } = {}
) {
  const [text, setText] = useState(words[0] ?? "");
  const key = words.join("\u0000");

  useEffect(() => {
    if (paused || words.length === 0) return;
    // Reduced motion or a single word: the first word stays as rendered.
    if (prefersReducedMotion() || words.length === 1) return;
    let i = 0;
    let shown = words[0].length;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const word = words[i];
      if (!deleting && shown === word.length) {
        deleting = true;
        timer = setTimeout(tick, holdMs);
        return;
      }
      if (deleting && shown === 0) {
        deleting = false;
        i = (i + 1) % words.length;
        timer = setTimeout(tick, typeMs * 3);
        return;
      }
      shown += deleting ? -1 : 1;
      setText(words[i].slice(0, shown));
      // A little human unevenness while typing.
      timer = setTimeout(tick, deleting ? deleteMs : typeMs + Math.random() * 45);
    };
    timer = setTimeout(tick, startDelayMs + holdMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, paused, typeMs, deleteMs, holdMs, startDelayMs]);

  return text;
}

/**
 * A rotating word with a glowing caret. Screen readers, search engines and
 * copy-paste get the first word once, as real text; the typing word is drawn
 * by CSS from data-text (v2.css, .tw-text), so it is never read twice.
 */
export function Typewriter({
  words,
  className = "",
  caretClassName = "",
}: {
  words: string[];
  className?: string;
  caretClassName?: string;
}) {
  const text = useTypewriter(words);
  return (
    <span className={`tw ${className}`}>
      <span className="sr-only">{words[0]}</span>
      <span aria-hidden="true" className="tw-text" data-text={text || "\u200b"} />
      <span aria-hidden="true" className={`tw-caret ${caretClassName}`} />
    </span>
  );
}

/**
 * A placeholder that types example answers while the field is empty and not
 * focused. Returns the string to pass as `placeholder`.
 */
export function useTypingPlaceholder(examples: string[], active: boolean, prefix = "") {
  const text = useTypewriter(examples, { typeMs: 85, deleteMs: 30, holdMs: 1600, startDelayMs: 300, paused: !active });
  if (!active) return prefix + (examples[0] ?? "");
  return prefix + text + (text ? "│" : "");
}

/**
 * Types `target` into a field once, character by character, when `enabled`
 * (a value that came from the sign-in provider). Returns what to show and
 * whether it is still typing; the field stays editable throughout, and the
 * first keystroke from the member stops the effect.
 */
export function useTypeIn(target: string, enabled: boolean, delayMs = 0) {
  const [shown, setShown] = useState(enabled ? "" : target);
  const [typing, setTyping] = useState(enabled && target.length > 0);
  const done = useRef(!enabled);

  useEffect(() => {
    if (done.current) return;
    let n = 0;
    let timer: ReturnType<typeof setTimeout>;
    if (!target || prefersReducedMotion()) {
      done.current = true;
      timer = setTimeout(() => setTyping(false), 0);
      return () => clearTimeout(timer);
    }
    const tick = () => {
      n += 1;
      setShown(target.slice(0, n));
      if (n >= target.length) {
        done.current = true;
        setTyping(false);
        return;
      }
      timer = setTimeout(tick, 28 + Math.random() * 40);
    };
    timer = setTimeout(tick, delayMs);
    return () => clearTimeout(timer);
    // Runs once: later edits belong to the member.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = () => {
    done.current = true;
    setTyping(false);
  };

  return { shown: typing ? shown : null, typing, stop };
}
