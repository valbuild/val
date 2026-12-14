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
