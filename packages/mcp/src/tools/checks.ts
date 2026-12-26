import {
  isPendingSuite,
  localChecks,
  pageRouterKeys,
  readPlatformChecks,
  startPlatformChecks,
  waitForPlatformSuite,
  type PlatformCredential,
  type PlatformSuiteJson,
  type ValServerConfig,
} from "@valbuild/server";
import { z } from "zod";
import { defineTool, err, ok, type ValToolImpl } from "./defineTool";
import type { ValToolContext, ValToolResult } from "./types";

/**
 * `run_checks` and `get_check_results`: the project's checks.
 *
 * - **In local development (fs mode)** they run on this machine, so a
 *   developer's own agent can write a check, run it and fix what it finds
 *   before anything is pushed: the same runner as `val check`
 *   (`@valbuild/checks/node`), in the developer's own Playwright, reached
 *   through `localChecks()` so nothing loads it until a check runs. Not
 *   counted.
 * - **On a deployed app (proxy mode)** they run on Val's platform, in Val's
 *   browsers, against the site (or the proposal the app is serving), and
 *   read its results: `platformChecks.ts` in `@valbuild/server`, with the
 *   app's API key and the caller as the editor. Counted, as Run now in the
 *   Studio is.
 */

/** The platform's answer as a tool's: a summary a model reads, and the suite. */
function platformAnswer(suite: PlatformSuiteJson): ValToolResult {
  if (isPendingSuite(suite)) {
    return err(
      "unsupported",
      `The checks have not answered after 6 minutes: they are ${suite.state === "queued" ? "waiting for one of Val's browsers" : "still running"}. Read them later with \`get_check_results\`.`,
    );
  }
  if (suite.state === "could-not-run") {
    return err("unsupported", suite.reason ?? "The checks could not run.");
  }
  const lines = suite.results.map((r) => {
    const mark = { passed: "✓", failed: "✗", flaky: "~", "not-run": "-" }[
      r.status
    ];
    return [
      `${mark} ${r.name}${r.status === "flaky" ? " (flaky)" : r.status === "not-run" ? " (not run)" : ""}`,
      ...(r.failure ? [`    ${r.failure.message}`] : []),
      ...(r.console.length > 0 && r.status !== "passed"
        ? [`    Console errors: ${r.console.slice(0, 3).join(" | ")}`]
        : []),
    ].join("\n");
  });
  const { passed, failed, flaky, notRun } = suite.summary;
  return ok({
    summary: [
      ...lines,
      "",
      `${passed} passed, ${failed} failed, ${flaky} flaky, ${notRun} not run, against ${suite.url ?? "the site"}. Run in Val's browsers, and counted.`,
    ].join("\n"),
    suite,
  });
}

/** The app's key, and the verified caller as the editor. Null outside proxy mode. */
function platformOf(
  config: ValServerConfig,
  ctx: ValToolContext,
):
  | { contentUrl: string; project: string; credential: PlatformCredential }
  | { problem: string } {
  if (config.mode !== "http" || !config.apiKey || !config.project) {
    return {
      problem:
        "Val's platform runs checks for a deployed app with VAL_API_KEY and VAL_PROJECT set; this one has neither. Run `npx val check` against the app instead.",
    };
  }
  return {
    contentUrl: config.valContentUrl,
    project: config.project,
    credential: {
      apiKey: config.apiKey,
      ...(ctx.auth ? { profileId: ctx.auth.profileId } : {}),
    },
  };
}

