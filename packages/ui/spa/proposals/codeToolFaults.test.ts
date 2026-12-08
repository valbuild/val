/**
 * @jest-environment jsdom
 */
import { createCodeClients } from "./codeClients";
import { studioCodeToolDeps } from "./studioCodeTools";
import {
  runCodeTool,
  type CodeToolAnswer,
  type CodeToolDeps,
} from "./proposalCode";
import { resetCodeMode } from "./codeMode";
import { reportFinished, resetFinished } from "./finishedProposal";
import { resetStagedCode } from "./stagedCode";
import { NAME } from "./__fixtures__/countingFetch";
import { createProposalsClient } from "./proposalsClient";
import { proposalBuildControl, resetProposalBuild } from "./proposalBuildStore";
import { startProposalBuild } from "./startProposalBuild";
import { resetServerBuildsForTests } from "./serverOff";
import {
  installFaultyFetch,
  type FaultyFetch,
} from "./__fixtures__/faultyFetch";

/*
 * The tool × condition matrix for the code tools
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 4), at the
 * jsdom level: each cell runs a tool as the Studio's assistant runs it
 * (`runCodeTool`, with the deps `useAI.ts` makes it with:
 * `createCodeClients` and `studioCodeToolDeps`) while the network fails
 * one way.
 *
 * What a cell asks of the answer, beside "it ends":
 *
 * - `isError`, and `{ success: false, code, retry, error }`: the code says
 *   what went wrong in one word, `retry` what the model should do about it,
 *   and `error` keeps the sentence it reads today.
 * - A read retries once by itself after `network`, and says so (`retried`).
 *   A write never does: a staging that got no answer may have landed.
 *
 * The network is the only thing faked (`faultyFetch`), with the builder the
 * staged code's evaluation runs on, which jest cannot run.
 */
jest.mock("../publish/handoff", () => ({ canBuildHere: () => true }));
jest.mock("../publish/loadBuilder", () => ({
  loadBuilder: async () => ({
    bundleValModules: async () => ({
      code: "export default {};",
      dependencies: {},
    }),
  }),
}));
jest.mock("./evaluateTree", () => ({ evaluateTree: async () => ({}) }));
jest.mock("./stagedCode", () => ({
  ...jest.requireActual("./stagedCode"),
  importBundle: async () => ({ modules: [] }),
}));

/** How long a code tool that reads may take before the tab answers `timeout`. */
const READ_DEADLINE_MS = 30_000;
/** How long one that stages may take. */
const WRITE_DEADLINE_MS = 60_000;

let net: FaultyFetch;
let deps: CodeToolDeps;

function depsAsTheStudio(): CodeToolDeps {
  const clients = createCodeClients({ api: "/api/val", seq: () => 1 });
  return {
    ...studioCodeToolDeps(clients, {
      proposal: { name: NAME },
      nameOf: (id) => (id === "ada" ? "Ada" : null),
      system: () => ({
        host: {
          reloadCode: async () => ({
            status: "reloaded",
            changed: [],
            removed: [],
            failures: [],
          }),
        },
      }),
    }),
    build: {
      start: () => Promise.reject(new Error("no build in this test")),
      running: () => null,
      report: () => ({ status: "idle", last: null }),
      cancel: () => false,
    },
    typecheck: () => Promise.reject(new Error("no typecheck in this test")),
    formatCode: async (text) => ({ status: "formatted", text: `${text}\n` }),
    lintCode: async () => ({ messages: [], fixed: {} }),
  };
}

beforeEach(() => {
  resetProposalBuild();
  resetServerBuildsForTests();
  resetCodeMode();
  resetStagedCode();
  net = installFaultyFetch(NAME);
  deps = depsAsTheStudio();
});

afterEach(() => {
  net.restore();
  jest.useRealTimers();
});

