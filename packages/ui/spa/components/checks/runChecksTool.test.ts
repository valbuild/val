import type { PlatformSuiteJson } from "@valbuild/shared/internal";
import { runChecksTool } from "./runChecksTool";
import type { PlatformRunClient } from "./platformRun";
import { platformResult, platformSuite } from "./platformChecksFixtures";
import type { ProposalJson } from "../../proposals/proposalsClient";

type Proposal = Pick<ProposalJson, "staged" | "serverBuild">;

/** The edge: this app's Val server, answering the run. */
function server(suite: PlatformSuiteJson) {
  const started: { names: string[] | null; again: boolean }[] = [];
  const client: PlatformRunClient = {
    start: async (input) => {
      started.push(input);
      return { ok: true, suite };
    },
    read: async () => suite,
  };
  return { client, started };
}

const passed: PlatformSuiteJson = {
  ...platformSuite,
  summary: { passed: 1, failed: 0, flaky: 0, notRun: 0 },
  results: [platformResult({ name: "front page" })],
};

describe("run_checks", () => {
  test("waits for the proposal's build of the fix, then runs the named check again, counted", async () => {
    const reads: Proposal[] = [
      {
        staged: { files: ["a.tsx"], inputs: "i2", buildRequired: true },
        serverBuild: { state: "pending", inputs: "i2", error: null },
      },
      {
        staged: { files: ["a.tsx"], inputs: "i2", buildRequired: false },
        serverBuild: null,
      },
    ];
    const { client, started } = server(passed);
    let slept = 0;
    const answer = await runChecksTool(
      { names: ["front page"] },
      {
        readProposal: async () => reads.shift() ?? reads[0],
        build: async () => null,
        client,
        sleep: async () => {
          slept++;
          // Nothing runs until the build is in.
          expect(started).toHaveLength(0);
        },
      },
    );
    expect(slept).toBe(1);
    expect(started).toEqual([{ names: ["front page"], again: true }]);
    expect(answer.isError).toBe(false);
    expect(answer.result).toMatchObject({
      success: true,
      results: [{ name: "front page", status: "passed" }],
    });
  });

  test("a build of the fix that failed is the answer: the checks would judge the old code", async () => {
    const { client, started } = server(passed);
    const answer = await runChecksTool(
      {},
      {
        readProposal: async () => ({
          staged: { files: ["a.tsx"], inputs: "i2", buildRequired: true },
          serverBuild: {
            state: "failed",
            inputs: "i2",
            error: "Type error in a.tsx",
          },
        }),
        build: async () => null,
        client,
      },
    );
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain("Type error in a.tsx");
    expect(started).toHaveLength(0);
  });

  test("checks that could not run are Val's, not the site's", async () => {
    const { client } = server({
      ...platformSuite,
      state: "could-not-run",
      reason: "Val Build's browser service did not answer.",
      results: [],
    });
    const answer = await runChecksTool(
      {},
      {
        readProposal: async () => ({ serverBuild: null }),
        build: async () => null,
        client,
      },
    );
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain("not the site's");
  });

  test("starts the build itself: the Studio's own waits for the turn, which waits for this", async () => {
    const { client, started } = server(passed);
    let built = 0;
    const answer = await runChecksTool(
      {},
      {
        // Built only once somebody asks for it.
        readProposal: async (): Promise<Proposal> => ({
          staged: {
            files: ["a.tsx"],
            inputs: "i2",
            buildRequired: built === 0,
          },
          serverBuild: null,
        }),
        build: async () => {
          built++;
          return null;
        },
        client,
        sleep: async () => {},
      },
    );
    expect(built).toBe(1);
    expect(started).toHaveLength(1);
    expect(answer.isError).toBe(false);
  });

  test("a build that would not start is the answer, at once", async () => {
    const { client, started } = server(passed);
    const answer = await runChecksTool(
      {},
      {
        readProposal: async (): Promise<Proposal> => ({
          staged: { files: ["a.tsx"], inputs: "i2", buildRequired: true },
          serverBuild: null,
        }),
        build: async () => ({
          error: "Val Build does not build this project.",
        }),
        client,
        sleep: async () => {},
      },
    );
    expect(started).toHaveLength(0);
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain(
      "Val Build does not build this project.",
    );
  });
});
