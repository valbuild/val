import {
  MAX_REPORTED_ERRORS,
  errorsByFile,
  runProposalTypecheck,
  type ProposalTypeError,
  type ProposalTypecheckDeps,
} from "./proposalTypecheck";
import type { TypeErrorEntry, TypecheckResult } from "./typecheckProject";

/** What content answers a report with, as the Studio reads it. */
type Reported = {
  inputs: string;
  newErrors: number;
  errors: ProposalTypeError[];
  checkedAt: string;
};

/*
 * valbuild/home `docs/technical/builds.md`, "Typechecks": an upgrade is judged
 * by the type errors it ADDS. The proposal's code with its own lockfile is the
 * upgrade, the site's code with its lockfile the base, and only what the base
 * does not have is reported. The base is checked only when the upgrade has
 * errors: without any, it adds none.
 */

const error = (file: string, message: string, line = 1): TypeErrorEntry => ({
  file,
  line,
  column: 1,
  code: 2322,
  message,
  tsconfig: "tsconfig.json",
});

const result = (errors: TypeErrorEntry[]): TypecheckResult => ({
  errors,
  programs: [],
  typescript: { version: "5.9.3", wanted: "5.9.3", reason: "project" },
  bundles: {
    scanned: 0,
    resolved: 0,
    files: 0,
    stubs: 0,
    bytes: 0,
    count: 0,
    rounds: 0,
  },
  missing: [],
  timings: {
    layoutMs: 0,
    compilerMs: 0,
    typesMs: 0,
    checkMs: 0,
    totalMs: 0,
  },
});

const staged = (inputs: string | null) => ({
  files: inputs === null ? [] : ["pnpm-lock.yaml", "package.json"],
  inputs,
  buildRequired: false,
});

function deps(over: Partial<ProposalTypecheckDeps<Reported>> = {}) {
  const checked: { lockfile: string; files: string[] }[] = [];
  const reported: unknown[] = [];
  const base: ProposalTypecheckDeps<Reported> = {
    name: "p1",
    client: {
      files: async () => ({
        files: {
          "package.json": '{"dependencies":{"zod":"4"}}',
          "pnpm-lock.yaml": "proposal lock",
        },
        staged: staged("inputs-1"),
      }),
      reportTypecheck: async (_name, report) => {
        reported.push(report);
        return {
          inputs: report.inputs,
          newErrors: report.count ?? report.newErrors.length,
          errors: report.newErrors,
          checkedAt: "now",
        };
      },
    },
    siteSource: async () => ({
      "package.json": '{"dependencies":{"zod":"3"}}',
      "src/a.ts": "export const a = 1;",
    }),
    siteDependencyFiles: async () => ({ "pnpm-lock.yaml": "site lock" }),
    computeLockfile: async () => {
      throw new Error("not asked for here");
    },
    check: async (input) => {
      checked.push({
        lockfile: input.lockfile,
        files: Object.keys(input.files).sort(),
      });
      return input.lockfile === "site lock" || input.lockfile === "computed"
        ? result([error("src/a.ts", "old")])
        : result([error("src/a.ts", "old"), error("src/b.ts", "new")]);
    },
    signal: new AbortController().signal,
    ...over,
  };
  return { deps: base, checked, reported };
}