export function checksTools(): ValToolImpl[] {
  return [
    defineTool(
      {
        name: "run_checks",
        title: "Run checks",
        description:
          "Run the project's checks (the `*.check.ts` files, written with `check()` from @valbuild/checks, and the pages in `checks.pages` in val.config) in a real browser against the running app, and answer with each check's result: passed, failed, flaky (failed, then passed when tried again) or not run, and for a failure, why, the console's errors, the failed requests and a screenshot's path. In local development it runs in the developer's own Playwright and is not counted; on a deployed app it runs in Val's browsers against the site, and is counted. A check that changes data needs `writes: true`. Use it after writing or changing a check, or a page a check covers.",
        inputSchema: z.object({
          names: z
            .array(z.string())
            .optional()
            .describe(
              "Only the checks with these names (a check's name is its first argument; a page's is its path). Default: every check.",
            ),
          url: z
            .string()
            .optional()
            .describe(
              "The running app's address. Default: the address this MCP server answers on.",
            ),
        }),
        // Not read-only: a check with `writes: true` changes the site's data
        // the way a visitor would (an order, a form). It never changes content.
        annotations: { readOnlyHint: false, destructiveHint: false },
      },
      async ({ names, url }, { config, ctx, state }) => {
        if (config.mode !== "fs") {
          const platform = platformOf(config, ctx);
          if ("problem" in platform)
            return err("unsupported", platform.problem);
          const started = await startPlatformChecks({
            ...platform,
            trigger: "mcp",
            ...(names ? { names } : {}),
            ...(config.mode === "http" && config.proposal
              ? { target: { kind: "proposal", name: config.proposal.name } }
              : {}),
          });
          if (started.status === "error") {
            return err("unsupported", started.message);
          }
          const done = await waitForPlatformSuite({
            ...platform,
            suite: started.suite.id,
          });
          if (done.status === "error") return err("unsupported", done.message);
          return platformAnswer(done.suite);
        }
        const siteUrl = url ?? ctx.siteUrl ?? null;
        if (siteUrl === null) {
          return err(
            "invalid-args",
            "Pass `url`: the address the app runs at, like http://localhost:3000.",
          );
        }
        const checks = await localChecks();
        const outcome = await checks.runLocalChecks({
          root: config.cwd,
          config: config.config,
          routers: async () =>
            pageRouterKeys(state.serializedSchemas, state.sources),
          url: siteUrl,
          names,
        });
        switch (outcome.status) {
          case "ran":
            return ok({
              summary: checks.formatCheckRun(outcome.run),
              run: outcome.run,
            });
          case "invalid":
            return err(
              "validation-failed",
              `The check files have problems, so nothing ran:\n${outcome.problems.join("\n")}`,
            );
          case "unknown-names":
            return err("not-found", outcome.message);
          case "no-checks":
            return err("not-found", outcome.message);
          case "busy":
            return err("conflict", outcome.message);
          case "unreachable":
          case "no-playwright":
            return err("unsupported", outcome.message);
        }
      },
    ),
    defineTool(
      {
        name: "get_check_results",
        title: "Get check results",
        description:
          "The last run of the project's checks: on this machine in local development (whether `run_checks`, `npx val check` or the Studio's Run now ran it), on Val's platform for a deployed app. Each check's result and, for a failure, why, the console's errors and the failed requests.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (_args, { config, ctx }) => {
        if (config.mode !== "fs") {
          const platform = platformOf(config, ctx);
          if ("problem" in platform)
            return err("unsupported", platform.problem);
          // Where `run_checks` runs them: the proposal the app serves, or the site.
          const proposal =
            config.mode === "http" ? (config.proposal?.name ?? null) : null;
          const read = await readPlatformChecks({ ...platform, proposal });
          if (read.status === "error") return err("unsupported", read.message);
          if (!read.checks.hosted) {
            return err(
              "unsupported",
              "This project runs on its own hosting, so Val's browsers do not run its checks. Run `npx val check --url <the site>` instead.",
            );
          }
          const latest = read.checks.suites.find(
            (s) =>
              !isPendingSuite(s) &&
              (s.target.kind === "proposal" ? s.target.name : null) ===
                proposal &&
              // Made to compare a proposal with: a few checks of the site.
              s.trigger !== "compare",
          );
          if (latest === undefined) {
            return err(
              "not-found",
              "The checks have not run on Val's platform yet. Run them with `run_checks`.",
            );
          }
          return platformAnswer(latest);
        }
        const checks = await localChecks();
        const latest = checks.latestLocalChecks(config.cwd);
        if (latest === null) {
          return err(
            "not-found",
            "The checks have not run on this machine yet. Run them with `run_checks`.",
          );
        }
        return ok({ summary: checks.formatCheckRun(latest), run: latest });
      },
    ),
  ];
}
