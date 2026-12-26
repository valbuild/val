import type { AITool } from "../../hooks/useAIWebSocket";
import type { ProposalJson } from "../../proposals/proposalsClient";
import { runChecksOnPlatform, type PlatformRunClient } from "./platformRun";

/**
 * `run_checks`: the assistant, in a proposal, runs the project's checks in
 * Val's browsers at the proposal's address -- after Apply fix, to see the
 * fix work. The same run as Run again in the Checks view
 * (`runChecksOnPlatform`), counted the same; the Checks UX stories say it
 * of both: "it always runs".
 *
 * A check runs against what the proposal's address serves, so a run before
 * the staged code is built would judge the code from before the fix. It
 * waits for the build first, and says so when the build failed.
 */

export const RUN_CHECKS_TOOL: AITool = {
  name: "run_checks",
  description:
    "Run the project's checks (*.check.ts, and checks.pages) in Val's browsers against this proposal, once its build has the staged code, and answer each one's result. Counts as a run. " +
    "Use it after a fix to a failing check, with names: the checks to run. Without names, every check runs.",
  parameters: {
    type: "object",
    properties: {
      names: {
        type: "array",
        items: { type: "string" },
        description: "The checks to run, by name, e.g. ['front page'].",
      },
    },
    required: [],
  },
  // Waits for a build, then for a run that can wait for a browser.
  timeoutMs: 15 * 60_000,
};

/** How long the run waits for the proposal's build of what is staged. */
export const BUILD_WAIT_MS = 6 * 60_000;
const BUILD_POLL_MS = 2_000;

export type RunChecksToolDeps = {
  /** The proposal, read again while it builds. */
  readProposal: () => Promise<Pick<ProposalJson, "staged" | "serverBuild">>;
  /**
   * Build what is staged. The Studio's own build of it waits for the
   * assistant's turn to end, and the turn waits for this tool.
   */
  build: () => Promise<{ error: string } | null>;
  client: PlatformRunClient;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

export type RunChecksAnswer = { result: unknown; isError: boolean };

function namesOf(args: unknown): string[] | null | "invalid" {
  if (typeof args !== "object" || args === null || !("names" in args)) {
    return null;
  }
  const names = args.names;
  if (names === undefined || names === null) return null;
  if (!Array.isArray(names) || !names.every((n) => typeof n === "string")) {
    return "invalid";
  }
  return names.length === 0 ? null : names;
}

export async function runChecksTool(
  args: unknown,
  deps: RunChecksToolDeps,
): Promise<RunChecksAnswer> {
  const names = namesOf(args);
  if (names === "invalid") {
    return {
      result: {
        success: false,
        error: "names is a list of check names, e.g. ['front page'].",
      },
      isError: true,
    };
  }
  const sleep =
    deps.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const until = now() + BUILD_WAIT_MS;
  /** The builds started here, one per staged code, and how each failed. */
  const builds = new Map<string | null, { error: string | null }>();
  for (;;) {
    const proposal = await deps.readProposal();
    const staged = proposal.staged;
    if (staged === null || staged === undefined || !staged.buildRequired) {
      break;
    }
    const build = proposal.serverBuild ?? null;
    if (
      build !== null &&
      build.inputs === staged.inputs &&
      build.state === "failed"
    ) {
      return {
        result: {
          success: false,
          error: `The proposal's build of the staged code failed, so the checks would run against the code from before it: ${build.error ?? "Val Build could not build it."} Fix the build first.`,
        },
        isError: true,
      };
    }
    const mine = builds.get(staged.inputs);
    if (mine !== undefined && mine.error !== null) {
      return {
        result: {
          success: false,
          error: `The staged code was not built, so the checks would run against the code from before it: ${mine.error}`,
        },
        isError: true,
      };
    }
    if (
      mine === undefined &&
      !(build?.state === "pending" && build.inputs === staged.inputs)
    ) {
      const started: { error: string | null } = { error: null };
      builds.set(staged.inputs, started);
      void deps
        .build()
        .catch((error: unknown) => ({
          error: error instanceof Error ? error.message : String(error),
        }))
        .then((answer) => {
          if (answer !== null) started.error = answer.error;
        });
    }
    if (now() >= until) {
      return {
        result: {
          success: false,
          error:
            "The proposal's build of the staged code did not finish within 6 minutes, so the checks were not run. Run them again once it has built.",
        },
        isError: true,
      };
    }
    await sleep(BUILD_POLL_MS);
  }
  const outcome = await runChecksOnPlatform(
    deps.client,
    { names, again: true },
    { sleep, now },
  );
  switch (outcome.status) {
    case "could-not-start":
      return {
        result: { success: false, error: outcome.message },
        isError: true,
      };
    case "stopped":
      return {
        result: { success: false, error: "The run was stopped." },
        isError: true,
      };
    case "gave-up":
      return {
        result: {
          success: false,
          error:
            "The checks did not answer within 6 minutes: Val's browsers may be busy. Try again later.",
        },
        isError: true,
      };
    case "answered": {
      const suite = outcome.suite;
      if (suite.state === "could-not-run") {
        return {
          result: {
            success: false,
            error: `The checks could not run: ${suite.reason ?? "Val's browsers did not answer"}. That is Val's, not the site's.`,
          },
          isError: true,
        };
      }
      return {
        result: {
          success: true,
          summary: suite.summary,
          results: suite.results.map((result) => ({
            name: result.name,
            status: result.status,
            failure: result.failure,
            console: result.console,
            failedRequests: result.failedRequests,
          })),
        },
        isError: false,
      };
    }
  }
}
