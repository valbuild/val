/**
 * What a run of checks answers, in a shape every runner and every reader
 * shares: `val check` prints it, writes it to `.val/checks/latest.json`, the
 * local Studio and `get_check_results` read it back.
 */

export type CheckStatus =
  /** Passed the first time. */
  | "passed"
  /** Failed, and failed again when it was tried once more. */
  | "failed"
  /** Failed, then passed when it was tried once more. Fix it anyway. */
  | "flaky"
  /** Not run: what it needed (a sign-in, a page) was not there. */
  | "not-run";

export type CheckFailureKind =
  /** An `expect(...)` failed, or the check threw. */
  | "assertion"
  /** The page answered something other than 2xx. */
  | "status"
  /** `failOnConsole` is on and the console showed an error. */
  | "console"
  /** The check sent a request that changes data, without `writes: true`. */
  | "writes"
  /** The check did not finish within its timeout. */
  | "timeout"
  /** The sign-in it needs failed. */
  | "sign-in"
  /** A `checks.pages` pattern that matches no page. */
  | "no-page"
  /** On Val's platform: the check used what the platform does not offer, or left the site. */
  | "invalid"
  /** On Val's platform: the suite stopped at its deadline before this check ran. */
  | "suite-timeout";

export type CheckFailure = {
  kind: CheckFailureKind;
  /** What happened, in a sentence that says what to do about it. */
  message: string;
  /** The underlying error (Playwright's message), for the curious. */
  details: string | null;
};

export type CheckResult = {
  name: string;
  /** `"check"` for a `*.check.ts` check, `"page"` for one of `checks.pages`. */
  kind: "check" | "page";
  /** The file that declares it, relative to the project root. */
  file: string | null;
  status: CheckStatus;
  durationMs: number;
  /** 1, or 2 when it was tried again. */
  attempts: number;
  /** Why it failed (for a flaky check: why the first attempt failed). */
  failure: CheckFailure | null;
  /** Errors the console showed, whether or not they failed the check. */
  console: string[];
  /** Requests that failed or answered 4xx/5xx. */
  failedRequests: string[];
  /** A screenshot at the failure, relative to the project root. */
  screenshot: string | null;
  /** A Playwright trace (`--trace`), relative to the project root. */
  trace: string | null;
  signIn: string | null;
  writes: boolean;
  schedule: string | null;
};

export type DraftModeState =
  /** In draft mode: checks see unpublished changes, as the Studio does. */
  | "on"
  /** Not in draft mode: the app wants a Val sign-in for it, or said no. */
  | "off"
  /** The app has no Val API at `/api/val`. */
  | "not-val";

export type CheckRun = {
  runId: string;
  url: string;
  /** ISO time. */
  startedAt: string;
  durationMs: number;
  /** Where it ran. Only `"local"` exists today. */
  where: "local";
  draftMode: DraftModeState;
  /** Why draft mode is what it is, when that is worth saying. */
  draftModeNote: string | null;
  results: CheckResult[];
  summary: {
    passed: number;
    failed: number;
    flaky: number;
    notRun: number;
  };
};

export function summarize(results: CheckResult[]): CheckRun["summary"] {
  const summary = { passed: 0, failed: 0, flaky: 0, notRun: 0 };
  for (const result of results) {
    if (result.status === "passed") summary.passed++;
    else if (result.status === "failed") summary.failed++;
    else if (result.status === "flaky") summary.flaky++;
    else summary.notRun++;
  }
  return summary;
}

/** Whether a run should fail a CI job: a failed check, or one not run. */
export function runFailed(run: CheckRun): boolean {
  return run.summary.failed > 0 || run.summary.notRun > 0;
}
