/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { useCodeModeQuickPreview } from "./useCodeModeQuickPreview";
import { quickPreviewRunner } from "../../proposals/quickPreviewControl";
import {
  runQuickPreviewTool,
  type CodeToolAnswer,
} from "../../proposals/proposalCode";
import { resetServerBuildsForTests } from "../../proposals/serverOff";
import { NAME } from "../../proposals/__fixtures__/countingFetch";
import {
  installFaultyFetch,
  type FaultyFetch,
} from "../../proposals/__fixtures__/faultyFetch";

/*
 * The tool × condition matrix for `quick_preview`
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 4): the
 * assistant's tool (`runQuickPreviewTool`) runs the quick preview the shell
 * registered (`useCodeModeQuickPreview`), with the real proposals client,
 * while the network to Val Build fails one way, or the page never takes the
 * quick preview. Only the network (`faultyFetch`) and the React contexts the
 * hook reads are stand-ins.
 */
const mockProposal = { name: NAME, branch: `val/p/${NAME}` };
jest.mock("../ValProvider", () => ({
  useCurrentProposal: () => mockProposal,
  useStudioDeployState: () => ({ deploy: jest.fn(), state: null }),
}));
jest.mock("../../stores/react/SystemContext", () => ({
  useValSystem: () => ({
    system: {
      manifest: {
        seq: () => 1,
        onSeq: () => () => {},
        servedBuild: () => null,
        onServedBuild: () => () => {},
      },
    },
  }),
}));

/** How long `quick_preview` may take before the tab answers `timeout`: inside the service's 3 minutes. */
const QUICK_PREVIEW_DEADLINE_MS = 170_000;
/** How long the page is given to load the quick preview (`useQuickPreview`). */
const SHOW_TIMEOUT_MS = 30_000;
const QUICK_PREVIEW = "/proposals-api/:name/quick-preview";

let net: FaultyFetch;

beforeEach(async () => {
  resetServerBuildsForTests();
  net = installFaultyFetch(NAME);
  // Something staged to preview.
  await net.asAnotherTab("POST", "/proposals-api/:name/files", {
    files: { "src/components/Hero.tsx": "export const Hero = 1;\n" },
  });
});

afterEach(() => {
  net.restore();
  jest.useRealTimers();
});

/** The shell's quick preview, mounted with a page that never auto-runs it. */
function mount() {
  const hook = renderHook((props) => useCodeModeQuickPreview(props), {
    initialProps: { pageLive: false, buildEpoch: 0 },
  });
  act(() => hook.result.current.setStorer(async () => {}));
  return hook;
}

function expectFailure(answer: CodeToolAnswer, code: string, retry: string) {
  expect(answer.isError).toBe(true);
  expect(answer.result).toMatchObject({
    success: false,
    code,
    retry,
    error: expect.any(String),
  });
}

async function runTool(): Promise<CodeToolAnswer> {
  mount();
  return runQuickPreviewTool(quickPreviewRunner());
}

async function runPast(ms: number): Promise<CodeToolAnswer | "still running"> {
  jest.useFakeTimers();
  mount();
  let answer: CodeToolAnswer | "still running" = "still running";
  void runQuickPreviewTool(quickPreviewRunner()).then((each) => {
    answer = each;
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  return answer;
}

describe("quick_preview", () => {
  test("no preview to show it in: no-preview", async () => {
    expectFailure(await runQuickPreviewTool(null), "no-preview", "ask-person");
  });

  test("the network drops: network, try again", async () => {
    net.fault({ method: "POST", route: QUICK_PREVIEW }, { kind: "drop" });
    expectFailure(await runTool(), "network", "now");
  });

  test("the staging moved under it (409 inputs-moved): inputs-moved, try again", async () => {
    net.fault(
      { method: "POST", route: QUICK_PREVIEW },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "The staged files changed since this was asked for.",
          details: { code: "inputs-moved" },
        },
      },
    );
    expectFailure(await runTool(), "inputs-moved", "now");
  });

  test("signed out: signed-out, for the person", async () => {
    net.fault(
      { method: "POST", route: QUICK_PREVIEW },
      { kind: "answer", status: 401, body: { message: "Unauthorized" } },
    );
    expectFailure(await runTool(), "signed-out", "ask-person");
  });

  /*
   * Val Build makes every hosted project's quick previews, so nothing is
   * bundled in the tab when it says it does not: an ASKED quick preview
   * fails, saying so. (An automatic one is skipped, and that is no tool's
   * answer.)
   */
  test("Val Build makes no quick previews here (409 server-builds-off): fails, saying so", async () => {
    net.fault(
      { method: "POST", route: QUICK_PREVIEW },
      {
        kind: "answer",
        status: 409,
        body: {
          message: "Val Build does not build this project.",
          details: { code: "server-builds-off" },
        },
      },
    );
    const answer = await runTool();
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain(
      "Ask Val support to turn on builds for this project",
    );
  });

  test("Val Build never answers: timeout, within the tool's deadline", async () => {
    net.fault({ method: "POST", route: QUICK_PREVIEW }, { kind: "hang" });
    const answer = await runPast(QUICK_PREVIEW_DEADLINE_MS + 1_000);
    expect(answer).not.toBe("still running");
    if (answer !== "still running") expectFailure(answer, "timeout", "now");
  });

  test("the page never takes it: quick-preview-failed", async () => {
    const answer = await runPast(SHOW_TIMEOUT_MS + 1_000);
    expect(answer).not.toBe("still running");
    if (answer !== "still running") {
      expectFailure(answer, "quick-preview-failed", "now");
    }
  });
});
