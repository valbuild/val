/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import type { PageSnapshot } from "@valbuild/shared/internal";
import {
  PAGE_CHECK_BUILD_POLL_MS,
  PAGE_CHECK_BUILD_WAIT_MS,
  usePageCheckSession,
} from "./usePageCheckSession";
import { setStagedPreview } from "../proposals/quickPreviewControl";
import {
  markServerOff,
  resetServerBuildsForTests,
} from "../proposals/serverFirst";
import type {
  AIClientMessage,
  AIModel,
  AIServerMessage,
} from "./useAIWebSocket";
import type { AssistantPage } from "../components/shell/canvas/AssistantPage";
import type { ProposalJson } from "../proposals/proposalsClient";
import {
  PAGE_CHECK_DEADLINE_MS,
  pageCheckOf,
  resetPageCheck,
} from "../proposals/pageCheck";
import { takeToolNotices } from "../proposals/toolNotices";
import { resetBackgroundLint } from "../proposals/backgroundLint";
import { resetProposalTypecheck } from "../proposals/useProposalTypecheck";

jest.mock("../components/ValProvider", () => ({
  useCurrentProposal: () => null,
}));

const NAME = "0123456789abcdef0123";
const INPUTS = "a".repeat(64);
const MODEL: AIModel = { provider: "anthropic", model: "claude-haiku-5-5" };
const SNAPSHOT: PageSnapshot = {
  url: "https://spring.example.com/",
  title: "Spring",
  viewport: { width: 1280, height: 800, scrollY: 0, pageHeight: 800 },
  outline: [],
};