function expectFailure(answer: CodeToolAnswer, code: string, retry: string) {
  expect(answer.isError).toBe(true);
  expect(answer.result).toMatchObject({
    success: false,
    code,
    retry,
    error: expect.any(String),
  });
}

/**
 * Run a tool that may never answer by itself: the tab's clock is moved past
 * `deadlineMs`, and the call must have ended by then.
 */
async function runPastDeadline(
  name: string,
  args: Record<string, unknown>,
  deadlineMs: number,
): Promise<CodeToolAnswer | "still running"> {
  jest.useFakeTimers();
  let answer: CodeToolAnswer | "still running" = "still running";
  void runCodeTool(name, args, deps).then((each) => {
    answer = each;
  });
  await jest.advanceTimersByTimeAsync(deadlineMs + 1_000);
  return answer;
}

const READ = { name: "read_file", args: { path: "src/components/Hero.tsx" } };
const WRITE = {
  name: "write_files",
  args: { files: { "src/components/Hero.tsx": "export const Hero = 1;\n" } },
};
const EDIT = {
  name: "edit_file",
  args: {
    path: "src/components/Hero.tsx",
    old_string: "Hello",
    new_string: "Hi",
  },
};
const PROPOSAL_FILES = "/proposals-api/:name/files";

describe("reading code (list_files, read_file, search_code)", () => {
  test("the network drops once: read again by itself, and say so", async () => {
    net.fault(
      { method: "GET", route: PROPOSAL_FILES, times: 1 },
      { kind: "drop" },
    );
    const answer = await runCodeTool(READ.name, READ.args, deps);
    expect(answer.isError).toBe(false);
    expect(answer.result).toMatchObject({
      path: "src/components/Hero.tsx",
      retried: { code: "network" },
    });
  });

  test("the network stays down: network, and try again", async () => {
    net.fault({ method: "GET", route: PROPOSAL_FILES }, { kind: "drop" });
    expectFailure(
      await runCodeTool(READ.name, READ.args, deps),
      "network",
      "now",
    );
  });

  test("no answer at all: timeout, within the read deadline", async () => {
    net.fault({ method: "GET", route: PROPOSAL_FILES }, { kind: "hang" });
    const answer = await runPastDeadline(
      READ.name,
      READ.args,
      READ_DEADLINE_MS,
    );
    expect(answer).not.toBe("still running");
    if (answer !== "still running") expectFailure(answer, "timeout", "now");
  });

  test("signed out: signed-out, for the person", async () => {
    net.fault(
      { method: "GET", route: PROPOSAL_FILES },
      { kind: "answer", status: 401, body: { message: "Unauthorized" } },
    );
    expectFailure(
      await runCodeTool(READ.name, READ.args, deps),
      "signed-out",
      "ask-person",
    );
  });

  test("Val's server fails: server-error", async () => {
    net.fault(
      { method: "GET", route: PROPOSAL_FILES },
      { kind: "answer", status: 502, body: { message: "Bad gateway" } },
    );
    expectFailure(
      await runCodeTool(READ.name, READ.args, deps),
      "server-error",
      "now",
    );
  });

  test("a file that is not there: not-found, change the path", async () => {
    expectFailure(
      await runCodeTool("read_file", { path: "src/nope.tsx" }, deps),
      "not-found",
      "change-args",
    );
  });

  test("arguments of the wrong shape: invalid-args", async () => {
    expectFailure(
      await runCodeTool("search_code", { query: 3 }, deps),
      "invalid-args",
      "change-args",
    );
  });
});

