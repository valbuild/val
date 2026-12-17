import { z } from "zod";

/**
 * A run of checks on the wire: what `/checks` and `/checks/run` answer, and
 * the Studio's Checks view reads. The same shape as `CheckRun` in
 * `@valbuild/checks`; the server assigns one to the other, so the two cannot
 * drift without the server failing to compile.
 */

export const CheckFailureJson = z.object({
  kind: z.enum([
    "assertion",
    "status",
    "console",
    "writes",
    "timeout",
    "sign-in",
    "no-page",
    "invalid",
    "suite-timeout",
  ]),
  message: z.string(),
  details: z.string().nullable(),
});

export const CheckResultJson = z.object({
  name: z.string(),
  kind: z.enum(["check", "page"]),
  file: z.string().nullable(),
  status: z.enum(["passed", "failed", "flaky", "not-run"]),
  durationMs: z.number(),
  attempts: z.number(),
  failure: CheckFailureJson.nullable(),
  console: z.array(z.string()),
  failedRequests: z.array(z.string()),
  screenshot: z.string().nullable(),
  trace: z.string().nullable(),
  signIn: z.string().nullable(),
  writes: z.boolean(),
  schedule: z.string().nullable(),
});
export type CheckResultJson = z.infer<typeof CheckResultJson>;

export const CheckRunJson = z.object({
  runId: z.string(),
  url: z.string(),
  startedAt: z.string(),
  durationMs: z.number(),
  where: z.literal("local"),
  draftMode: z.enum(["on", "off", "not-val"]),
  draftModeNote: z.string().nullable(),
  results: z.array(CheckResultJson),
  summary: z.object({
    passed: z.number(),
    failed: z.number(),
    flaky: z.number(),
    notRun: z.number(),
  }),
});
export type CheckRunJson = z.infer<typeof CheckRunJson>;

/** What the Checks view shows before it runs anything. */
export const LocalChecksStateJson = z.object({
  playwright: z.union([
    z.object({ status: z.literal("found"), version: z.string().nullable() }),
    z.object({
      status: z.literal("missing"),
      installCommand: z.string(),
      message: z.string(),
    }),
  ]),
  checks: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["check", "page"]),
      file: z.string().nullable(),
      signIn: z.string().nullable(),
      writes: z.boolean(),
      schedule: z.string().nullable(),
    }),
  ),
  problems: z.array(z.string()),
  latest: CheckRunJson.nullable(),
});
export type LocalChecksStateJson = z.infer<typeof LocalChecksStateJson>;

/**
 * Checks run on Val's platform (a hosted project's, phase 2 of the checks
 * plan in valbuild/home): one check's result there. `@valbuild/checks`'
 * `CheckResult`, with the screenshot a path under the project's checks API
 * while it is kept (`screenshotGone` once it is not), and the run's id.
 */
export const PlatformCheckResultJson = CheckResultJson.omit({
  trace: true,
}).extend({
  id: z.string(),
  suite: z.string(),
  at: z.string(),
  screenshotGone: z.boolean(),
});
export type PlatformCheckResultJson = z.infer<typeof PlatformCheckResultJson>;

const SummaryJson = z.object({
  passed: z.number(),
  failed: z.number(),
  flaky: z.number(),
  notRun: z.number(),
});

/** A run of the checks on Val's platform: every check a trigger chose. */
export const PlatformSuiteJson = z.object({
  id: z.string(),
  state: z.enum(["running", "done", "could-not-run"]),
  reason: z.string().nullable(),
  target: z.union([
    z.object({ kind: z.literal("site") }),
    z.object({ kind: z.literal("proposal"), name: z.string() }),
  ]),
  url: z.string().nullable(),
  trigger: z.enum(["run-now", "run-again", "cli", "mcp"]),
  mode: z.enum(["free", "paid"]),
  names: z.array(z.string()).nullable(),
  requestedBy: z.string().nullable(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  durationMs: z.number().nullable(),
  draftMode: z.enum(["on", "off", "not-val"]).nullable(),
  summary: SummaryJson,
  results: z.array(PlatformCheckResultJson),
});
export type PlatformSuiteJson = z.infer<typeof PlatformSuiteJson>;

/** What Val's platform says about a hosted project's checks. */
export const PlatformChecksJson = z.union([
  z.object({ hosted: z.literal(false) }),
  z.object({
    hosted: z.literal(true),
    canRun: z.boolean(),
    canManageSecrets: z.boolean(),
    site: z.array(PlatformCheckResultJson),
    proposal: z
      .object({ name: z.string(), results: z.array(PlatformCheckResultJson) })
      .nullable(),
    failingProposals: z.array(
      z.object({
        name: z.string(),
        failing: z.array(z.string()),
        at: z.string(),
      }),
    ),
    suites: z.array(PlatformSuiteJson),
    usage: z.object({ runsThisWeek: z.number(), freeRunsPerWeek: z.number() }),
  }),
]);
export type PlatformChecksJson = z.infer<typeof PlatformChecksJson>;
