import path from "node:path";
import { execFile } from "node:child_process";
import { expect, test } from "@playwright/test";
import { TANSTACK_APP_URL } from "../apps";
import { openStudio, test as studioTest } from "../studio";

/**
 * The showcase's checks, run the way a developer runs them: `val check`, the
 * CLI's packaged entry, against the running `examples/tanstack`.
 *
 * This is what keeps `@valbuild/checks` honest end to end: the check files are
 * the showcase's own (`src/routes/*.check.ts`, and `checks.pages` in its
 * `val.config.ts`), loaded and run by the CLI in a real browser, signed in to
 * the site's own login for the dashboard. The rules themselves are pinned by
 * `runChecks.test.ts` in `packages/checks`.
 */

const ROOT = process.cwd();
const CLI = path.join(ROOT, "packages", "cli", "bin.js");
const EXAMPLE = path.join(ROOT, "examples", "tanstack");

type CliRun = { code: number; output: string };

function valCheck(
  args: string[],
  chromium: string | undefined,
): Promise<CliRun> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, "check", "--root", EXAMPLE, "--url", TANSTACK_APP_URL, ...args],
      {
        cwd: ROOT,
        timeout: 150_000,
        env: {
          ...process.env,
          // The Chromium this suite launches, where it is not Playwright's own.
          ...(chromium !== undefined ? { VAL_CHECK_CHROMIUM: chromium } : {}),
          NO_COLOR: "1",
        },
      },
      (error, stdout, stderr) => {
        const code =
          error === null ? 0 : typeof error.code === "number" ? error.code : 1;
        resolve({ code, output: `${stdout}\n${stderr}` });
      },
    );
  });
}

function chromiumOf(info: ReturnType<typeof test.info>): string | undefined {
  return info.project.use.launchOptions?.executablePath;
}

test.describe("val check", () => {
  test.setTimeout(180_000);

  test("runs the showcase's checks, a signed-in one among them", async () => {
    const run = await valCheck(
      ["--env-file", path.join(EXAMPLE, ".env.checks")],
      chromiumOf(test.info()),
    );
    expect(run.output).toContain('Signed in as "member"');
    for (const name of [
      "front page",
      "showcase renders without console errors",
      "dashboard greets the member",
      // checks.pages
      "/",
      "/posts/*",
      "/docs/*",
      "/showcase",
    ]) {
      expect(run.output).toContain(`✓ ${name}`);
    }
    expect(run.output).toMatch(/7 passed/);
    expect(run.code, run.output).toBe(0);
  });

  test("without the check secrets, the signed-in check names what is missing", async () => {
    const run = await valCheck(
      ["dashboard greets the member"],
      chromiumOf(test.info()),
    );
    expect(run.output).toContain("dashboard greets the member (not run)");
    expect(run.output).toContain("CHECK_MEMBER_NAME");
    expect(run.output).toContain("--env-file");
    expect(run.code).toBe(1);
  });

  test("a name that is not a check is refused, with the ones there are", async () => {
    const run = await valCheck(["front pages"], chromiumOf(test.info()));
    expect(run.output).toContain('No check is called "front pages"');
    expect(run.output).toContain('"front page"');
    expect(run.code).toBe(2);
  });
});

/**
 * Run now, in the local Studio: the Checks view runs a check on this machine,
 * through the app's own Val server, and shows its result.
 */
studioTest.describe("the Studio's Checks view", () => {
  studioTest.setTimeout(120_000);

  studioTest("runs a check and shows that it passed", async ({ page }) => {
    await openStudio(page, "/val/checks");
    const view = page.getByTestId("checks-view");
    await expect(view.getByText("Local · not counted")).toBeVisible();
    await expect(view.getByText("front page", { exact: true })).toBeVisible();
    await view.getByRole("button", { name: "Run front page" }).click();
    const row = view.getByRole("row").filter({ hasText: "front page" }).first();
    await expect(row.getByText("Passed")).toBeVisible({ timeout: 60_000 });
    await expect(view.getByText(/Last run .* against http/)).toBeVisible();
  });
});
