import type {
  PlatformCheckResultJson,
  PlatformChecksJson,
  PlatformSuiteJson,
} from "@valbuild/shared/internal";

/** Results and runs on Val's platform, for the stories and tests of `PlatformChecksSurface`. */

const SUITE_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

export function platformResult(
  over: Partial<PlatformCheckResultJson> & { name: string },
): PlatformCheckResultJson {
  return {
    id: `run-${over.name}`,
    suite: SUITE_ID,
    at: "2026-12-17T10:00:03.000Z",
    kind: "check",
    file: "src/routes/index.check.ts",
    status: "passed",
    durationMs: 420,
    attempts: 1,
    failure: null,
    console: [],
    failedRequests: [],
    screenshot: null,
    screenshotGone: false,
    signIn: null,
    writes: false,
    schedule: null,
    ...over,
  };
}

const failing = platformResult({
  name: "front page",
  status: "failed",
  attempts: 2,
  failure: {
    kind: "assertion",
    message: 'The "Menu" button did not open the menu.',
    details:
      "expect(locator).toBeVisible() failed\nLocator: getByRole('link', { name: 'Blog' })",
  },
  console: ["TypeError: Cannot read properties of undefined (reading 'items')"],
  screenshot: "checks/screenshots/run-front page",
});

export const platformSuite: PlatformSuiteJson = {
  id: SUITE_ID,
  state: "done",
  reason: null,
  target: { kind: "proposal", name: "0123456789abcdef0123" },
  url: "https://0123456789abcdef0123--c4c4c4c.valstart.dev/",
  trigger: "run-now",
  mode: "free",
  names: null,
  requestedBy: "Ada",
  startedAt: "2026-12-17T10:00:00.000Z",
  finishedAt: "2026-12-17T10:00:03.000Z",
  durationMs: 3400,
  draftMode: "on",
  summary: { passed: 2, failed: 1, flaky: 0, notRun: 0 },
  results: [],
};

export const platformChecks: Extract<PlatformChecksJson, { hosted: true }> = {
  hosted: true,
  canRun: true,
  canManageSecrets: false,
  site: [
    platformResult({ name: "front page" }),
    platformResult({
      name: "dashboard",
      signIn: "member",
      file: "src/routes/_site.dashboard.check.ts",
    }),
    platformResult({ name: "/about", kind: "page", file: null }),
  ],
  proposal: {
    name: "0123456789abcdef0123",
    results: [
      failing,
      platformResult({
        name: "dashboard",
        signIn: "member",
        file: "src/routes/_site.dashboard.check.ts",
      }),
      platformResult({ name: "/about", kind: "page", file: null }),
    ],
  },
  failingProposals: [
    {
      name: "0123456789abcdef0123",
      failing: ["front page"],
      at: "2026-12-17T10:00:03.000Z",
    },
  ],
  suites: [platformSuite],
  usage: { runsThisWeek: 12, freeRunsPerWeek: 100 },
};