describe("changing code (edit_file, write_files)", () => {
  test("the network drops: network, and read before trying again (it may have landed)", async () => {
    net.fault({ method: "POST", route: PROPOSAL_FILES }, { kind: "drop" });
    expectFailure(
      await runCodeTool(WRITE.name, WRITE.args, deps),
      "network",
      "after-reading",
    );
  });

  test("a write is never sent twice by itself", async () => {
    net.fault(
      { method: "POST", route: PROPOSAL_FILES, times: 1 },
      { kind: "drop" },
    );
    await runCodeTool(WRITE.name, WRITE.args, deps);
    expect(
      net.sent.filter((each) => each === `POST ${PROPOSAL_FILES}`),
    ).toHaveLength(1);
  });

  test("no answer at all: timeout, within the write deadline", async () => {
    net.fault({ method: "POST", route: PROPOSAL_FILES }, { kind: "hang" });
    const answer = await runPastDeadline(
      WRITE.name,
      WRITE.args,
      WRITE_DEADLINE_MS,
    );
    expect(answer).not.toBe("still running");
    if (answer !== "still running") {
      expectFailure(answer, "timeout", "after-reading");
    }
  });

  test("signed out: signed-out, for the person", async () => {
    net.fault(
      { method: "POST", route: PROPOSAL_FILES },
      { kind: "answer", status: 401, body: { message: "Unauthorized" } },
    );
    expectFailure(
      await runCodeTool(WRITE.name, WRITE.args, deps),
      "signed-out",
      "ask-person",
    );
  });

  test("code mode turned off since: code-mode-off, for the person", async () => {
    net.fault(
      { method: "POST", route: PROPOSAL_FILES },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "Code mode is off in this proposal.",
          details: {
            code: "code-mode-off",
            changedBy: "ada",
            changedAt: "2026-11-30T10:00:00.000Z",
          },
        },
      },
    );
    const answer = await runCodeTool(WRITE.name, WRITE.args, deps);
    expectFailure(answer, "code-mode-off", "ask-person");
    // Who turned it off is still said, as today.
    expect(answer.result).toMatchObject({
      error: expect.stringContaining("Ada"),
    });
  });

  test("an unknown 409 keeps its code: conflict, with details", async () => {
    net.fault(
      { method: "POST", route: PROPOSAL_FILES },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "Busy committing.",
          details: { code: "committing" },
        },
      },
    );
    const answer = await runCodeTool(WRITE.name, WRITE.args, deps);
    expectFailure(answer, "conflict", "now");
    expect(answer.result).toMatchObject({
      details: { serverCode: "committing" },
    });
  });

  test("old_string not in the file: edit-no-match, change the arguments", async () => {
    expectFailure(
      await runCodeTool(
        "edit_file",
        { ...EDIT.args, old_string: "Goodbye" },
        deps,
      ),
      "edit-no-match",
      "change-args",
    );
  });

  test("on the site: on-site, for the person", async () => {
    expectFailure(
      await runCodeTool(WRITE.name, WRITE.args, { ...deps, proposal: null }),
      "on-site",
      "ask-person",
    );
  });

  test("the proposal moved under the call: another tab's change to the file is not lost", async () => {
    // Another tab stages the same file after this edit read it and before
    // its staging is sent.
    net.fault(
      { method: "POST", route: PROPOSAL_FILES, times: 1 },
      {
        kind: "before",
        run: async () => {
          await net.asAnotherTab("POST", PROPOSAL_FILES, {
            files: {
              "src/components/Hero.tsx":
                "export const Hero = () => <h1>Hello</h1>;\nexport const Theirs = 1;\n",
            },
          });
        },
      },
    );
    const answer = await runCodeTool(EDIT.name, EDIT.args, deps);
    const files = await net.asAnotherTab("GET", PROPOSAL_FILES);
    expect(files.body).toMatchObject({
      files: {
        "src/components/Hero.tsx": expect.stringContaining("Theirs"),
      },
    });
    if (answer.isError)
      expectFailure(answer, "proposal-moved", "after-reading");
  });
});

describe("formatting and linting", () => {
  test("format_files: the staging is refused for code mode, code-mode-off", async () => {
    // Something staged to format.
    await runCodeTool(WRITE.name, WRITE.args, deps);
    net.fault(
      { method: "POST", route: PROPOSAL_FILES },
      {
        kind: "answer",
        status: 409,
        body: { details: { code: "code-mode-off" } },
      },
    );
    expectFailure(
      await runCodeTool("format_files", {}, deps),
      "code-mode-off",
      "ask-person",
    );
  });
});

