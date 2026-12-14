import type { CheckPage } from "./page";

/**
 * `check` and `signIn`: how a `*.check.ts` file declares what it checks.
 *
 * Declaring is all these do. Calling `check(...)` registers the check with
 * whoever is loading the file (`val check`, the local Studio, Val's platform)
 * and returns; nothing runs until that loader decides to run it. Options are
 * validated here, at declaration, so a check with a 2-minute timeout fails
 * the moment its file is loaded, with the check's name, rather than halfway
 * through a run.
 */

/**
 * A schedule: how often the check runs against the live site. A number and a
 * unit, `m`, `h` or `d`. The shortest is `1m`.
 */
export type CheckSchedule = `${number}m` | `${number}h` | `${number}d`;

/**
 * `true` fails the check on any error the browser's console shows, which
 * includes uncaught errors and React's hydration errors. `{ allow }` does the
 * same, except for messages that match one of the patterns.
 */
export type FailOnConsole = boolean | { allow: RegExp[] };

export type CheckOptions = {
  /**
   * Run this check against the live site on a schedule, as well as before a
   * publish. Off by default; `1m` is the shortest.
   *
   * Schedules run on Val's platform with paid checks. `val check` and the
   * local Studio accept and validate a schedule, and run the check when they
   * are asked to, not on the schedule.
   */
  schedule?: CheckSchedule;
  /** Run this check before a publish. Default `true`. */
  beforePublish?: boolean;
  /**
   * Start signed in, as the named `signIn(...)` left the browser. The sign-in
   * runs once per run of the checks, however many checks name it.
   */
  signIn?: string;
  /** Milliseconds. Default 15 000 (15 s), at most 60 000. */
  timeout?: number;
  /** Fail on errors in the browser's console. Off by default. */
  failOnConsole?: FailOnConsole;
  /**
   * This check changes data: it sends requests other than GET, HEAD and
   * OPTIONS to the site (a form, an order, a comment).
   *
   * Without it, such a request fails the check and is not sent: "This check
   * sent POST /api/orders. If it should, add `writes: true`." Requests to the
   * Studio's own `/api/val` are not counted.
   *
   * Every request a check sends carries the header `Val-Check: <run id>`, and
   * a check with `writes: true` also `Val-Check-Writes: 1`, so the site can
   * tell: send them to a test backend, skip the email, or mark the order as a
   * test.
   */
  writes?: boolean;
};

/** What a check's function is handed. */
export type CheckContext = {
  page: CheckPage;
};

/** What a sign-in's function is handed. */
export type SignInContext = {
  page: CheckPage;
  /**
   * The check secrets: credentials for a test user, never a real one. Reading
   * one that is not set fails the sign-in, naming the secret and where it was
   * looked for.
   */
  secrets: Readonly<Record<string, string>>;
};

export type CheckFunction = (context: CheckContext) => Promise<void>;
export type SignInFunction = (context: SignInContext) => Promise<void>;

/** A check, as a loader collects it. Options are validated and defaulted. */
export type CheckDefinition = {
  name: string;
  options: ResolvedCheckOptions;
  fn: CheckFunction;
  /** The file that declared it, when the loader knows. */
  file: string | null;
};

export type SignInDefinition = {
  name: string;
  timeout: number;
  fn: SignInFunction;
  file: string | null;
};

export type ResolvedCheckOptions = {
  schedule: CheckSchedule | null;
  /** The schedule in milliseconds, or null. */
  scheduleMs: number | null;
  beforePublish: boolean;
  signIn: string | null;
  timeout: number;
  failOnConsole: FailOnConsole;
  writes: boolean;
};

export const DEFAULT_CHECK_TIMEOUT_MS = 15_000;
export const MAX_CHECK_TIMEOUT_MS = 60_000;
export const MIN_SCHEDULE_MS = 60_000;
export const DEFAULT_SIGN_IN_TIMEOUT_MS = 30_000;

const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 };

/** A wrong option, named with the check it is on. */
export class CheckDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckDefinitionError";
  }
}

