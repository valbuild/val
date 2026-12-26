import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Page,
} from "playwright";
import {
  resolveCheckOptions,
  type CheckDefinition,
  type FailOnConsole,
  type ResolvedCheckOptions,
  type SignInDefinition,
} from "../check";
import { installChecksRuntime } from "../expect";
import type { CheckPage } from "../page";
import { resolveCheckPages, type PageRouterKeys } from "../pages";
import {
  summarize,
  type CheckFailure,
  type CheckResult,
  type CheckRun,
  type DraftModeState,
} from "../results";
import { findCheckFiles, loadChecks } from "./loadChecks";
import {
  findPlaywright,
  isMissingBrowserError,
  playwrightInstallCommand,
  type LoadedPlaywright,
} from "./playwright";
import {
  MissingSecretError,
  NO_SECRETS,
  secretsProxy,
  type CheckSecrets,
} from "./secrets";
import { writeCheckRun } from "./store";

/**
 * Running a project's checks on a developer's machine, in their own
 * Playwright: what `val check`, the local Studio's Run now and the MCP tool
 * `run_checks` all call.
 *
 * The rules are the plan's (`docs/plans/checks.md` in valbuild/home), and the
 * platform's runner keeps the same ones, so a check behaves the same on a
 * laptop and in Val's browsers:
 *
 * - A check fails on its own assertions, and on a page that answers non-2xx.
 * - `failOnConsole` adds the console (uncaught and hydration errors included).
 * - A check that has not declared `writes: true` fails on a request to the
 *   site that is not GET, HEAD or OPTIONS (the Studio's `/api/val` aside), and
 *   that request is not sent.
 * - Every request carries `Val-Check: <run id>`, and `Val-Check-Writes: 1`
 *   from a check that writes.
 * - A failed check is tried once more; passing then makes it flaky.
 * - A sign-in runs once per run, and the checks that name it start from the
 *   browser storage it left.
 */

export type ChecksPagesInput = {
  /** `checks.pages` from `val.config.ts`. */
  patterns: readonly string[];
  /** The project's page routers, to resolve `/blog/*` against. */
  routers: readonly PageRouterKeys[];
  /** `checks.failOnConsole` from `val.config.ts`. */
  failOnConsole?: FailOnConsole;
};

export type RunChecksOptions = {
  /** The project's root: where check files are found, and results written. */
  root: string;
  /** The address of the running site, like `http://localhost:3000`. */
  url: string;
  /** Run only the checks with these names. All of them when empty. */
  names?: readonly string[];
  pages?: ChecksPagesInput | null;
  /**
   * The secrets a sign-in is handed. A function is called once, and only when
   * a check that runs needs a sign-in: so `val check` fetches the project's
   * from Val only when they are used, and each fetch it records is one that
   * was needed.
   */
  secrets?: CheckSecrets | (() => Promise<CheckSecrets>);
  headed?: boolean;
  /** Record a Playwright trace of every check. */
  trace?: boolean;
  /** Enter Val's draft mode first, when the app allows it. Default true. */
  draftMode?: boolean;
  /** Checks at once. Default 4 (1 when headed). */
  concurrency?: number;
  /** Where results go. Default `<root>/.val/checks`. */
  resultsDir?: string;
  /** Told as things happen, for a runner that prints as it goes. */
  onEvent?: (event: CheckRunEvent) => void;
  /** The Playwright to use. Default: the project's own. */
  playwright?: LoadedPlaywright;
  /**
   * A Chromium to launch instead of the one Playwright installed for itself.
   * Default: `VAL_CHECK_CHROMIUM` from the environment, else Playwright's own.
   */
  chromiumPath?: string;
};

/**
 * `VAL_CHECK_CHROMIUM`: a Chromium installed some other way than
 * `playwright install` (a CI image's, a container's). Unset, Playwright
 * launches its own.
 */
function chromiumPathFromEnv(): string | undefined {
  const value = process.env.VAL_CHECK_CHROMIUM;
  return value && value.trim() !== "" ? value : undefined;
}

