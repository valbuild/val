import type { ValConfig } from "@valbuild/core";
import path from "node:path";
import {
  collectRunnables,
  findPlaywright,
  NO_SECRETS,
  readEnvFile,
  readCheckScreenshot,
  readLatestCheckRun,
  resultsDirOf,
  runChecks,
  type CheckRun,
  type RunChecksOutcome,
} from "@valbuild/checks/node";
import { checksPagesConfig } from "../checksPages";

/**
 * Checks, run by a Val server on the developer's own machine: the local
 * Studio's Run now and `@valbuild/mcp`'s `run_checks`.
 *
 * Node only, and reached only through `localChecks()` -- a dynamic import that
 * `nodePlatform.checks` takes, and only in fs mode -- so Playwright never
 * reaches a production bundle or the browser build of demo mode.
 *
 * The run itself is `@valbuild/checks/node`'s `runChecks`, the one `val check`
 * calls; this adds what a server knows and the CLI finds for itself: the
 * project root, its config's `checks.pages`, and its modules' page routers.
 */

export type LocalChecksProject = {
  /** The project root (fs mode's `cwd`). */
  root: string;
  config: ValConfig;
  /**
   * The project's page routers' keys (`pageRouterKeys`), for `checks.pages`
   * patterns. Asked for only when a pattern needs them.
   */
  routers: () => Promise<{ module: string; keys: string[] }[]>;
};

/** One check, as the Checks view lists it before (or without) a run. */
export type LocalCheckSummary = {
  name: string;
  kind: "check" | "page";
  file: string | null;
  signIn: string | null;
  writes: boolean;
  schedule: string | null;
};

export type LocalChecksState = {
  playwright:
    | { status: "found"; version: string | null }
    | { status: "missing"; installCommand: string; message: string };
  checks: LocalCheckSummary[];
  /** What is wrong with the check files: nothing runs until they are fixed. */
  problems: string[];
  latest: CheckRun | null;
};

function pagesOf(project: LocalChecksProject) {
  return checksPagesConfig(project.config, project.routers);
}

export async function describeLocalChecks(
  project: LocalChecksProject,
): Promise<LocalChecksState> {
  const found = findPlaywright(project.root);
  const collected = collectRunnables(project.root, await pagesOf(project));
  return {
    playwright:
      found.status === "found"
        ? { status: "found", version: found.playwright.version }
        : {
            status: "missing",
            installCommand: found.installCommand,
            message: found.message,
          },
    checks:
      collected.status === "ok"
        ? collected.runnables.map((runnable) => ({
            name: runnable.name,
            kind: runnable.kind,
            file: runnable.file,
            signIn: runnable.options.signIn,
            writes: runnable.options.writes,
            schedule: runnable.options.schedule,
          }))
        : [],
    problems: collected.status === "invalid" ? collected.problems : [],
    latest: readLatestCheckRun(resultsDirOf(project.root)),
  };
}

/** One run at a time per project: two would share a browser's worth of CPU. */
const running = new Set<string>();

export async function runLocalChecks(
  project: LocalChecksProject & {
    /** The site's address: where the request for the run came from. */
    url: string;
    names?: string[];
    /**
     * Check secrets: this file, else the one `VAL_CHECK_ENV_FILE` names
     * (relative to the project root), else none.
     */
    envFile?: string | null;
  },
): Promise<RunChecksOutcome | { status: "busy"; message: string }> {
  if (running.has(project.root)) {
    return {
      status: "busy",
      message:
        "The checks are already running. Their results show here when they finish.",
    };
  }
  running.add(project.root);
  try {
    const envFile = project.envFile ?? process.env.VAL_CHECK_ENV_FILE ?? null;
    let secrets = NO_SECRETS;
    if (envFile) {
      const read = readEnvFile(path.resolve(project.root, envFile));
      if (read.status === "error") {
        return { status: "invalid", problems: [read.message] };
      }
      secrets = read.secrets;
    }
    return await runChecks({
      root: project.root,
      url: project.url,
      names: project.names ?? [],
      pages: await pagesOf(project),
      secrets,
    });
  } finally {
    running.delete(project.root);
  }
}

/** A failure's screenshot, by the path its result names. */
export function localCheckScreenshot(root: string, screenshot: string) {
  return readCheckScreenshot(root, resultsDirOf(root), screenshot);
}

export function latestLocalChecks(root: string): CheckRun | null {
  return readLatestCheckRun(resultsDirOf(root));
}

/** A run as text, for a terminal or a model. */
export { formatCheckRun } from "@valbuild/checks/node";