/** `"15m"` → 900 000, or a message saying what is accepted. */
export function parseSchedule(
  schedule: string,
): { ok: true; ms: number } | { ok: false; message: string } {
  const match = /^(\d+)(m|h|d)$/.exec(schedule.trim());
  if (!match) {
    return {
      ok: false,
      message: `"${schedule}" is not a schedule. Write a number and a unit: "1m", "15m", "2h" or "1d".`,
    };
  }
  const unit = match[2];
  const ms =
    Number(match[1]) *
    (unit === "m" ? UNIT_MS.m : unit === "h" ? UNIT_MS.h : UNIT_MS.d);
  if (ms < MIN_SCHEDULE_MS) {
    return {
      ok: false,
      message: `"${schedule}" is shorter than the shortest schedule, "1m".`,
    };
  }
  return { ok: true, ms };
}

function isRegExp(value: unknown): value is RegExp {
  // Not `instanceof`: a check file evaluated in another realm (a vm context,
  // an isolate) has its own RegExp.
  return Object.prototype.toString.call(value) === "[object RegExp]";
}

/** Whether `value` is a valid `failOnConsole`, and why not. */
export function failOnConsoleProblem(value: unknown): string | null {
  if (value === undefined || typeof value === "boolean") return null;
  if (
    typeof value === "object" &&
    value !== null &&
    "allow" in value &&
    Array.isArray(value.allow) &&
    value.allow.every(isRegExp)
  ) {
    return null;
  }
  return "failOnConsole is `true`, `false` or `{ allow: [/pattern/] }`.";
}

export function resolveCheckOptions(
  name: string,
  options: CheckOptions,
): ResolvedCheckOptions {
  const where = `The check "${name}"`;
  let scheduleMs: number | null = null;
  if (options.schedule !== undefined) {
    const parsed = parseSchedule(options.schedule);
    if (!parsed.ok) {
      throw new CheckDefinitionError(`${where}: ${parsed.message}`);
    }
    scheduleMs = parsed.ms;
  }
  const timeout = options.timeout ?? DEFAULT_CHECK_TIMEOUT_MS;
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new CheckDefinitionError(
      `${where}: timeout is in milliseconds, and has to be more than 0. Got ${timeout}.`,
    );
  }
  if (timeout > MAX_CHECK_TIMEOUT_MS) {
    throw new CheckDefinitionError(
      `${where}: timeout is ${timeout} ms, and the longest a check may take is ${MAX_CHECK_TIMEOUT_MS} ms (60 s). A check answers "does the page basically work" in seconds; split a longer one in two.`,
    );
  }
  const consoleProblem = failOnConsoleProblem(options.failOnConsole);
  if (consoleProblem) {
    throw new CheckDefinitionError(`${where}: ${consoleProblem}`);
  }
  if (options.signIn !== undefined && options.signIn.trim() === "") {
    throw new CheckDefinitionError(
      `${where}: signIn names a sign-in, and is empty.`,
    );
  }
  return {
    schedule: options.schedule ?? null,
    scheduleMs,
    beforePublish: options.beforePublish ?? true,
    signIn: options.signIn ?? null,
    timeout,
    failOnConsole: options.failOnConsole ?? false,
    writes: options.writes ?? false,
  };
}

/**
 * Where declarations go while a file is loaded.
 *
 * On `globalThis`, for the reason the runtime is
 * (`expect.ts`): the check file may import a different copy of this package
 * than the loader did.
 */
export type CheckCollector = {
  file: string | null;
  checks: CheckDefinition[];
  signIns: SignInDefinition[];
};

declare global {
  var __valbuildChecksCollector: CheckCollector | undefined;
}

/**
 * Collect what `run` declares. Loaders call this around evaluating a file;
 * the declarations come back instead of going anywhere global.
 */
export function collectChecks(
  file: string | null,
  run: () => void,
): CheckCollector {
  const previous = globalThis.__valbuildChecksCollector;
  const collector: CheckCollector = { file, checks: [], signIns: [] };
  globalThis.__valbuildChecksCollector = collector;
  try {
    run();
  } finally {
    globalThis.__valbuildChecksCollector = previous;
  }
  return collector;
}