export type CheckRunEvent =
  | { type: "start"; runId: string; url: string; checks: number }
  | { type: "draft-mode"; state: DraftModeState; note: string | null }
  | { type: "sign-in"; name: string; ok: boolean; message: string | null }
  | { type: "result"; result: CheckResult };

export type RunChecksOutcome =
  | { status: "ran"; run: CheckRun }
  /** A check file has a problem; nothing ran. */
  | { status: "invalid"; problems: string[] }
  /** A name asked for is not a check. */
  | { status: "unknown-names"; message: string; available: string[] }
  | { status: "no-checks"; message: string }
  | { status: "no-playwright"; message: string; installCommand: string }
  | { status: "unreachable"; message: string };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Redirects that send the same method and body on; the others turn a POST into a GET. */
const SAME_REQUEST = new Set([307, 308]);
/** As many as a browser follows. */
const MAX_REDIRECTS = 20;

/** A check as the runner holds it: from a file, or from `checks.pages`. */
type Runnable = {
  name: string;
  kind: "check" | "page";
  file: string | null;
  options: ResolvedCheckOptions;
  run: (page: CheckPage) => Promise<void>;
  /** A page pattern that matched nothing: failed without running. */
  problem: string | null;
};

export const DEFAULT_RESULTS_DIR = path.join(".val", "checks");

export function resultsDirOf(root: string): string {
  return path.join(root, DEFAULT_RESULTS_DIR);
}

/** The checks a run would run, without running them: for listing. */
export function collectRunnables(
  root: string,
  pages: ChecksPagesInput | null | undefined,
):
  | {
      status: "ok";
      runnables: Runnable[];
      signIns: SignInDefinition[];
    }
  | { status: "invalid"; problems: string[] } {
  const loaded = loadChecks(root, findCheckFiles(root));
  const problems = [...loaded.problems];
  const runnables: Runnable[] = loaded.checks.map(fromDefinition);
  if (pages && pages.patterns.length > 0) {
    const names = new Set(runnables.map((r) => r.name));
    for (const page of resolveCheckPages(pages.patterns, pages.routers)) {
      if (names.has(page.pattern)) {
        problems.push(
          `checks.pages lists "${page.pattern}", and a check has the same name. Rename the check.`,
        );
        continue;
      }
      const target = page.path;
      runnables.push({
        name: page.pattern,
        kind: "page",
        file: null,
        options: resolveCheckOptions(page.pattern, {
          failOnConsole: pages.failOnConsole ?? false,
        }),
        problem: page.problem,
        run: async (checkPage) => {
          if (target !== null) {
            await checkPage.goto(target);
          }
        },
      });
    }
  }
  if (problems.length > 0) {
    return { status: "invalid", problems };
  }
  return { status: "ok", runnables, signIns: loaded.signIns };
}

function fromDefinition(definition: CheckDefinition): Runnable {
  return {
    name: definition.name,
    kind: "check",
    file: definition.file,
    options: definition.options,
    problem: null,
    run: (page) => definition.fn({ page }),
  };
}