describe("a proposal's typecheck", () => {
  test("the proposal with its lockfile, then the site with its own: only the new errors are reported", async () => {
    const { deps: d, checked, reported } = deps();
    const outcome = await runProposalTypecheck(d);
    expect(checked).toEqual([
      // The lockfile is the check's, not one of the project's files.
      { lockfile: "proposal lock", files: ["package.json", "src/a.ts"] },
      { lockfile: "site lock", files: ["package.json", "src/a.ts"] },
    ]);
    expect(reported).toEqual([
      {
        inputs: "inputs-1",
        newErrors: [
          { file: "src/b.ts", line: 1, column: 1, code: 2322, message: "new" },
        ],
      },
    ]);
    expect(outcome).toMatchObject({ status: "checked", inputs: "inputs-1" });
  });

  test("a proposal without errors adds none: the site is not checked", async () => {
    const {
      deps: d,
      checked,
      reported,
    } = deps({
      check: async (input) => {
        checked.push({
          lockfile: input.lockfile,
          files: Object.keys(input.files).sort(),
        });
        return result([]);
      },
    });
    const outcome = await runProposalTypecheck(d);
    expect(checked.map((c) => c.lockfile)).toEqual(["proposal lock"]);
    expect(reported).toEqual([{ inputs: "inputs-1", newErrors: [] }]);
    expect(outcome).toMatchObject({ status: "checked", errors: [] });
  });

  test("a site with no lockfile on record is checked against one computed from its package.json", async () => {
    const asked: string[] = [];
    const { deps: d, checked } = deps({
      siteDependencyFiles: async () => ({}),
      computeLockfile: async (packageJson) => {
        asked.push(packageJson);
        return "computed";
      },
    });
    await runProposalTypecheck(d);
    expect(asked).toEqual(['{"dependencies":{"zod":"3"}}']);
    expect(checked.map((c) => c.lockfile)).toEqual([
      "proposal lock",
      "computed",
    ]);
  });

  /** adept's answer when a frozen install refuses the lockfile it was sent. */
  const refused = () =>
    new Error(
      "pnpm-lock.yaml is not up to date with the package.json files, and a frozen install refuses it: compute it again with POST /v1/lockfile and send that one.\n\nERR_PNPM_OUTDATED_LOCKFILE",
    );

  test("a site whose lockfile on record was not made from its package.json is checked again against one computed from it", async () => {
    // A recorded lockfile from a merged update, beside a package.json that
    // was written since without one: a frozen install refuses the pair.
    const recordedLockfile = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    dependencies:",
      "      zod:",
      "        specifier: '4'",
      "        version: 4.1.0",
      "packages: {}",
      "snapshots: {}",
      "",
    ].join("\n");
    const asked: string[] = [];
    const steps: unknown[] = [];
    const tried: string[] = [];
    const { deps: d, reported } = deps({
      siteDependencyFiles: async () => ({ "pnpm-lock.yaml": recordedLockfile }),
      computeLockfile: async (packageJson) => {
        asked.push(packageJson);
        return "computed";
      },
      check: async (input) => {
        tried.push(input.lockfile);
        if (input.lockfile === recordedLockfile) throw refused();
        return input.lockfile === "computed"
          ? result([error("src/a.ts", "old")])
          : result([error("src/a.ts", "old"), error("src/b.ts", "new")]);
      },
      onStep: (step) => steps.push(step),
    });
    await runProposalTypecheck(d);
    expect(asked).toEqual(['{"dependencies":{"zod":"3"}}']);
    expect(tried).toEqual(["proposal lock", recordedLockfile, "computed"]);
    expect(steps).toContainEqual({
      step: "lockfile",
      reason: "does-not-match",
    });
    expect(reported).toEqual([
      {
        inputs: "inputs-1",
        newErrors: [
          { file: "src/b.ts", line: 1, column: 1, code: 2322, message: "new" },
        ],
      },
    ]);
  });

  test("a refused install of a lockfile that does match the site's package.json is not hidden", async () => {
    const recordedLockfile = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    dependencies:",
      "      zod:",
      "        specifier: '3'",
      "        version: 3.25.0",
      "packages: {}",
      "snapshots: {}",
      "",
    ].join("\n");
    const { deps: d } = deps({
      siteDependencyFiles: async () => ({ "pnpm-lock.yaml": recordedLockfile }),
      check: async (input) => {
        if (input.lockfile === recordedLockfile) throw refused();
        return result([error("src/b.ts", "new")]);
      },
    });
    await expect(runProposalTypecheck(d)).rejects.toThrow(
      "ERR_PNPM_OUTDATED_LOCKFILE",
    );
  });

  test("a refused install of a lockfile that cannot be read is not hidden", async () => {
    let computed = 0;
    const { deps: d } = deps({
      siteDependencyFiles: async () => ({ "pnpm-lock.yaml": "site lock" }),
      computeLockfile: async () => {
        computed++;
        return "computed";
      },
      check: async (input) => {
        if (input.lockfile === "site lock") throw refused();
        return result([error("src/b.ts", "new")]);
      },
    });
    await expect(runProposalTypecheck(d)).rejects.toThrow(
      "ERR_PNPM_OUTDATED_LOCKFILE",
    );
    expect(computed).toBe(0);
  });

  test("a site check that fails for another reason is not tried again", async () => {
    const recordedLockfile = [
      "lockfileVersion: '9.0'",
      "importers:",
      "  .:",
      "    dependencies:",
      "      zod:",
      "        specifier: '4'",
      "        version: 4.1.0",
      "packages: {}",
      "snapshots: {}",
      "",
    ].join("\n");
    let computed = 0;
    const { deps: d } = deps({
      siteDependencyFiles: async () => ({ "pnpm-lock.yaml": recordedLockfile }),
      computeLockfile: async () => {
        computed++;
        return "computed";
      },
      check: async (input) => {
        if (input.lockfile === recordedLockfile) {
          throw new Error("the registry failed");
        }
        return result([error("src/b.ts", "new")]);
      },
    });
    await expect(runProposalTypecheck(d)).rejects.toThrow(
      "the registry failed",
    );
    expect(computed).toBe(0);
  });

  test("no lockfile is computed for a site that is not checked", async () => {
    const { deps: d, checked } = deps({
      siteDependencyFiles: async () => ({}),
      computeLockfile: async () => {
        throw new Error("not asked for here");
      },
      check: async (input) => {
        checked.push({
          lockfile: input.lockfile,
          files: Object.keys(input.files).sort(),
        });
        return result([]);
      },
    });
    await expect(runProposalTypecheck(d)).resolves.toMatchObject({
      status: "checked",
      errors: [],
    });
    expect(checked.map((c) => c.lockfile)).toEqual(["proposal lock"]);
  });

  test("a proposal with no lockfile of its own is checked with the site's, computed once", async () => {
    let computed = 0;
    const { deps: d, checked } = deps({
      client: {
        files: async () => ({
          files: { "src/b.ts": "export const b: number = '';" },
          staged: staged("inputs-1"),
        }),
        reportTypecheck: async (_name, report) => ({
          inputs: report.inputs,
          newErrors: report.newErrors.length,
          errors: report.newErrors,
          checkedAt: "now",
        }),
      },
      siteDependencyFiles: async () => ({}),
      computeLockfile: async () => {
        computed++;
        return "computed";
      },
    });
    await runProposalTypecheck(d);
    expect(computed).toBe(1);
    expect(checked.map((c) => c.lockfile)).toEqual(["computed", "computed"]);
  });

  test("nothing staged is nothing to check, and nothing is reported", async () => {
    const {
      deps: d,
      checked,
      reported,
    } = deps({
      client: {
        files: async () => ({ files: {}, staged: staged(null) }),
        reportTypecheck: async () => {
          throw new Error("nothing to report");
        },
      },
    });
    expect(await runProposalTypecheck(d)).toEqual({
      status: "nothing-staged",
    });
    expect(checked).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("at most a few hundred errors are sent, with how many there were", async () => {
    const many = Array.from({ length: MAX_REPORTED_ERRORS + 5 }, (_, at) =>
      error(`src/f${at}.ts`, "new"),
    );
    const { deps: d, reported } = deps({
      check: async (input) =>
        result(input.lockfile === "site lock" ? [] : many),
    });
    const outcome = await runProposalTypecheck(d);
    expect(reported).toEqual([
      expect.objectContaining({ count: MAX_REPORTED_ERRORS + 5 }),
    ]);
    const sent = reported[0];
    if (typeof sent !== "object" || sent === null || !("newErrors" in sent))
      throw new Error("no report");
    expect(Array.isArray(sent.newErrors) && sent.newErrors.length).toBe(
      MAX_REPORTED_ERRORS,
    );
    // The page keeps them all.
    expect(outcome.status === "checked" && outcome.errors.length).toBe(
      MAX_REPORTED_ERRORS + 5,
    );
  });

  test("errors are listed by file, each file's in the order found", () => {
    expect(
      errorsByFile([
        { file: "b.ts", line: 2, column: 1, code: 1, message: "x" },
        { file: "a.ts", line: 9, column: 1, code: 1, message: "y" },
        { file: "b.ts", line: 1, column: 1, code: 1, message: "z" },
      ]).map(([file, errors]) => [file, errors.map((e) => e.message)]),
    ).toEqual([
      ["a.ts", ["y"]],
      ["b.ts", ["x", "z"]],
    ]);
  });
});
