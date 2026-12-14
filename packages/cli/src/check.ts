import path from "path";
import picocolors from "picocolors";
import {
  formatCheckResult,
  readEnvFile,
  runChecks,
  runFailed,
  NO_SECRETS,
  type CheckResult,
  type CheckRunEvent,
  type CheckSecrets,
  type ChecksPagesInput,
} from "@valbuild/checks/node";
import { extractValModules } from "@valbuild/core";
import {
  checksPagesConfig,
  findAndEvalValConfigFile,
  loadValModules,
  pageRouterKeys,
} from "@valbuild/server";
import { error, info } from "./logger";

/**
 * `val check`: run the project's checks on this machine, in the developer's
 * own Playwright, against a running app. Free, never counted, and works for
 * any app: a Val project or not.
 *
 * The rules live in `@valbuild/checks/node`'s `runChecks`, which the local
 * Studio and `@valbuild/mcp` call too. This is the terminal around it: flags,
 * printing as results arrive, `--watch`, and the exit code a CI job reads.
 */

export type CheckCommandOptions = {
  root?: string;
  url?: string;
  names: string[];
  headed?: boolean;
  trace?: boolean;
  watch?: boolean;
  envFile?: string;
  remote?: boolean;
};

export const DEFAULT_CHECK_URL = "http://localhost:3000";

export async function check(options: CheckCommandOptions): Promise<void> {
  if (options.remote) {
    info(
      "Running checks in Val's browsers (--remote) is coming in a later release. Without --remote, they run here, in your own Playwright.",
    );
    process.exitCode = 2;
    return;
  }
  const root = path.resolve(options.root ?? process.cwd());
  const url = options.url ?? process.env.VAL_CHECK_URL ?? DEFAULT_CHECK_URL;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("not http");
    }
  } catch {
    error(
      `--url ${JSON.stringify(url)} is not an address. Pass the running app's, like --url http://localhost:3000.`,
    );
    process.exitCode = 2;
    return;
  }

  let secrets: CheckSecrets = NO_SECRETS;
  if (options.envFile) {
    const read = readEnvFile(path.resolve(process.cwd(), options.envFile));
    if (read.status === "error") {
      error(read.message);
      process.exitCode = 2;
      return;
    }
    secrets = read.secrets;
  }

  const runOnce = () =>
    runChecksOnce({
      root,
      url,
      names: options.names,
      headed: options.headed ?? false,
      trace: options.trace ?? false,
      secrets,
    });

  if (options.watch) {
    await watchChecks(root, runOnce);
    return;
  }
  process.exitCode = await runOnce();
}

/**
 * `checks.pages` from `val.config.ts`, with the page routers a `/blog/*`
 * resolves against. Null when the project lists no pages, or has no config at
 * all: any app can run checks.
 */
export async function loadChecksPages(
  root: string,
): Promise<ChecksPagesInput | null> {
  const config = await findAndEvalValConfigFile(root);
  return checksPagesConfig(config, async () => {
    let valModules;
    try {
      valModules = loadValModules(root);
    } catch {
      // No val.modules: no routers, and the pattern says it matched nothing.
      return [];
    }
    const extracted = await extractValModules(valModules);
    return pageRouterKeys(extracted.serializedSchemas, extracted.sources);
  });
}