export async function runChecks(
  options: RunChecksOptions,
): Promise<RunChecksOutcome> {
  const root = path.resolve(options.root);
  const collected = collectRunnables(root, options.pages);
  if (collected.status === "invalid") return collected;

  let selected = collected.runnables;
  const names = options.names ?? [];
  if (names.length > 0) {
    const available = selected.map((r) => r.name);
    const unknown = names.filter((name) => !available.includes(name));
    if (unknown.length > 0) {
      return {
        status: "unknown-names",
        available,
        message: `No check is called ${unknown
          .map((n) => `"${n}"`)
          .join(", ")}. ${
          available.length > 0
            ? `The checks are: ${available.map((n) => `"${n}"`).join(", ")}.`
            : "This project has no checks yet."
        }`,
      };
    }
    selected = selected.filter((r) => names.includes(r.name));
  }
  if (selected.length === 0) {
    return {
      status: "no-checks",
      message:
        'This project has no checks yet. Write one in a file whose name ends in .check.ts:\n\n  import { check, expect } from "@valbuild/checks";\n\n  check("front page", async ({ page }) => {\n    await page.goto("/");\n    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();\n  });\n\nor list pages that should answer 2xx in val.config.ts: checks: { pages: ["/"] }',
    };
  }

  let playwright = options.playwright;
  if (!playwright) {
    const found = findPlaywright(root);
    if (found.status === "missing") {
      return {
        status: "no-playwright",
        message: found.message,
        installCommand: found.installCommand,
      };
    }
    playwright = found.playwright;
  }

  let browser: Browser;
  try {
    browser = await playwright.chromium.launch({
      headless: !options.headed,
      executablePath: options.chromiumPath ?? chromiumPathFromEnv(),
    });
  } catch (error) {
    if (isMissingBrowserError(error)) {
      const installCommand = playwrightInstallCommand(root);
      return {
        status: "no-playwright",
        installCommand,
        message: `Playwright is installed, and its Chromium is not. Install it with:\n\n  ${installCommand}`,
      };
    }
    throw error;
  }

  const runId = randomUUID();
  const startedAt = new Date();
  const resultsDir = options.resultsDir ?? resultsDirOf(root);
  const artifactsDir = path.join(resultsDir, runId);
  const env: RunEnv = {
    browser,
    url: options.url,
    origin: new URL(options.url).origin,
    runId,
    root,
    artifactsDir,
    trace: options.trace ?? false,
    slugs: new Set(),
  };
  options.onEvent?.({
    type: "start",
    runId,
    url: options.url,
    checks: selected.length,
  });

  try {
    let draft: DraftModeResult;
    if (options.draftMode === false) {
      draft = { state: "off", note: null, storageState: undefined };
    } else {
      const entered = await enterDraftMode(env);
      if (entered.status === "unreachable") {
        return { status: "unreachable", message: entered.message };
      }
      draft = entered.draft;
    }
    options.onEvent?.({
      type: "draft-mode",
      state: draft.state,
      note: draft.note,
    });

    installChecksRuntime({ expect: playwright.expect });

    const signInStates = new Map<string, SignInState>();
    const wanted = new Set(
      selected.flatMap((r) => (r.options.signIn ? [r.options.signIn] : [])),
    );
    let secrets: CheckSecrets | null = null;
    for (const signInDefinition of collected.signIns) {
      if (!wanted.has(signInDefinition.name)) continue;
      secrets ??=
        typeof options.secrets === "function"
          ? await options.secrets()
          : (options.secrets ?? NO_SECRETS);
      const state = await runSignIn(
        env,
        signInDefinition,
        draft.storageState,
        secrets,
      );
      signInStates.set(signInDefinition.name, state);
      options.onEvent?.({
        type: "sign-in",
        name: signInDefinition.name,
        ok: state.ok,
        message: state.ok ? null : state.failure.message,
      });
    }

    const concurrency = options.headed ? 1 : (options.concurrency ?? 4);
    const results = await inPool(selected, concurrency, async (runnable) => {
      const result = await runOne(
        env,
        runnable,
        draft.storageState,
        signInStates,
      );
      options.onEvent?.({ type: "result", result });
      return result;
    });

    const run: CheckRun = {
      runId,
      url: options.url,
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      where: "local",
      draftMode: draft.state,
      draftModeNote: draft.note,
      results,
      summary: summarize(results),
    };
    writeCheckRun(resultsDir, run);
    return { status: "ran", run };
  } finally {
    installChecksRuntime(null);
    await browser.close().catch(() => undefined);
  }
}

type StorageState = Exclude<BrowserContextOptions["storageState"], undefined>;

type RunEnv = {
  browser: Browser;
  url: string;
  origin: string;
  runId: string;
  root: string;
  artifactsDir: string;
  trace: boolean;
  /** The artifact names taken in this run: see `slugFor`. */
  slugs: Set<string>;
};

type DraftModeResult = {
  state: DraftModeState;
  note: string | null;
  storageState: StorageState | undefined;
};

