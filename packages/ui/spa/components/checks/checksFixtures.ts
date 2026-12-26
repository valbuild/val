import type {
  CheckResultJson,
  CheckRunJson,
  LocalChecksStateJson,
} from "@valbuild/shared/internal";

/**
 * Sample checks for the Checks view's stories and tests: the TanStack
 * showcase's, as `npx val check` reports them.
 */

const result = (
  name: string,
  overrides: Partial<CheckResultJson> = {},
): CheckResultJson => ({
  name,
  kind: "check",
  file: "src/routes/index.check.ts",
  status: "passed",
  durationMs: 1400,
  attempts: 1,
  failure: null,
  console: [],
  failedRequests: [],
  screenshot: null,
  trace: null,
  signIn: null,
  writes: false,
  schedule: null,
  ...overrides,
});

export const sampleRun: CheckRunJson = {
  runId: "5dd928e1-964a-4258-9cbc-6cab3c3ec402",
  url: "http://localhost:3458",
  startedAt: "2026-12-14T10:14:00.000Z",
  durationMs: 3200,
  where: "local",
  draftMode: "on",
  draftModeNote: null,
  results: [
    result("front page", {
      status: "failed",
      durationMs: 6200,
      attempts: 2,
      failure: {
        kind: "assertion",
        message: "expect(locator).toBeVisible() failed",
        details:
          "Locator: getByRole('link', { name: 'Blog' })\nExpected: visible\nTimeout: 5000ms\nError: element(s) not found",
      },
      screenshot: ".val/checks/5dd928e1/front-page-2.png",
    }),
    result("dashboard greets the member", {
      file: "src/routes/dashboard.check.ts",
      signIn: "member",
      status: "flaky",
      attempts: 2,
      durationMs: 3100,
      failure: {
        kind: "status",
        message: "The page answered 500 Internal Server Error at /dashboard.",
        details: null,
      },
      failedRequests: ["GET /api/member answered 500"],
    }),
    result("/posts/*", { kind: "page", file: null, durationMs: 900 }),
  ],
  summary: { passed: 1, failed: 1, flaky: 1, notRun: 0 },
};

export const sampleState: LocalChecksStateJson = {
  playwright: { status: "found", version: "1.62.1" },
  checks: [
    {
      name: "front page",
      kind: "check",
      file: "src/routes/index.check.ts",
      signIn: null,
      writes: false,
      schedule: null,
    },
    {
      name: "dashboard greets the member",
      kind: "check",
      file: "src/routes/dashboard.check.ts",
      signIn: "member",
      writes: false,
      schedule: "15m",
    },
    {
      name: "/posts/*",
      kind: "page",
      file: null,
      signIn: null,
      writes: false,
      schedule: null,
    },
  ],
  problems: [],
  latest: sampleRun,
};