/** The assistant's socket, as the content server would answer it: in the test's hands. */
function socket() {
  const sent: AIClientMessage[] = [];
  const handlers = new Set<(message: AIServerMessage) => void>();
  return {
    sent,
    send: (message: AIClientMessage) => {
      sent.push(message);
      return true;
    },
    subscribe: (handler: (message: AIServerMessage) => void) => {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
    serverSays: (message: AIServerMessage) => {
      for (const handler of handlers) handler(message);
    },
    prompts: () =>
      sent.filter(
        (m): m is Extract<AIClientMessage, { type: "ai_prompt" }> =>
          m.type === "ai_prompt",
      ),
    results: () =>
      sent.filter(
        (m): m is Extract<AIClientMessage, { type: "ai_tool_result" }> =>
          m.type === "ai_tool_result",
      ),
  };
}

const STAGED = {
  files: ["src/Hero.tsx"],
  inputs: INPUTS,
  buildRequired: false,
};
const proposal: ProposalJson = {
  name: NAME,
  branch: `val/p/${NAME}`,
  displayName: "Spring",
  status: "open",
  updatedAt: "2026-11-21T10:00:00.000Z",
  built: null,
  staged: STAGED,
};

const page: Pick<AssistantPage, "readPage" | "readPageLog"> = {
  readPage: () => async () => SNAPSHOT,
  readPageLog: () => null,
};

/**
 * What content says of the proposal's build, as a test moves it: Val Build's
 * build of the staged files pending, then served (`buildRequired` false) or
 * failed.
 */
type ServerBuild = ProposalJson["serverBuild"];

function render(
  ws = socket(),
  withPage = true,
  staged = STAGED,
  build: { serverBuild?: ServerBuild } = {},
) {
  const hook = renderHook(() =>
    usePageCheckSession({
      sendWsMessage: ws.send,
      subscribeToWsMessages: ws.subscribe,
      proposalName: () => NAME,
      page: () => (withPage ? { ...emptyPage, ...page } : null),
      chatSessionId: () => "chat-1",
      model: MODEL,
      proposals: {
        get: async () => ({
          ...proposal,
          staged,
          ...(build.serverBuild !== undefined
            ? { serverBuild: build.serverBuild }
            : {}),
        }),
        files: async () => ({
          files: { "src/Hero.tsx": "<h1>Spring</h1>" },
          staged: STAGED,
        }),
      },
      siteSource: async () => ({}),
    }),
  );
  return { ws, hook };
}

const emptyPage: AssistantPage = {
  codeMode: true,
  selecting: false,
  setSelecting: () => {},
  pointedAt: null,
  setPointedAt: () => {},
  readPage: () => null,
  screenshotPage: () => null,
  readPageLog: () => null,
  interactPage: () => null,
};

const flush = () => act(async () => {});

describe("the page check's session", () => {
  beforeEach(() => {
    setStagedPreview(null);
    resetPageCheck();
    resetBackgroundLint();
    resetProposalTypecheck();
  });

  test("a check is a hidden prompt of its own, on the small model, with only its own tools", async () => {
    const { ws, hook } = render();
    expect(hook.result.current.verify("Look at: h1 on /")).toEqual({
      status: "started",
    });
    await flush();
    const [prompt] = ws.prompts();
    expect(prompt).toMatchObject({
      hidden: true,
      maxIterations: 15,
      agents: [{ id: "page-check", model: MODEL }],
    });
    expect(prompt?.agents[0]?.tools?.map((tool) => tool.name)).not.toContain(
      "interact_page",
    );
    expect(JSON.stringify(prompt?.message)).toContain("Look at: h1 on /");
    expect(pageCheckOf(NAME)).toEqual({
      status: "running",
      name: NAME,
      inputs: INPUTS,
    });
  });

  test("it looks at the page once the build of the staged files is in front, not while it is being made", async () => {
    const staged = { ...STAGED, buildRequired: true };
    const { ws, hook } = render(socket(), true, staged);
    hook.result.current.verify(null);
    await flush();
    // Being built: nothing is sent.
    expect(ws.prompts()).toHaveLength(0);
    // Built and served, and the canvas shows it.
    staged.buildRequired = false;
    await act(async () => {
      await new Promise((resolve) =>
        setTimeout(resolve, PAGE_CHECK_BUILD_POLL_MS + 50),
      );
    });
    act(() => setStagedPreview({ inputs: INPUTS, status: "served" }));
    await flush();
    expect(ws.prompts()).toHaveLength(1);
  });

  test("its tools are answered here, a note from the assistant rides on the next answer, and its report reaches the assistant", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    const promptId = ws.prompts()[0]?.id ?? "";

    expect(
      hook.result.current.message("The old banner is gone on purpose."),
    ).toEqual({ status: "sent" });
    ws.serverSays({
      type: "ai_tool_call",
      id: promptId,
      toolCallId: "t1",
      name: "read_page",
      arguments: {},
    });
    await flush();
    expect(ws.results()[0]).toMatchObject({
      toolCallId: "t1",
      result: {
        result: { success: true, title: "Spring" },
        messages_from_main: ["The old banner is gone on purpose."],
      },
    });

    ws.serverSays({
      type: "ai_tool_call",
      id: promptId,
      toolCallId: "t2",
      name: "report",
      arguments: { status: "pass", summary: "The heading reads Spring." },
    });
    await flush();
    ws.serverSays({
      type: "ai_response",
      id: promptId,
      sessionId: "page-check",
      response: "Done.",
    });
    await flush();
    expect(pageCheckOf(NAME)).toMatchObject({
      status: "done",
      report: { status: "pass" },
    });
    expect(await takeToolNotices(NAME, async () => INPUTS)).toMatchObject({
      page_check: { status: "pass", summary: "The heading reads Spring." },
    });
  });

  test("the next check continues the same session, so it keeps what it learned", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    ws.serverSays({
      type: "ai_response",
      id: ws.prompts()[0]?.id ?? "",
      sessionId: "page-check",
      response: "",
    });
    await flush();
    hook.result.current.verify(null);
    await flush();
    const [first, second] = ws.prompts();
    expect(second?.sessionId).toBe(first?.sessionId);
  });

  test("a check that ends without a report is shown as failed, and the next can run", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    ws.serverSays({
      type: "ai_error",
      id: ws.prompts()[0]?.id ?? "",
      code: "internal_error",
      message: "The AI service did not answer.",
    });
    await flush();
    // Said for the person; what the service said goes under Details.
    expect(pageCheckOf(NAME)).toEqual({
      status: "failed",
      name: NAME,
      message: "The AI service did not finish the page check.",
      details: "The AI service did not answer.",
    });
    expect(hook.result.current.verify(null)).toEqual({ status: "started" });
  });

  test("another prompt's messages are not its own", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    ws.serverSays({
      type: "ai_tool_call",
      id: "the-chat's-own-prompt",
      toolCallId: "t9",
      name: "read_page",
      arguments: {},
    });
    await flush();
    expect(ws.results()).toEqual([]);
  });

  test("with no preview, nothing is checked and nothing is shown", async () => {
    const { ws, hook } = render(socket(), false);
    expect(hook.result.current.canCheck()).toBe(false);
    hook.result.current.codeChanged();
    hook.result.current.turnEnded();
    await flush();
    expect(ws.prompts()).toEqual([]);
    expect(pageCheckOf(NAME)).toEqual({ status: "idle" });
  });

  test("leaving stops a check that runs", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    const promptId = ws.prompts()[0]?.id;
    hook.unmount();
    expect(ws.sent.at(-1)).toEqual({ type: "ai_cancel", id: promptId });
  });
});

