import {
  classifyBasicError,
  DeadlineError,
  type CallKind,
  type ToolFailure,
  type ToolOutcome,
} from "./outcome";
import type { FailureCode } from "./failureCode";

/**
 * How one call of an assistant tool is run: the part every code-mode tool
 * shares, so none of them has its own (`docs/handoff/code-mode-tool-reliability-plan.md`,
 * section 3).
 *
 * - A deadline of the tab's own. The content service's `timeoutMs` ends the
 *   model's wait, but the tab's call went on and its answer was dropped; now
 *   the call ends first, and says `timeout`. The work it started is not
 *   stopped by that: a write may still land, which is why a write's timeout
 *   asks the model to read first.
 * - Anything thrown gets its code in one place: the caller's `classify`
 *   (the Studio's, which knows its clients' refusals), else
 *   `classifyBasicError`.
 * - A read that failed because nothing answered (`network`) or because the
 *   page it asked was replaced (`page-reloaded`) is made once more, at once,
 *   and the answer says so. A write never is: it may have landed.
 */
export type RunToolOptions = {
  kind: CallKind;
  /** `null`: the tool bounds its own wait (`build_proposal`, `wait`). */
  deadlineMs: number | null;
  /** What a thrown thing is, as a code: `classifyBasicError` when not given. */
  classify?: (error: unknown, kind: CallKind) => ToolFailure;
};

/** Failures a read is made again for, once. */
const RETRIED_ONCE: ReadonlySet<FailureCode> = new Set<FailureCode>([
  "network",
  "page-reloaded",
]);

export async function runTool(
  run: () => Promise<ToolOutcome>,
  options: RunToolOptions,
): Promise<ToolOutcome> {
  const first = await attempt(run, options);
  if (first.ok || options.kind !== "reads" || !RETRIED_ONCE.has(first.code)) {
    return first;
  }
  const second = await attempt(run, options);
  return second.ok ? { ...second, retried: first.code } : second;
}

async function attempt(
  run: () => Promise<ToolOutcome>,
  options: RunToolOptions,
): Promise<ToolOutcome> {
  let clear = () => {};
  try {
    const work = run();
    if (options.deadlineMs === null) return await work;
    const deadlineMs = options.deadlineMs;
    const deadline = new Promise<never>((_resolve, reject) => {
      const timer = setTimeout(
        () => reject(new DeadlineError(deadlineMs)),
        deadlineMs,
      );
      clear = () => clearTimeout(timer);
    });
    // A work that loses the race and fails later is not unhandled.
    work.catch(() => {});
    return await Promise.race([work, deadline]);
  } catch (error) {
    return (options.classify ?? classifyBasicError)(error, options.kind);
  } finally {
    clear();
  }
}
