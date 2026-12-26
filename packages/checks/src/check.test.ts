import path from "node:path";
import {
  CheckDefinitionError,
  collectChecks,
  check,
  parseSchedule,
  resolveCheckOptions,
} from "./check";
import { resolveCheckPages } from "./pages";
import { parseEnvFile } from "./node/secrets";
import { findCheckFiles, loadChecks } from "./node/loadChecks";

describe("check options", () => {
  test("defaults", () => {
    expect(resolveCheckOptions("x", {})).toEqual({
      schedule: null,
      scheduleMs: null,
      beforePublish: true,
      signIn: null,
      timeout: 15_000,
      failOnConsole: false,
      writes: false,
    });
  });

  test("a schedule is at least a minute", () => {
    expect(parseSchedule("1m")).toEqual({ ok: true, ms: 60_000 });
    expect(parseSchedule("2h")).toEqual({ ok: true, ms: 7_200_000 });
    expect(parseSchedule("0m").ok).toBe(false);
    expect(parseSchedule("30s").ok).toBe(false);
    expect(() => resolveCheckOptions("front page", { schedule: "0m" })).toThrow(
      /front page/,
    );
  });

  test("a timeout is at most 60 s", () => {
    expect(() => resolveCheckOptions("x", { timeout: 60_001 })).toThrow(
      CheckDefinitionError,
    );
    expect(resolveCheckOptions("x", { timeout: 60_000 }).timeout).toBe(60_000);
  });

  test("check() registers with whoever is collecting", () => {
    const collected = collectChecks("a.check.ts", () => {
      check("one", async () => {});
      check("two", { writes: true }, async () => {});
    });
    expect(
      collected.checks.map((c) => [c.name, c.file, c.options.writes]),
    ).toEqual([
      ["one", "a.check.ts", false],
      ["two", "a.check.ts", true],
    ]);
  });
});

describe("checks.pages", () => {
  const routers = [
    { module: "/docs.val.ts", keys: ["/docs/a/b", "/docs/c"] },
    { module: "/blog.val.ts", keys: ["/blog/first", "/blog/second"] },
  ];
  test("a path is itself; a * is a router's first entry", () => {
    expect(
      resolveCheckPages(
        ["/", "/blog/*", "/docs/*", "/nope/*", "blog"],
        routers,
      ).map((p) => [p.pattern, p.path]),
    ).toEqual([
      ["/", "/"],
      ["/blog/*", "/blog/first"],
      ["/docs/*", "/docs/a/b"],
      ["/nope/*", null],
      ["blog", null],
    ]);
  });
});

describe("env files", () => {
  test("NAME=value, comments, export and quotes", () => {
    expect(
      parseEnvFile(
        `# a comment\nA=1\nexport B="two words"\nC='single'\nD=bare # trailing\n\nbad line`,
      ),
    ).toEqual({ A: "1", B: "two words", C: "single", D: "bare" });
  });
});

describe("loading check files", () => {
  test("every problem at once, each naming its file", () => {
    const root = path.join(__dirname, "node", "__fixtures__", "invalid");
    const loaded = loadChecks(root, findCheckFiles(root));
    expect(loaded.problems).toHaveLength(3);
    expect(loaded.problems.join("\n")).toMatch(
      /c\.check\.ts: The check "slow": timeout is 120000 ms/,
    );
    expect(loaded.problems.join("\n")).toMatch(
      /Two checks are called "same name" \(a\.check\.ts and b\.check\.ts\)/,
    );
    expect(loaded.problems.join("\n")).toMatch(
      /signs in as "ghost", and no signIn\("ghost", \.\.\.\) is declared/,
    );
  });
});
