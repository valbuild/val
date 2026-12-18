import { runTool as runSharedTool } from "@valbuild/shared/codeTools";
import {
  classifyError,
  type CallKind,
  type ClassifyContext,
  type ToolOutcome,
} from "./toolOutcome";

/**
 * How one call of an assistant tool is run in the Studio: the shared runner
 * (`@valbuild/shared/codeTools`, where content's server runs the read tools
 * too), with the Studio's own classifier, which tells its clients' refusals
 * apart (signed out, code mode off, the plan).
 */
export type RunToolOptions = {
  kind: CallKind;
  /** `null`: the tool bounds its own wait (`build_proposal`, `wait`). */
  deadlineMs: number | null;
  /** What `classifyError` needs besides the kind. */
  classify?: Omit<ClassifyContext, "kind">;
};

export function runTool(
  run: () => Promise<ToolOutcome>,
  options: RunToolOptions,
): Promise<ToolOutcome> {
  return runSharedTool(run, {
    kind: options.kind,
    deadlineMs: options.deadlineMs,
    classify: (error, kind) =>
      classifyError(error, { ...options.classify, kind }),
  });
}
