import type { CheckLocator, CheckPage } from "./page";

/**
 * `expect`, as a check uses it: Playwright's own, narrowed the way the page is
 * (see `page.ts`).
 *
 * There is no second implementation of a matcher here. Whoever runs the check
 * installs the `expect` of the Playwright it drives -- `@playwright/test`'s on
 * a developer's machine, `@cloudflare/playwright/test`'s on Val's platform --
 * and this hands the call to it. So `toBeVisible` waits and retries exactly as
 * it does in a Playwright test, and its failure message is Playwright's.
 */

type Timeout = { timeout?: number };

export type LocatorAssertions = {
  toBeVisible(options?: Timeout & { visible?: boolean }): Promise<void>;
  toBeHidden(options?: Timeout): Promise<void>;
  toBeEnabled(options?: Timeout & { enabled?: boolean }): Promise<void>;
  toBeDisabled(options?: Timeout): Promise<void>;
  toBeChecked(options?: Timeout & { checked?: boolean }): Promise<void>;
  toBeFocused(options?: Timeout): Promise<void>;
  toBeAttached(options?: Timeout & { attached?: boolean }): Promise<void>;
  toBeEmpty(options?: Timeout): Promise<void>;
  toHaveText(
    expected: string | RegExp | ReadonlyArray<string | RegExp>,
    options?: Timeout & { ignoreCase?: boolean; useInnerText?: boolean },
  ): Promise<void>;
  toContainText(
    expected: string | RegExp | ReadonlyArray<string | RegExp>,
    options?: Timeout & { ignoreCase?: boolean; useInnerText?: boolean },
  ): Promise<void>;
  toHaveValue(value: string | RegExp, options?: Timeout): Promise<void>;
  toHaveAttribute(
    name: string,
    value: string | RegExp,
    options?: Timeout,
  ): Promise<void>;
  toHaveCount(count: number, options?: Timeout): Promise<void>;
  /** The same assertions, negated: `expect(menu).not.toBeVisible()`. */
  readonly not: LocatorAssertions;
};

export type PageAssertions = {
  toHaveURL(url: string | RegExp, options?: Timeout): Promise<void>;
  toHaveTitle(title: string | RegExp, options?: Timeout): Promise<void>;
  readonly not: PageAssertions;
};

/** For a plain value: what `textContent()` or `count()` answered. */
export type ValueAssertions = {
  toBe(expected: unknown): void;
  toEqual(expected: unknown): void;
  toBeTruthy(): void;
  toBeFalsy(): void;
  toBeDefined(): void;
  toBeUndefined(): void;
  toBeNull(): void;
  toContain(expected: unknown): void;
  toMatch(expected: string | RegExp): void;
  toHaveLength(length: number): void;
  toBeGreaterThan(expected: number): void;
  toBeGreaterThanOrEqual(expected: number): void;
  toBeLessThan(expected: number): void;
  toBeLessThanOrEqual(expected: number): void;
  readonly not: ValueAssertions;
};

/** Every assertion, which is what a runner's `expect` hands back. */
export type AnyAssertions = LocatorAssertions &
  PageAssertions &
  ValueAssertions;

/**
 * What a runner installs: the `expect` of the Playwright it drives.
 *
 * Installed on `globalThis` rather than in this
 * module, because the check file and the runner can load two copies of this
 * package (the project's and the CLI's), and an `expect` installed in one copy
 * would be invisible to the other.
 */
export type ChecksRuntime = {
  expect: (actual: unknown) => AnyAssertions;
};

declare global {
  var __valbuildChecksRuntime: ChecksRuntime | undefined;
}

export function installChecksRuntime(runtime: ChecksRuntime | null): void {
  globalThis.__valbuildChecksRuntime = runtime ?? undefined;
}

function currentRuntime(): ChecksRuntime {
  const runtime = globalThis.__valbuildChecksRuntime;
  if (!runtime) {
    throw new Error(
      "expect() from @valbuild/checks works inside a check that is being run. Run your checks with `npx val check`.",
    );
  }
  return runtime;
}

export function expect(actual: CheckLocator): LocatorAssertions;
export function expect(actual: CheckPage): PageAssertions;
export function expect(actual: unknown): ValueAssertions;
export function expect(actual: unknown): AnyAssertions {
  return currentRuntime().expect(actual);
}