describe("any tool", () => {
  test("a tool there is none of: unknown-tool", async () => {
    expectFailure(
      await runCodeTool("rm_rf", {}, deps),
      "unknown-tool",
      "never",
    );
  });
});

describe("building (build_proposal)", () => {
  const BUILD = "/proposals-api/:name/build";

  /** `build_proposal`, with the build the Build button runs (`startProposalBuild`), on Val Build. */
  async function build() {
    // Something staged to build.
    await net.asAnotherTab("POST", PROPOSAL_FILES, {
      files: { "src/components/Hero.tsx": "export const Hero = 2;\n" },
    });
    const proposals = createProposalsClient({ api: "/api/val" });
    return runCodeTool(
      "build_proposal",
      { wait_seconds: 5 },
      {
        ...deps,
        build: proposalBuildControl(() =>
          startProposalBuild({ name: NAME, proposals }),
        ),
      },
    );
  }

  test("the staging moved while it was asked for (409 inputs-moved): inputs-moved", async () => {
    net.fault(
      { method: "POST", route: BUILD },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "The staged files changed since this was asked for.",
          details: { code: "inputs-moved" },
        },
      },
    );
    expectFailure(await build(), "inputs-moved", "now");
  });

  /*
   * Val Build builds every hosted project's proposals, so the Studio no
   * longer builds one itself (in the page, or in a builder tab) when content
   * says it does not: it says so, with what to do, and nothing is built.
   */
  test("Val Build does not build the project (409 server-builds-off): says so, and builds nothing here", async () => {
    net.fault(
      { method: "POST", route: BUILD },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "Val Build does not build this project.",
          details: { code: "server-builds-off" },
        },
      },
    );
    const answer = await build();
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain(
      "Ask Val support to turn on builds for this project",
    );
  });

  test("signed out: signed-out", async () => {
    net.fault(
      { method: "POST", route: BUILD },
      { kind: "answer", status: 401, body: { message: "Unauthorized" } },
    );
    expectFailure(await build(), "signed-out", "ask-person");
  });

  test("the network drops: network, and look at the build before building again", async () => {
    net.fault({ method: "POST", route: BUILD }, { kind: "drop" });
    expectFailure(await build(), "network", "after-reading");
  });
});

/*
 * A merged or closed proposal is finished: nothing is made in it. The tab
 * that knows it refuses before asking anything; the one that does not yet is
 * told by content's typed refusal. Either way one code, and the model stops.
 */
describe("a finished proposal", () => {
  afterEach(() => resetFinished());

  test("known here: a write is refused before any request, and the model is told to stop", async () => {
    reportFinished(NAME, { status: "closed", at: "2026-12-01T10:00:00.000Z" });
    const answer = await runCodeTool(WRITE.name, WRITE.args, deps);
    expectFailure(answer, "proposal-finished", "never");
    expect(JSON.stringify(answer.result)).toContain(
      "This proposal was closed on 1 December 2026",
    );
    expect(net.sent).toEqual([]);
  });

  test("known here: a read still answers", async () => {
    reportFinished(NAME, { status: "merged", at: null, continuedIn: null });
    const answer = await runCodeTool(READ.name, READ.args, deps);
    expect(answer.isError).toBe(false);
  });

  test("not known yet: content's refusal is proposal-finished, never a conflict to retry", async () => {
    net.fault(
      { method: "POST", route: PROPOSAL_FILES },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "Conflict: this proposal is closed",
          details: {
            code: "proposal-finished",
            status: "closed",
            at: "2026-12-01T10:00:00.000Z",
          },
        },
      },
    );
    expectFailure(
      await runCodeTool(WRITE.name, WRITE.args, deps),
      "proposal-finished",
      "never",
    );
  });
});