function activeCollector(): CheckCollector | null {
  return globalThis.__valbuildChecksCollector ?? null;
}

function checkName(kind: string, name: unknown): string {
  if (typeof name !== "string" || name.trim() === "") {
    throw new CheckDefinitionError(
      `${kind}(name, ...) needs a name: a short sentence that says what is checked, like "front page" or "dashboard shows the member's name".`,
    );
  }
  return name;
}

/**
 * Declare a check.
 *
 * @example
 * import { check, expect } from "@valbuild/checks";
 *
 * check("front page", async ({ page }) => {
 *   await page.goto("/");
 *   await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
 * });
 *
 * check("dashboard", { signIn: "member" }, async ({ page }) => {
 *   await page.goto("/dashboard");
 *   await expect(page.getByText("Signed in as")).toBeVisible();
 * });
 */
export function check(name: string, fn: CheckFunction): void;
export function check(
  name: string,
  options: CheckOptions,
  fn: CheckFunction,
): void;
export function check(
  name: string,
  optionsOrFn: CheckOptions | CheckFunction,
  maybeFn?: CheckFunction,
): void {
  const checked = checkName("check", name);
  const fn = typeof optionsOrFn === "function" ? optionsOrFn : maybeFn;
  const options = typeof optionsOrFn === "function" ? {} : optionsOrFn;
  if (typeof fn !== "function") {
    throw new CheckDefinitionError(
      `The check "${checked}" has no function: check("${checked}", async ({ page }) => { ... }).`,
    );
  }
  const definition: CheckDefinition = {
    name: checked,
    options: resolveCheckOptions(checked, options),
    fn,
    file: null,
  };
  const collector = activeCollector();
  if (collector) {
    collector.checks.push({ ...definition, file: collector.file });
  }
}

/**
 * Declare how to sign in to the site, under a name checks refer to with
 * `{ signIn: "<name>" }`.
 *
 * It runs once per run of the checks, and every check that names it starts
 * from the browser's storage it left (cookies and local storage), so ten
 * signed-in checks cost one sign-in. A sign-in that fails fails every check
 * that needs it, with one message.
 *
 * Use a test user, never a real person's account: the credentials are check
 * secrets (`val check --env-file`).
 *
 * @example
 * import { signIn, expect } from "@valbuild/checks";
 *
 * signIn("member", async ({ page, secrets }) => {
 *   await page.goto("/login");
 *   await page.getByLabel("Email").fill(secrets.CHECK_MEMBER_EMAIL);
 *   await page.getByLabel("Password").fill(secrets.CHECK_MEMBER_PASSWORD);
 *   await page.getByRole("button", { name: "Sign in" }).click();
 *   await expect(page).toHaveURL(/dashboard/);
 * });
 */
export function signIn(name: string, fn: SignInFunction): void;
export function signIn(
  name: string,
  options: { timeout?: number },
  fn: SignInFunction,
): void;
export function signIn(
  name: string,
  optionsOrFn: { timeout?: number } | SignInFunction,
  maybeFn?: SignInFunction,
): void {
  const checked = checkName("signIn", name);
  const fn = typeof optionsOrFn === "function" ? optionsOrFn : maybeFn;
  const options = typeof optionsOrFn === "function" ? {} : optionsOrFn;
  if (typeof fn !== "function") {
    throw new CheckDefinitionError(
      `The sign-in "${checked}" has no function: signIn("${checked}", async ({ page, secrets }) => { ... }).`,
    );
  }
  const timeout = options.timeout ?? DEFAULT_SIGN_IN_TIMEOUT_MS;
  if (
    !Number.isFinite(timeout) ||
    timeout <= 0 ||
    timeout > MAX_CHECK_TIMEOUT_MS
  ) {
    throw new CheckDefinitionError(
      `The sign-in "${checked}": timeout is in milliseconds, more than 0 and at most ${MAX_CHECK_TIMEOUT_MS}. Got ${timeout}.`,
    );
  }
  const collector = activeCollector();
  if (collector) {
    collector.signIns.push({
      name: checked,
      timeout,
      fn,
      file: collector.file,
    });
  }
}
