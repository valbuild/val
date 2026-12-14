import fs from "node:fs";
import path from "node:path";
import { resultsDirOf, writeCheckRun } from "@valbuild/checks/node";
import { CTX, setup } from "./toolsFixture";

/**
 * `run_checks` and `get_check_results`, through the registry a host calls,
 * in local fs mode. The browser half of a run is `runChecks`' own suite
 * (`@valbuild/checks`); these drive everything a tool call adds on the way
 * there: loading the runner, finding the project's checks, and the answers an
 * agent gets when there is nothing to run, nowhere to run it, or a last run
 * to read.
 */
describe("checks tools", () => {
  test("are listed", () => {
    const { tools } = setup();
    const names = tools.list().map((t) => t.name);
    expect(names).toContain("run_checks");
    expect(names).toContain("get_check_results");
  });

  test("run_checks needs an address when the request carried none", async () => {
    const { tools } = setup();
    const res = await tools.call("run_checks", {}, CTX);
    expect(res).toMatchObject({ status: "error", code: "invalid-args" });
  });

  test("run_checks says how to write a first check when there is none", async () => {
    const { tools } = setup();
    const res = await tools.call(
      "run_checks",
      {},
      { ...CTX, siteUrl: "http://localhost:3000" },
    );
    expect(res).toMatchObject({ status: "error", code: "not-found" });
    expect(res.status === "error" && res.message).toContain(".check.ts");
  });

  test("run_checks names a broken check file and runs nothing", async () => {
    const { tools, rootDir } = setup();
    fs.writeFileSync(path.join(rootDir, "broken.check.ts"), "check(");
    const res = await tools.call(
      "run_checks",
      { url: "http://localhost:3000" },
      CTX,
    );
    expect(res).toMatchObject({ status: "error", code: "validation-failed" });
    expect(res.status === "error" && res.message).toContain("broken.check.ts");
  });

  test("get_check_results reads the last run, whoever ran it", async () => {
    const { tools, rootDir } = setup();
    expect(await tools.call("get_check_results", {}, CTX)).toMatchObject({
      status: "error",
      code: "not-found",
    });
    writeCheckRun(resultsDirOf(rootDir), {
      runId: "run-1",
      url: "http://localhost:3000",
      startedAt: "2026-12-14T00:00:00.000Z",
      durationMs: 1200,
      where: "local",
      draftMode: "on",
      draftModeNote: null,
      results: [
        {
          name: "front page",
          kind: "check",
          file: "src/index.check.ts",
          status: "failed",
          durationMs: 1000,
          attempts: 2,
          failure: {
            kind: "status",
            message: "The page answered 500 at /.",
            details: null,
          },
          console: [],
          failedRequests: [],
          screenshot: ".val/checks/run-1/front-page-2.png",
          trace: null,
          signIn: null,
          writes: false,
          schedule: null,
        },
      ],
      summary: { passed: 0, failed: 1, flaky: 0, notRun: 0 },
    });
    const res = await tools.call("get_check_results", {}, CTX);
    expect(res.status).toBe("ok");
    const data = res.status === "ok" ? res.data : null;
    expect(JSON.stringify(data)).toContain("The page answered 500 at /.");
    expect(JSON.stringify(data)).toContain("0 passed, 1 failed");
  });
});
