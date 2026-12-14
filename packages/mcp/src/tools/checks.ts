import { localChecks, pageRouterKeys } from "@valbuild/server";
import { z } from "zod";
import { defineTool, err, ok, type ValToolImpl } from "./defineTool";

/**
 * `run_checks` and `get_check_results`: the project's checks, run on this
 * machine, so a developer's own agent can write a check, run it and fix what
 * it finds before anything is pushed.
 *
 * Local only in this release, like the Studio's Run now: the same runner as
 * `val check` (`@valbuild/checks/node`), in the developer's own Playwright,
 * reached through `localChecks()` so nothing loads it until a check runs.
 * On a deployed app these answer `unsupported`; Val's platform runs checks
 * there in a later release.
 */

const NOT_LOCAL =
  "Checks run on the developer's machine in this release: this MCP server is not in local development (fs mode). Run `npx val check` against the app instead.";

export function checksTools(): ValToolImpl[] {
  return [
    defineTool(
      {
        name: "run_checks",
        title: "Run checks",
        description:
          "Run the project's checks (the `*.check.ts` files, written with `check()` from @valbuild/checks, and the pages in `checks.pages` in val.config) in a real browser against the running app, and answer with each check's result: passed, failed, flaky (failed, then passed when tried again) or not run, and for a failure, why, the console's errors, the failed requests and a screenshot's path. Runs locally in the developer's own Playwright and is not counted. A check that changes data needs `writes: true`. Use it after writing or changing a check, or a page a check covers.",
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
          return err("unsupported", NOT_LOCAL);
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
          "The last run of the project's checks on this machine, whether `run_checks`, `npx val check` or the Studio's Run now ran it: each check's result and, for a failure, why, the console's errors, the failed requests and a screenshot's path.",
        inputSchema: z.object({}),
        annotations: { readOnlyHint: true, idempotentHint: true },
      },
      async (_args, { config }) => {
        if (config.mode !== "fs") {
          return err("unsupported", NOT_LOCAL);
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