/**
 * Turn on Val's draft mode, as the e2e suite and an editor's browser do: a
 * GET of `/api/val/enable`. A local (fs mode) app answers with the cookie and
 * a redirect back; an app that wants a Val sign-in for it redirects to that
 * instead, and then the checks see what a visitor does.
 */
async function enterDraftMode(
  env: RunEnv,
): Promise<
  | { status: "ok"; draft: DraftModeResult }
  | { status: "unreachable"; message: string }
> {
  const context = await env.browser.newContext({
    baseURL: env.url,
    extraHTTPHeaders: { "Val-Check": env.runId },
  });
  try {
    const target = new URL("/", env.url).toString();
    let response;
    try {
      response = await context.request.get(
        `/api/val/enable?redirect_to=${encodeURIComponent(target)}`,
        { maxRedirects: 0, failOnStatusCode: false, timeout: 30_000 },
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message.split("\n")[0] : "";
      return {
        status: "unreachable",
        message: `Nothing answered at ${env.url}${reason ? ` (${reason})` : ""}. Start the app, or pass the address it runs at with --url.`,
      };
    }
    const status = response.status();
    const location = response.headers()["location"];
    if (
      status >= 300 &&
      status < 400 &&
      location !== undefined &&
      new URL(location, env.url).toString() === target
    ) {
      return {
        status: "ok",
        draft: {
          state: "on",
          note: null,
          storageState: await context.storageState(),
        },
      };
    }
    if (status === 404) {
      return {
        status: "ok",
        draft: {
          state: "not-val",
          note: "There is no Val API at /api/val here, so the checks see the site as a visitor does.",
          storageState: undefined,
        },
      };
    }
    return {
      status: "ok",
      draft: {
        state: "off",
        note: "This app asks for a Val sign-in before draft mode (it is not running in local mode), so the checks see the published content.",
        storageState: undefined,
      },
    };
  } finally {
    await context.close().catch(() => undefined);
  }
}

type SignInState =
  | { ok: true; storageState: StorageState }
  | { ok: false; failure: CheckFailure };

async function runSignIn(
  env: RunEnv,
  definition: SignInDefinition,
  base: StorageState | undefined,
  secrets: CheckSecrets,
): Promise<SignInState> {
  const secretValues = secretsProxy(secrets);
  const slug = slugFor(env, `sign-in-${slugify(definition.name)}`);
  let last: AttemptOutcome | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    last = await runAttempt(env, {
      slug,
      attempt,
      storageState: base,
      timeout: definition.timeout,
      writes: "sign-in",
      failOnConsole: false,
      keepStorageState: true,
      run: (page) => definition.fn({ page, secrets: secretValues }),
    });
    if (last.ok) {
      return { ok: true, storageState: last.storageState };
    }
    // A missing secret will be missing the second time too.
    if (last.failure.details === MISSING_SECRET) break;
  }
  const failure = last && !last.ok ? last.failure : null;
  return {
    ok: false,
    failure: {
      kind: "sign-in",
      message:
        `The sign-in "${definition.name}" failed, so the checks that need it did not run. ${failure?.message ?? ""}`.trim(),
      details:
        failure?.details === MISSING_SECRET ? null : (failure?.details ?? null),
    },
  };
}

const MISSING_SECRET = "missing-secret";

