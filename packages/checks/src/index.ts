/**
 * Val checks: short scripts, beside the code they check, that open a page of
 * the site in a real browser and say whether it still basically works.
 *
 * ```ts
 * // src/routes/index.check.ts
 * import { check, expect } from "@valbuild/checks";
 *
 * check("front page", async ({ page }) => {
 *   await page.goto("/");
 *   await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
 * });
 * ```
 *
 * Run them with `npx val check`. The page and `expect` are a typed subset of
 * Playwright's (see `page.ts` and the README for exactly which), so anyone who
 * knows Playwright can write one without reading a doc.
 */
export { check, signIn } from "./check";
export type {
  CheckContext,
  CheckFunction,
  CheckOptions,
  CheckSchedule,
  FailOnConsole,
  SignInContext,
  SignInFunction,
} from "./check";
export { expect } from "./expect";
export { resolveCheckPages, checkPagePatternProblem } from "./pages";
export type { PageRouterKeys, ResolvedCheckPage } from "./pages";
export type {
  LocatorAssertions,
  PageAssertions,
  ValueAssertions,
} from "./expect";
export type {
  AriaRole,
  CheckFinders,
  CheckLocator,
  CheckPage,
  CheckResponse,
  GetByRoleOptions,
  GetByTextOptions,
  LocatorFilter,
} from "./page";
export type {
  CheckFailure,
  CheckFailureKind,
  CheckResult,
  CheckRun,
  CheckStatus,
  DraftModeState,
} from "./results";
