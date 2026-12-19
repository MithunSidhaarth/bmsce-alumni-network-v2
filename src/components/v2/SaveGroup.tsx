"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";

/**
 * One Save button for a page made of several forms (Edit profile: the main
 * details form and the skills and privacy settings). Each part registers a
 * save step; the main form runs them all, in order, when the one button is
 * pressed, so nothing typed in one part is lost by saving another.
 */
type Step = () => Promise<string | null>;
type State = { saving?: boolean; ok?: boolean; error?: string | null };
type Group = {
  formId: string;
  add: (key: string, step: Step) => () => void;
  /** Runs every registered step; the first error stops the rest. */
  runSteps: () => Promise<string | null>;
  state: State;
  setState: (s: State) => void;
};

const Ctx = createContext<Group | null>(null);

export function useSaveGroup() {
  return useContext(Ctx);
}

/** Registers `step` with the surrounding SaveGroup, if there is one. */
export function useSaveStep(key: string, step: Step | null) {
  const group = useContext(Ctx);
  useEffect(() => {
    if (!group || !step) return;
    return group.add(key, step);
  });
}

export default function SaveGroup({ formId, children, doneHref }: { formId: string; children: ReactNode; doneHref?: string }) {
  const steps = useRef(new Map<string, Step>());
  const [state, setState] = useState<State>({});
  const add = useCallback((key: string, step: Step) => {
    steps.current.set(key, step);
    return () => {
      if (steps.current.get(key) === step) steps.current.delete(key);
    };
  }, []);
  const runSteps = useCallback(async () => {
    for (const step of steps.current.values()) {
      const error = await step();
      if (error) return error;
    }
    return null;
  }, []);
  const value = useMemo(() => ({ formId, add, runSteps, state, setState }), [formId, add, runSteps, state]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="sticky bottom-[calc(var(--tabbar,0px)+env(safe-area-inset-bottom))] z-20 mt-10 md:bottom-0">
        <div className="sheet flex flex-wrap items-center gap-3 px-5 py-4">
          <button type="submit" form={formId} disabled={state.saving} className="btn">
            {state.saving ? "Saving" : "Save changes"}
          </button>
          <p role="status" aria-live="polite" className={`text-sm ${state.error ? "text-pin" : "text-ink/75"}`}>
            {state.error ??
              (state.ok ? (
                <>
                  Saved.{" "}
                  {doneHref && (
                    <Link href={doneHref} className="font-semibold underline">
                      See your profile
                    </Link>
                  )}
                </>
              ) : (
                "Changes are kept only when you press Save changes."
              ))}
          </p>
        </div>
      </div>
    </Ctx.Provider>
  );
}