async function runOne(
  env: RunEnv,
  runnable: Runnable,
  draftState: StorageState | undefined,
  signIns: Map<string, SignInState>,
): Promise<CheckResult> {
  const started = Date.now();
  const base: Omit<
    CheckResult,
    "status" | "durationMs" | "attempts" | "failure"
  > = {
    name: runnable.name,
    kind: runnable.kind,
    file: runnable.file,
    console: [],
    failedRequests: [],
    screenshot: null,
    trace: null,
    signIn: runnable.options.signIn,
    writes: runnable.options.writes,
    schedule: runnable.options.schedule,
  };
  if (runnable.problem !== null) {
    return {
      ...base,
      status: "failed",
      durationMs: 0,
      attempts: 0,
      failure: { kind: "no-page", message: runnable.problem, details: null },
    };
  }
  let storageState = draftState;
  if (runnable.options.signIn !== null) {
    const signIn = signIns.get(runnable.options.signIn);
    if (!signIn || !signIn.ok) {
      return {
        ...base,
        status: "not-run",
        durationMs: 0,
        attempts: 0,
        failure:
          signIn && !signIn.ok
            ? signIn.failure
            : {
                kind: "sign-in",
                message: `The sign-in "${runnable.options.signIn}" did not run.`,
                details: null,
              },
      };
    }
    storageState = signIn.storageState;
  }

  const slug = slugFor(env, slugify(runnable.name));
  const first = await runAttempt(env, {
    slug,
    attempt: 1,
    storageState,
    timeout: runnable.options.timeout,
    writes: runnable.options.writes,
    failOnConsole: runnable.options.failOnConsole,
    keepStorageState: false,
    run: runnable.run,
  });
  if (first.ok) {
    return {
      ...base,
      ...artifactsOf(env, first),
      status: "passed",
      durationMs: Date.now() - started,
      attempts: 1,
      failure: null,
    };
  }
  const second = await runAttempt(env, {
    slug,
    attempt: 2,
    storageState,
    timeout: runnable.options.timeout,
    writes: runnable.options.writes,
    failOnConsole: runnable.options.failOnConsole,
    keepStorageState: false,
    run: runnable.run,
  });
  return {
    ...base,
    // A flaky check shows what made it fail; a failed one, its last attempt.
    ...artifactsOf(env, second.ok ? first : second),
    status: second.ok ? "flaky" : "failed",
    durationMs: Date.now() - started,
    attempts: 2,
    failure: second.ok ? first.failure : second.failure,
  };
}

function artifactsOf(
  env: RunEnv,
  outcome: AttemptOutcome,
): Pick<CheckResult, "console" | "failedRequests" | "screenshot" | "trace"> {
  const relative = (file: string | null) =>
    file === null ? null : path.relative(env.root, file);
  return {
    console: outcome.console,
    failedRequests: outcome.failedRequests,
    screenshot: outcome.ok ? null : relative(outcome.screenshot),
    trace: relative(outcome.trace),
  };
}

type AttemptInput = {
  slug: string;
  attempt: number;
  storageState: StorageState | undefined;
  timeout: number;
  /** `"sign-in"`: a sign-in posts a form, and is not a check's write. */
  writes: boolean | "sign-in";
  failOnConsole: FailOnConsole;
  keepStorageState: boolean;
  run: (page: CheckPage) => Promise<void>;
};

type AttemptCommon = {
  console: string[];
  failedRequests: string[];
  trace: string | null;
};

type AttemptOutcome =
  | (AttemptCommon & { ok: true; storageState: StorageState })
  | (AttemptCommon & {
      ok: false;
      failure: CheckFailure;
      screenshot: string | null;
    });

function pathOf(url: string, origin: string): string {
  try {
    const parsed = new URL(url);
    return parsed.origin === origin
      ? parsed.pathname + parsed.search
      : parsed.toString();
  } catch {
    return url;
  }
}

function isValApi(url: URL): boolean {
  return url.pathname === "/api/val" || url.pathname.startsWith("/api/val/");
}

function firstLine(text: string): string {
  return text.split("\n")[0];
}

