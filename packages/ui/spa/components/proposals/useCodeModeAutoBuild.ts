import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  stagedPreview,
  subscribeStagedPreview,
} from "../../proposals/quickPreviewControl";
import { autoBuildNext, type AutoBuildFacts } from "../../proposals/autoBuild";

/**
 * Code mode's automatic Build (`proposals/autoBuild.ts` says when): asks for
 * the same Build a press does, or the lockfile first where the dependencies
 * changed, once per staged files. The proposals bar calls it with what it
 * already knows of the proposal; this adds how long the staging has been as
 * it is, whether its quick preview answered, and what was tried.
 */
export function useCodeModeAutoBuild(
  facts: Omit<AutoBuildFacts, "stagedForMs" | "previewAnswered" | "tried">,
  actions: {
    /** The Build a press makes, without the press's toast. */
    build: () => Promise<unknown>;
    /** Content computes the lockfile, then builds the dependencies. */
    computeLockfile: () => Promise<unknown>;
  },
): void {
  const { stagedInputs } = facts;
  /** When these staged files were first seen. */
  const since = useRef<{ inputs: string; at: number } | null>(null);
  if (stagedInputs !== null && since.current?.inputs !== stagedInputs) {
    since.current = { inputs: stagedInputs, at: Date.now() };
  }
  const tried = useRef<string | null>(null);
  const preview = useSyncExternalStore(
    subscribeStagedPreview,
    stagedPreview,
    stagedPreview,
  );
  const previewAnswered =
    stagedInputs !== null &&
    preview !== null &&
    preview.inputs === stagedInputs;
  /** Moves when a wait ran out: what is known is asked again. */
  const [tick, setTick] = useState(0);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const { codeMode, working, serverBuildsOff, code } = facts;
  useEffect(() => {
    const next = autoBuildNext({
      codeMode,
      working,
      serverBuildsOff,
      code,
      stagedInputs,
      stagedForMs: since.current === null ? 0 : Date.now() - since.current.at,
      previewAnswered,
      tried: tried.current,
    });
    switch (next.action) {
      case "none":
        return;
      case "wait": {
        const timer = setTimeout(() => setTick((n) => n + 1), next.ms);
        return () => clearTimeout(timer);
      }
      case "build":
        tried.current = stagedInputs;
        void actionsRef.current.build();
        return;
      case "lockfile":
        tried.current = stagedInputs;
        void actionsRef.current.computeLockfile();
        return;
    }
  }, [
    codeMode,
    working,
    serverBuildsOff,
    code,
    stagedInputs,
    previewAnswered,
    tick,
  ]);
}