describe("a page check that does not finish", () => {
  beforeEach(() => {
    resetPageCheck();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  test("is stopped after its deadline, shown as ours to explain, and the next can run", async () => {
    const { ws, hook } = render();
    hook.result.current.verify(null);
    await flush();
    const promptId = ws.prompts()[0]?.id;
    await act(async () => {
      jest.advanceTimersByTime(PAGE_CHECK_DEADLINE_MS);
    });
    expect(ws.sent.at(-1)).toEqual({ type: "ai_cancel", id: promptId });
    expect(pageCheckOf(NAME)).toEqual({
      status: "failed",
      name: NAME,
      message: "The page check took too long, and was stopped.",
    });
    expect(hook.result.current.verify(null)).toEqual({ status: "started" });
  });
});

test("with no preview, verify says so and spends nothing", () => {
  const { hook } = render(socket(), false);
  expect(hook.result.current.verify(null)).toEqual({ status: "not-here" });
  expect(hook.result.current.left()).toBe(3);
});

/**
 * Reported from code mode: the assistant made every button's border red,
 * and the page check said it was not on the page -- "the preview appears to
 * be a build from before the change" -- while it was. The assistant was sent
 * back to fix what was already fixed, and the checks bar said the change
 * had failed.
 *
 * The page check reads whatever page is in the preview. After a change,
 * that is the last build until the change's quick preview comes to the
 * front. It waited 20 seconds for that and then read the page anyway --
 * shorter than Val Build takes to make a quick preview and the page to load
 * it -- and it read the page anyway when the quick preview could not be made
 * at all. Either way it judged a page the change could not be on.
 *
 * So the check looks at the page only once the page is known to have the
 * change, and says so to the model; otherwise it says, without the model,
 * that the page was not checked and why.
 */
/**
 * Code mode builds the proposal by itself once a change settles
 * (`docs/handoff/code-mode-auto-build-plan.md`), and the check reads the
 * BUILT page, at the proposal's address: the server and the browser both of
 * the change. A quick preview is the browser half over the last build's
 * server, and the check no longer reads it or guesses what it cannot show.
 */
describe("a page check of a change that is being built", () => {
  let staged = { ...STAGED, buildRequired: true };
  beforeEach(() => {
    setStagedPreview(null);
    resetPageCheck();
    resetBackgroundLint();
    resetProposalTypecheck();
    staged = { ...STAGED, buildRequired: true };
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  /** Val Build served the build of the staged files, and the canvas shows it. */
  async function built(inputs = INPUTS) {
    staged.buildRequired = false;
    staged.inputs = inputs;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(PAGE_CHECK_BUILD_POLL_MS);
    });
    act(() => setStagedPreview({ inputs, status: "served" }));
    await flush();
  }

  test("it waits while Val Build builds it, and reads the page once the build is in front", async () => {
    jest.useFakeTimers();
    const { ws, hook } = render(socket(), true, staged);
    hook.result.current.verify(null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(ws.prompts()).toHaveLength(0);
    await built();
    const [prompt] = ws.prompts();
    expect(prompt?.message).toContain(
      "The page in the preview is the proposal's build of exactly these files: the change is on it, on the server and in the browser.",
    );
  });

  test("a quick preview in front is not the build: it is not read", async () => {
    jest.useFakeTimers();
    const { ws, hook } = render(socket(), true, staged);
    hook.result.current.verify(null);
    await flush();
    act(() => setStagedPreview({ inputs: INPUTS, status: "shown" }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    expect(ws.prompts()).toHaveLength(0);
  });

  /*
   * K18: the assistant writes again while the first change is being built.
   * Content serves no build of files that are no longer staged, so the
   * check follows the staging, within the same wait.
   */
  test("a newer change staged while it waits is the one it reads", async () => {
    jest.useFakeTimers();
    const NEWER = "b".repeat(64);
    const { ws, hook } = render(socket(), true, staged);
    hook.result.current.verify(null);
    await flush();
    staged.inputs = NEWER;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(PAGE_CHECK_BUILD_POLL_MS);
    });
    await built(NEWER);
    expect(ws.prompts()).toHaveLength(1);
    expect(pageCheckOf(NAME)).toMatchObject({ inputs: NEWER });
  });

  test("a change that does not build fails the check, in the builder's words, without a model", async () => {
    jest.useFakeTimers();
    const { ws, hook } = render(socket(), true, staged, {
      serverBuild: {
        state: "failed",
        inputs: INPUTS,
        error: "src/Hero.tsx (3:12): Unterminated string constant.",
      },
    });
    hook.result.current.verify(null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(PAGE_CHECK_BUILD_POLL_MS);
    });
    // No model is asked to judge a page the change is not on...
    expect(ws.prompts()).toHaveLength(0);
    // ...the change is what is wrong, so it is a finding to fix.
    expect(pageCheckOf(NAME)).toMatchObject({
      status: "done",
      inputs: INPUTS,
      report: {
        status: "fail",
        summary:
          "The change does not build, so it is on no page: src/Hero.tsx (3:12): Unterminated string constant.",
        findings: [
          { message: "src/Hero.tsx (3:12): Unterminated string constant." },
        ],
      },
    });
    expect(await takeToolNotices(NAME, async () => INPUTS)).toMatchObject({
      page_check: { status: "fail" },
    });
    expect(hook.result.current.verify(null)).toEqual({ status: "started" });
  });

  test("a failed build of OTHER files is not this change's", async () => {
    jest.useFakeTimers();
    const { ws, hook } = render(socket(), true, staged, {
      serverBuild: { state: "failed", inputs: "c".repeat(64), error: "x" },
    });
    hook.result.current.verify(null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    // Still waiting for this change's build: nothing said, nothing sent.
    expect(ws.prompts()).toHaveLength(0);
    expect(pageCheckOf(NAME)).toEqual({ status: "idle" });
    await built();
    expect(ws.prompts()).toHaveLength(1);
  });

  test("a project Val Build does not build is not looked at", async () => {
    markServerOff("build");
    try {
      const { ws, hook } = render(socket(), true, staged);
      hook.result.current.verify(null);
      await flush();
      expect(ws.prompts()).toHaveLength(0);
      expect(pageCheckOf(NAME)).toMatchObject({
        status: "done",
        notShown: "off",
        report: {
          status: "blocked",
          summary:
            "The page was not checked: this project is not built by Val Build, so the change is not on a page the check can read.",
        },
      });
    } finally {
      resetServerBuildsForTests();
    }
  });

  test("a build that is not in front within the wait does not hold the check for good", async () => {
    jest.useFakeTimers();
    const { ws, hook } = render(socket(), true, staged);
    hook.result.current.verify(null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(PAGE_CHECK_BUILD_WAIT_MS);
    });
    expect(ws.prompts()).toHaveLength(0);
    expect(pageCheckOf(NAME)).toMatchObject({
      status: "done",
      notShown: "timeout",
      report: {
        status: "blocked",
        summary: `The page was not checked: the change was not built and in the preview within ${PAGE_CHECK_BUILD_WAIT_MS / 1000} seconds.`,
      },
    });
    expect(hook.result.current.verify(null)).toEqual({ status: "started" });
  });

  test("a change the served build already has is checked on the page as it is", async () => {
    const { ws, hook } = render(socket(), true, STAGED);
    hook.result.current.verify(null);
    await flush();
    const [prompt] = ws.prompts();
    expect(prompt?.message).toContain(
      "The page in the preview is the site's build, which has these files.",
    );
  });
});