/** Playwright's message after its headline: the locator, the call log. */
function restAfterFirstLine(text: string): string | null {
  const rest = text.split("\n").slice(1).join("\n").trim();
  return rest === "" ? null : rest;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Playwright's messages carry ANSI colours when it thinks a terminal reads them.
function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

async function runAttempt(
  env: RunEnv,
  input: AttemptInput,
): Promise<AttemptOutcome> {
  const headers: Record<string, string> = { "Val-Check": env.runId };
  if (input.writes === true) headers["Val-Check-Writes"] = "1";
  const context: BrowserContext = await env.browser.newContext({
    baseURL: env.url,
    storageState: input.storageState,
    extraHTTPHeaders: headers,
    // What a service worker sends does not pass `context.route`, so a check
    // that may not write runs without the site's.
    serviceWorkers: input.writes === false ? "block" : "allow",
  });
  context.setDefaultTimeout(input.timeout);
  context.setDefaultNavigationTimeout(input.timeout);

  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];
  const writes: string[] = [];
  const badDocuments: { status: number; statusText: string; path: string }[] =
    [];

  if (input.writes === false) {
    await context.route(
      (url) => url.origin === env.origin && !isValApi(url),
      async (route) => {
        const request = route.request();
        const method = request.method().toUpperCase();
        if (SAFE_METHODS.has(method)) {
          await route.fallback();
          return;
        }
        writes.push(`${method} ${pathOf(request.url(), env.origin)}`);
        await route.abort("blockedbyclient");
      },
    );
    // Playwright routes the first address of a request only, and a 307 or 308
    // sends the same request on. So what goes elsewhere is followed here, and
    // stopped where it comes back to the site.
    await context.route(
      (url) => url.origin !== env.origin && /^https?:$/.test(url.protocol),
      async (route) => {
        const request = route.request();
        const method = request.method().toUpperCase();
        if (SAFE_METHODS.has(method)) {
          await route.fallback();
          return;
        }
        try {
          let response = await route.fetch({
            maxRedirects: 0,
            timeout: input.timeout,
          });
          let at = request.url();
          for (let hops = 0; hops < MAX_REDIRECTS; hops++) {
            const location = response.headers()["location"];
            if (!SAME_REQUEST.has(response.status()) || !location) break;
            const to = new URL(location, at);
            if (to.origin === env.origin && !isValApi(to)) {
              writes.push(`${method} ${pathOf(to.toString(), env.origin)}`);
              await route.abort("blockedbyclient");
              return;
            }
            at = to.toString();
            response = await route.fetch({
              url: at,
              maxRedirects: 0,
              timeout: input.timeout,
            });
          }
          if (SAME_REQUEST.has(response.status())) {
            await route.abort("failed");
            return;
          }
          await route.fulfill({ response });
        } catch {
          // Nobody answered, or the check ended meanwhile.
          await route.abort("failed").catch(() => {});
        }
      },
    );
  }
  context.on("requestfailed", (request) => {
    const errorText = request.failure()?.errorText ?? "failed";
    if (errorText.includes("ERR_BLOCKED_BY_CLIENT")) return;
    failedRequests.push(
      `${request.method()} ${pathOf(request.url(), env.origin)}: ${errorText}`,
    );
  });

  let trace: string | null = null;
  if (env.trace) {
    await context.tracing.start({ screenshots: true, snapshots: true });
  }

  const page: Page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(`Uncaught ${firstLine(error.message)}`);
  });
  context.on("response", (response) => {
    const status = response.status();
    const request = response.request();
    if (status >= 300 && status < 400) return;
    if (
      request.isNavigationRequest() &&
      response.frame() === page.mainFrame()
    ) {
      if (status < 200 || status >= 300) {
        badDocuments.push({
          status,
          statusText: response.statusText(),
          path: pathOf(response.url(), env.origin),
        });
      }
    } else if (status >= 400) {
      failedRequests.push(
        `${request.method()} ${pathOf(response.url(), env.origin)} answered ${status}`,
      );
    }
  });

  // The compiler's half of "the page is a subset of Playwright's": if
  // `CheckPage` names something Playwright's `Page` does not have, or has
  // differently, this assignment stops compiling.
  const checkPage: CheckPage = page;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<Finished>((resolve) => {
    timer = setTimeout(() => resolve({ type: "timeout" }), input.timeout);
  });
  const ran = input.run(checkPage).then(
    (): Finished => ({ type: "done" }),
    (error: unknown): Finished => ({ type: "threw", error }),
  );
  const finished: Finished = await Promise.race([ran, timedOut]);
  clearTimeout(timer);

  let failure: CheckFailure | null = null;
  if (writes.length > 0) {
    failure = {
      kind: "writes",
      message: `This check sent ${writes[0]}${
        writes.length > 1 ? ` (and ${writes.length - 1} more)` : ""
      }, and it was not sent on. If it should, add \`writes: true\` to the check's options.`,
      details: writes.length > 1 ? writes.join("\n") : null,
    };
  } else if (badDocuments.length > 0) {
    const bad = badDocuments[0];
    failure = {
      kind: "status",
      message: `The page answered ${bad.status}${bad.statusText ? ` ${bad.statusText}` : ""} at ${bad.path}.`,
      details:
        finished.type === "threw"
          ? stripAnsi(errorMessage(finished.error))
          : null,
    };
  } else if (finished.type === "timeout") {
    failure = {
      kind: "timeout",
      message: `The check did not finish in ${formatSeconds(input.timeout)}. Something it waited for never happened, or it does too much for one check (the most is 60 s, with \`timeout\`).`,
      details: null,
    };
  } else if (finished.type === "threw") {
    const message = stripAnsi(errorMessage(finished.error));
    failure =
      finished.error instanceof MissingSecretError
        ? { kind: "assertion", message, details: MISSING_SECRET }
        : {
            kind: "assertion",
            message: firstLine(message),
            details: restAfterFirstLine(message),
          };
  } else if (input.failOnConsole !== false) {
    const allow =
      typeof input.failOnConsole === "object" ? input.failOnConsole.allow : [];
    const unexplained = consoleErrors.filter(
      (text) =>
        !allow.some((pattern) => {
          // A `g` or `y` expression goes on from where it matched last.
          pattern.lastIndex = 0;
          return pattern.test(text);
        }),
    );
    if (unexplained.length > 0) {
      failure = {
        kind: "console",
        message: `The console showed ${unexplained.length === 1 ? "an error" : `${unexplained.length} errors`}: ${firstLine(unexplained[0])}. This check fails on console errors (failOnConsole); allow an expected one with failOnConsole: { allow: [/pattern/] }.`,
        details: unexplained.length > 1 ? unexplained.join("\n") : null,
      };
    }
  }

  let screenshot: string | null = null;
  if (failure !== null) {
    const file = path.join(
      env.artifactsDir,
      `${input.slug}-${input.attempt}.png`,
    );
    try {
      fs.mkdirSync(env.artifactsDir, { recursive: true });
      await page.screenshot({ path: file, timeout: 5_000 });
      screenshot = file;
    } catch {
      // A page that is gone (closed, crashed) has nothing to show.
    }
  }
  let storageState: StorageState | null = null;
  if (failure === null && input.keepStorageState) {
    storageState = await context.storageState();
  }
  if (env.trace) {
    const file = path.join(
      env.artifactsDir,
      `${input.slug}-${input.attempt}.trace.zip`,
    );
    try {
      fs.mkdirSync(env.artifactsDir, { recursive: true });
      await context.tracing.stop({ path: file });
      trace = file;
    } catch {
      // as above
    }
  }
  await context.close().catch(() => undefined);

  const common: AttemptCommon = {
    console: consoleErrors,
    failedRequests,
    trace,
  };
  if (failure !== null) {
    return { ...common, ok: false, failure, screenshot };
  }
  return {
    ...common,
    ok: true,
    storageState: storageState ?? { cookies: [], origins: [] },
  };
}

type Finished =
  | { type: "done" }
  | { type: "threw"; error: unknown }
  | { type: "timeout" };

function formatSeconds(ms: number): string {
  const seconds = ms / 1000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
}

/** `slug`, or with a number where another of this run has it: "Front page" and "front-page" are two checks. */
function slugFor(env: RunEnv, slug: string): string {
  let free = slug;
  for (let n = 2; env.slugs.has(free); n++) free = `${slug}-check-${n}`;
  env.slugs.add(free);
  return free;
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug === "" ? "check" : slug;
}

async function inPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await fn(items[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}
