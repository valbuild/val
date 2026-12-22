/**
 * How far the first version has come, as the person sees it
 * (`setupMode.ts`): the steps the assistant planned with
 * `report_build_steps`, which are done, and how much of the bar is full.
 *
 * Shown progress only ever moves forward, within a setup and across a
 * reload, and three things used to move it back:
 *
 * - **A new plan.** The assistant may plan again, usually with more steps.
 *   Done steps stay done -- one the new plan leaves out is kept, ahead of
 *   it -- and what was full stays full: the new steps share what is left of
 *   the bar (`base`, `baseIds`). "Step n of N" counts done steps, so `n`
 *   never goes down even as `N` grows.
 * - **A step reported twice.** Done is a set.
 * - **A replay.** A chat read again (after a reload, or when the chat loads
 *   the session mid-build) replays the transcript's calls, which can be
 *   behind what this tab saw live. A replay can add, never take away
 *   (`replayed`).
 *
 * Pure, so each of those is a unit test.
 */

/** One step of the build, as the assistant planned it. */
export type BuildStep = {
  id: string;
  /** While it runs: "Writing the hero". */
  doing: string;
  /** Once it is done: "Hero". */
  done: string;
  /** Under the done line, quietly: "Your shop photo, warm colours". */
  detail: string | null;
};

export type BuildProgress = {
  /** The steps, once planned; `null` before. */
  plan: BuildStep[] | null;
  /** The steps done, by id, with what was said of each. */
  finished: ReadonlyMap<string, string | null>;
  /** How many plans were made: what says which of two states is newer. */
  plans: number;
  /** How much of the bar was full when the plan last changed. */
  base: number;
  /** The steps that were done then: they share `base`. */
  baseIds: ReadonlySet<string>;
};

export const NO_PROGRESS: BuildProgress = {
  plan: null,
  finished: new Map(),
  plans: 0,
  base: 0,
  baseIds: new Set(),
};

/** A `report_build_steps` call, read. */
export type BuildReport =
  | { steps: BuildStep[] }
  | { done: string; detail: string | null };

/** What the call answers the model. */
export type BuildStepsAnswer =
  | { success: true; note: string }
  | { success: false; error: string };

/** How many of the plan's steps are done. */
export function doneCount(progress: BuildProgress): number {
  return (progress.plan ?? []).filter((step) => progress.finished.has(step.id))
    .length;
}

/**
 * How much of the bar is full, 0 to 1: what was full when the plan last
 * changed, and the steps done since, each an equal share of the rest.
 */
export function shownFraction(progress: BuildProgress): number {
  const plan = progress.plan ?? [];
  if (plan.length === 0) return 0;
  const done = doneCount(progress);
  if (done === plan.length) return 1;
  const baseDone = plan.filter((step) => progress.baseIds.has(step.id)).length;
  const left = plan.length - baseDone;
  if (left <= 0) return progress.base;
  return progress.base + ((done - baseDone) / left) * (1 - progress.base);
}

/**
 * Each step's share of the bar, in the plan's order, adding up to 1: the
 * steps done before the plan last changed share what was full then, and
 * every other step an equal part of the rest.
 */
export function stepShares(progress: BuildProgress): number[] {
  const plan = progress.plan ?? [];
  if (plan.length === 0) return [];
  const before = plan.filter((step) => progress.baseIds.has(step.id)).length;
  const after = plan.length - before;
  return plan.map((step) =>
    progress.baseIds.has(step.id)
      ? before === 0
        ? 0
        : progress.base / before
      : after === 0
        ? 0
        : (1 - progress.base) / after,
  );
}

/** One call, applied: the next state, and what the model is told. */
export function applyReport(
  progress: BuildProgress,
  report: BuildReport,
): { progress: BuildProgress; answer: BuildStepsAnswer } {
  if ("steps" in report) {
    const shown = shownFraction(progress);
    const ids = new Set(report.steps.map((step) => step.id));
    // Done stays done: a done step the new plan leaves out is kept ahead.
    const kept = (progress.plan ?? []).filter(
      (step) => progress.finished.has(step.id) && !ids.has(step.id),
    );
    const plan = [...kept, ...report.steps];
    const finished = new Map(
      [...progress.finished].filter(([id]) =>
        plan.some((step) => step.id === id),
      ),
    );
    return {
      progress: {
        plan,
        finished,
        plans: progress.plans + 1,
        base: shown,
        baseIds: new Set(finished.keys()),
      },
      answer: {
        success: true,
        note: `The person sees the ${plan.length} steps. Call report_build_steps with { "done": "<id>" } as each one is finished.`,
      },
    };
  }
  const plan = progress.plan;
  if (plan === null) {
    return {
      progress,
      answer: {
        success: false,
        error:
          'There is no plan yet: call report_build_steps with { "steps": [...] } first.',
      },
    };
  }
  if (!plan.some((step) => step.id === report.done)) {
    return {
      progress,
      answer: {
        success: false,
        error: `There is no step "${report.done}". The steps are: ${plan.map((step) => step.id).join(", ")}.`,
      },
    };
  }
  const finished = new Map(progress.finished);
  // Reported twice: still one step, with the latest words for it.
  finished.set(report.done, report.detail ?? finished.get(report.done) ?? null);
  const next = { ...progress, finished };
  const left = plan.length - doneCount(next);
  return {
    progress: next,
    answer: {
      success: true,
      note:
        left === 0
          ? "Every step is done. Finish with a short message for the person: what the site has now, and that they can edit it."
          : `${left} step${left === 1 ? "" : "s"} left.`,
    },
  };
}

/**
 * The calls a chat's transcript holds, replayed onto what this tab already
 * shows. The transcript can be behind the live calls -- it is written as
 * they happen, and read when a chat loads -- so the replay is worked out on
 * its own and then only adds: a newer plan than this tab saw is taken, with
 * every step this tab saw done kept done (ahead of it, where the newer plan
 * leaves one out); an older one only adds the steps it says are done.
 */
export function replayed(
  current: BuildProgress,
  reports: readonly BuildReport[],
): BuildProgress {
  const fromTranscript = reports.reduce(
    (state, report) => applyReport(state, report).progress,
    NO_PROGRESS,
  );
  if (fromTranscript.plans > current.plans) {
    const transcriptPlan = fromTranscript.plan ?? [];
    const inTranscript = new Set(transcriptPlan.map((step) => step.id));
    // Done stays done, as a new plan keeps it (`applyReport`): a step this
    // tab saw finished that the transcript's plan leaves out -- its
    // completion was not written yet when the plan changed -- goes ahead.
    const kept = (current.plan ?? []).filter(
      (step) => current.finished.has(step.id) && !inTranscript.has(step.id),
    );
    const plan = [...kept, ...transcriptPlan];
    const finished = new Map(fromTranscript.finished);
    for (const [id, detail] of current.finished) {
      if (!finished.has(id) && plan.some((step) => step.id === id)) {
        finished.set(id, detail);
      }
    }
    const merged = { ...fromTranscript, plan, finished };
    // Never less than what was shown before the replay.
    const shown = shownFraction(current);
    return shownFraction(merged) >= shown
      ? merged
      : { ...merged, base: shown, baseIds: new Set(finished.keys()) };
  }
  const plan = current.plan ?? [];
  let finished: Map<string, string | null> | null = null;
  for (const [id, detail] of fromTranscript.finished) {
    if (current.finished.has(id) || !plan.some((step) => step.id === id)) {
      continue;
    }
    finished ??= new Map(current.finished);
    finished.set(id, detail);
  }
  return finished === null ? current : { ...current, finished };
}