/** One run, printed as it goes. Answers the exit code. */
async function runChecksOnce(input: {
  root: string;
  url: string;
  names: string[];
  headed: boolean;
  trace: boolean;
  secrets: CheckSecrets;
}): Promise<number> {
  let pages: ChecksPagesInput | null;
  try {
    pages = await loadChecksPages(input.root);
  } catch (err) {
    error(err instanceof Error ? err.message : String(err));
    return 1;
  }
  const outcome = await runChecks({
    root: input.root,
    url: input.url,
    names: input.names,
    pages,
    headed: input.headed,
    trace: input.trace,
    secrets: input.secrets,
    onEvent: printEvent,
  });
  switch (outcome.status) {
    case "ran": {
      const { passed, failed, flaky, notRun } = outcome.run.summary;
      const parts = [picocolors.green(`${passed} passed`)];
      if (flaky > 0) parts.push(picocolors.yellow(`${flaky} flaky`));
      if (failed > 0) parts.push(picocolors.red(`${failed} failed`));
      if (notRun > 0) parts.push(picocolors.red(`${notRun} not run`));
      console.log(
        `\n${parts.join(", ")} in ${(outcome.run.durationMs / 1000).toFixed(1)} s. ${picocolors.dim(
          "Run here, not counted. Results: .val/checks/latest.json",
        )}`,
      );
      return runFailed(outcome.run) ? 1 : 0;
    }
    case "invalid":
      error(
        `The checks could not be loaded, so none ran:\n${outcome.problems
          .map((p) => `  - ${p}`)
          .join("\n")}`,
      );
      return 1;
    case "unknown-names":
    case "no-checks":
    case "unreachable":
      error(outcome.message);
      return outcome.status === "no-checks" ? 1 : 2;
    case "no-playwright":
      error(outcome.message);
      return 2;
  }
}

function colorFor(status: CheckResult["status"]): (text: string) => string {
  switch (status) {
    case "passed":
      return picocolors.green;
    case "flaky":
      return picocolors.yellow;
    case "failed":
    case "not-run":
      return picocolors.red;
  }
}

function printEvent(event: CheckRunEvent): void {
  switch (event.type) {
    case "start":
      console.log(
        `Running ${event.checks} check${event.checks === 1 ? "" : "s"} against ${event.url} ${picocolors.dim(`(Val-Check: ${event.runId})`)}\n`,
      );
      return;
    case "draft-mode":
      if (event.note) console.log(picocolors.dim(`${event.note}\n`));
      return;
    case "sign-in":
      // A failed sign-in is reported on each check that needed it.
      if (event.ok) console.log(picocolors.dim(`Signed in as "${event.name}"`));
      return;
    case "result": {
      const [first, ...rest] = formatCheckResult(event.result).split("\n");
      console.log(
        [
          colorFor(event.result.status)(first),
          ...rest.map(picocolors.dim),
        ].join("\n"),
      );
      return;
    }
  }
}

const WATCH_IGNORED =
  /(^|[\\/])(node_modules|\.git|\.val|dist|test-results)([\\/]|$)/;

function isRelevantCheckFile(filePath: string): boolean {
  const base = path.basename(filePath);
  return (
    base === "val.config.ts" ||
    base === "val.config.js" ||
    /\.check\.[cm]?[jt]sx?$/.test(base) ||
    // A helper a check imports.
    /\.[cm]?[jt]sx?$/.test(base)
  );
}

async function watchChecks(
  root: string,
  runOnce: () => Promise<number>,
): Promise<void> {
  await runOnce();
  const watching = picocolors.dim(
    "Watching check files for changes... (Ctrl+C to exit)",
  );
  console.log(watching);
  // chokidar 5 is ESM-only; loaded as `validate --watch` does.
  const { watch } = await import("chokidar");
  let running = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const trigger = async () => {
    if (running) {
      pending = true;
      return;
    }
    running = true;
    process.stdout.write("\x1b[2J\x1b[3J\x1b[H");
    try {
      await runOnce();
    } catch (err) {
      error(err instanceof Error ? err.message : String(err));
    }
    console.log(watching);
    running = false;
    if (pending) {
      pending = false;
      void trigger();
    }
  };
  const watcher = watch(root, {
    ignoreInitial: true,
    ignored: (watched: string) => WATCH_IGNORED.test(watched),
  });
  watcher.on("all", (_event, changed) => {
    if (!isRelevantCheckFile(changed)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void trigger(), 150);
  });
  process.on("SIGINT", () => {
    void watcher.close().then(() => process.exit(0));
  });
}
