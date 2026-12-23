import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { RETRY_ATTEMPTS } from "../utils/retryWithBackoff";
import {
  registerSetupWriter,
  reportProposalFacts,
  resetConversationThreads,
  returnToThreadOfTab,
  setConversationThread,
  type ConversationThread,
  type SetupForStudio,
  type SetupUpdate,
} from "./conversationThread";
import {
  noteCodeModeRefused,
  reportCodeMode,
  resetCodeMode,
} from "../proposals/codeMode";
import { setupChromeOf } from "../components/setup/SetupMode";
import {
  firstVersionUnfinished,
  BRIEF_NOT_SENT,
  BUILD_FAILED,
  BUILD_INCOMPLETE,
  BUILD_STOPPED,
  CARRY_ON_BUILDING,
  announcesReady,
  firstVersionBuilding,
  leaveSetup,
  noteFirstTurnSent,
  noteSetupReady,
  noteBuildCall,
  noteTurnEnded,
  reportAssistantUnavailable,
  noteTurnEndMissed,
  settleMissedEnd,
  setupTurnOpen,
  noteWatchedTurn,
  replaySetupSession,
  reportWatched,
  reportBuildSteps,
  reportSetupTurnRunning,
  resetSetupTab,
  setupModeNow,
  setupModeOf,
  reportChatPhase,
  whenSetupChat,
  setupTabState,
  setupSessionRead,
  setupTurnsSeen,
  type AssistantUnavailable,
  type SetupModeInput,
  type SetupTabState,
} from "./setupMode";

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const S3 = "33333333-3333-4333-8333-333333333333";

/** `entries` as a chat's log has them: in order, each with its place. */
function log(entries: AITranscriptEntry[]): AITranscriptEntry[] {
  return entries.map((entry, i) => ({ ...entry, seq: i + 1 }));
}

/**
 * A session of the setup read, with nothing sent or ended since it was asked
 * for unless `turnsSeen` says so.
 */
function replay(
  entries: AITranscriptEntry[],
  sessionId = S1,
  turnsSeen = setupTurnsSeen(),
): void {
  replaySetupSession(
    sessionId,
    { complete: true, entries: log(entries) },
    turnsSeen,
  );
}

function setup(over: Partial<SetupForStudio> = {}): SetupForStudio {
  return {
    id: "setup-1",
    brief: "A site for my bakery in Bergen",
    picture: null,
    summary: "",
    features: [],
    progress: [],
    proposal: { name: "p1", status: "building", reason: null, removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: "p1" },
    ...over,
  };
}

const PLAN = {
  steps: [
    { id: "plan", doing: "Planning the pages", done: "Planned 3 pages" },
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
  ],
};

function tabNow(): SetupTabState {
  return setupTabState();
}

function input(over: Partial<SetupModeInput> = {}): SetupModeInput {
  return {
    setup: setup(),
    here: "p1",
    tab: tabNow(),
    built: false,
    updating: false,
    firstSession: null,
    ...over,
  };
}

beforeEach(() => {
  resetSetupTab();
  resetConversationThreads();
  resetCodeMode();
});

describe("setup mode", () => {
  test("is on at the setup's proposal while content says it has a first version", () => {
    expect(setupModeOf(input())).toMatchObject({
      kind: "on",
      setupId: "setup-1",
      proposal: "p1",
      cardOpen: true,
      status: "building",
      current: null,
    });
  });

  test("is off on the site, at another proposal, and for content that does not know first versions", () => {
    expect(setupModeOf(input({ here: null })).kind).toBe("off");
    expect(setupModeOf(input({ here: "p2" })).kind).toBe("off");
    expect(
      setupModeOf(input({ setup: setup({ firstVersion: null }) })).kind,
    ).toBe("off");
    expect(setupModeOf(input({ setup: null })).kind).toBe("off");
  });

  test("the card is closed by content's word, or by this tab's", () => {
    const closed = setupModeOf(
      input({ setup: setup({ card: { closed: true } }) }),
    );
    expect(closed.kind === "on" && closed.cardOpen).toBe(false);
    resetSetupTab({ closedHere: true });
    const here = setupModeOf(input());
    expect(here.kind === "on" && here.cardOpen).toBe(false);
  });

  test("shows the steps the assistant planned, and the one being worked on", () => {
    expect(reportBuildSteps(PLAN)).toMatchObject({ success: true });
    expect(reportBuildSteps({ done: "plan", detail: "Home, Menu" })).toEqual({
      success: true,
      note: "2 steps left.",
    });
    const mode = setupModeOf(input());
    if (mode.kind !== "on") throw new Error("off");
    expect(mode.current).toEqual({
      index: 1,
      total: 3,
      doing: "Writing the hero",
    });
    expect(
      mode.steps.map((step) => [step.id, step.state, step.detail]),
    ).toEqual([
      ["plan", "done", "Home, Menu"],
      ["hero", "doing", null],
      ["menu", "todo", null],
    ]);
  });

  test("a step that is not in the plan, or before a plan, is refused with what to do", () => {
    expect(reportBuildSteps({ done: "hero" })).toMatchObject({
      success: false,
    });
    reportBuildSteps(PLAN);
    expect(reportBuildSteps({ done: "footer" })).toEqual({
      success: false,
      error: 'There is no step "footer". The steps are: plan, hero, menu.',
    });
    expect(reportBuildSteps({ steps: [] })).toMatchObject({ success: false });
  });

  test("is ready once the first turn ended well and the proposal's build has landed, and says to tell content", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "ok" }, S1);
    const notBuilt = setupModeOf(input());
    expect(notBuilt.kind === "on" && notBuilt.status).toBe("building");
    const stillBuilding = setupModeOf(input({ built: true, updating: true }));
    expect(stillBuilding.kind === "on" && stillBuilding.status).toBe(
      "building",
    );
    const ready = setupModeOf(input({ built: true }));
    expect(ready).toMatchObject({ status: "ready", tellReady: true });
  });

  test("only the first turn's end counts", () => {
    noteTurnEnded({ status: "failed", reason: "Not this one" }, S2);
    expect(tabNow().firstTurn).toBe(null);
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "failed",
      failure: "The model is overloaded",
    });
  });

  test("a failure is made good by a later turn that does the steps left", () => {
    reportBuildSteps(PLAN);
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
    // Asked in the person's own words, not with Try again.
    reportSetupTurnRunning(true);
    expect(setupModeOf(input({ firstSession: S1 }))).toMatchObject({
      status: "failed",
      carryingOn: true,
    });
    // A turn that only answered a question finished nothing.
    reportSetupTurnRunning(false);
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "failed", carryingOn: false },
    );
    // The one that does the steps has to end well, too.
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id }, S1);
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "building" },
    );
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "ready", tellReady: true },
    );
  });

  test("every step done and then a failure is not ready, until a turn that works on it ends well", () => {
    const status = () => {
      const mode = setupModeOf(input({ firstSession: S1, built: true }));
      return mode.kind === "on" ? mode.status : mode.kind;
    };
    reportBuildSteps(PLAN);
    noteFirstTurnSent();
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id }, S1);
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    expect(status()).toBe("failed");
    // In their own words: a turn that reports nothing is not work on it.
    noteTurnEnded({ status: "ok" }, S1);
    expect(status()).toBe("failed");
    // Work on it that is stopped again is not done either.
    reportBuildSteps({ done: PLAN.steps[1].id }, S1);
    expect(status()).toBe("building");
    noteTurnEnded({ status: "failed", reason: "Stopped" }, S1);
    expect(status()).toBe("failed");
    reportBuildSteps({ done: PLAN.steps[1].id }, S1);
    noteTurnEnded({ status: "ok" }, S1);
    expect(status()).toBe("ready");
  });

  test("stopped holds nothing back, building does", () => {
    noteFirstTurnSent();
    expect(firstVersionBuilding(setupModeOf(input()))).toBe(true);
    noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
    expect(firstVersionBuilding(setupModeOf(input()))).toBe(false);
    expect(firstVersionUnfinished(setupModeOf(input()))).toBe(true);
  });

  test("an assistant that cannot start stops it, until it can or its part is done", () => {
    const status = () => {
      const mode = setupModeOf(input());
      return mode.kind === "on" ? mode.status : mode.kind;
    };
    const noCredits: AssistantUnavailable = {
      kind: "out-of-credits",
      credits: {
        active: true,
        available: false,
        percentLeft: 0,
        level: "out",
        spentByPhase: { setup: 0, code: 100, content: 0 },
        actions: { upgrade: null, ownKey: { label: "Use your key", url: "/" } },
      },
    };
    for (const why of [{ kind: "no-model" as const }, noCredits]) {
      reportAssistantUnavailable(why, () => {});
      expect(status()).toBe("failed");
      // A turn that runs has a model, and is paid for.
      reportSetupTurnRunning(true);
      expect(status()).toBe("building");
      reportSetupTurnRunning(false);
    }
    reportAssistantUnavailable(null, () => {});
    expect(status()).toBe("building");
    reportBuildSteps(PLAN);
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id });
    reportAssistantUnavailable({ kind: "signed-out" }, () => {});
    expect(status()).toBe("building");
  });

  test("every step done, but the assistant is not: one that is gone is told of", () => {
    reportBuildSteps(PLAN);
    noteFirstTurnSent();
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id });
    const gone: AssistantUnavailable = {
      kind: "assistant-unreachable",
      message: "No answer",
    };
    reportAssistantUnavailable(gone, () => {});
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "failed",
      unavailable: gone,
    });
    // Its turn over, the preview is built without it.
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input())).toMatchObject({
      status: "building",
      unavailable: null,
    });
    // What could not be built needs it again.
    expect(
      setupModeOf(input({ updating: true, buildError: "Unexpected token" })),
    ).toMatchObject({ status: "failed", unavailable: gone });
  });

  test("after a reload, ready when every step is done, the build landed and nothing runs", () => {
    reportBuildSteps(PLAN);
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id });
    reportSetupTurnRunning(true);
    const running = setupModeOf(input({ built: true }));
    expect(running.kind === "on" && running.status).toBe("building");
    reportSetupTurnRunning(false);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "ready",
      tellReady: true,
    });
  });

  test("ready by content's word needs telling no one, and every step reads done", () => {
    reportBuildSteps(PLAN);
    const ready = setupModeOf(
      input({
        setup: setup({ firstVersion: { status: "ready", proposal: "p1" } }),
      }),
    );
    if (ready.kind !== "on") throw new Error("off");
    expect(ready.status).toBe("ready");
    expect(ready.tellReady).toBe(false);
    expect(ready.current).toBe(null);
    expect(ready.steps.every((step) => step.state === "done")).toBe(true);
  });

  test("the proposal is the setup's own when content does not name it", () => {
    expect(
      setupModeOf(
        input({
          setup: setup({
            firstVersion: { status: "building", proposal: null },
          }),
        }),
      ).kind,
    ).toBe("on");
  });

  test("a turn taken over after a reload, in the session that builds it, is the first turn", () => {
    // This tab did not send the brief: it took the turn over (`ai_watching`).
    noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
    expect(setupModeOf(input({ firstSession: S1 }))).toMatchObject({
      status: "failed",
      failure: "The model is overloaded",
    });
    // A turn in another chat is not.
    expect(setupModeOf(input({ firstSession: S2 })).kind === "on").toBe(true);
    const other = setupModeOf(input({ firstSession: S2 }));
    expect(other.kind === "on" && other.status).toBe("building");
    // Try again: the failure no longer stands while it runs.
    noteFirstTurnSent();
    const retrying = setupModeOf(input({ firstSession: S1 }));
    expect(retrying.kind === "on" && retrying.status).toBe("building");
  });

  test("a taken-over turn that ends well is ready once the build is served", () => {
    noteTurnEnded({ status: "ok" }, S1);
    const outstanding = setupModeOf(
      input({ firstSession: S1, built: true, updating: true }),
    );
    expect(outstanding.kind === "on" && outstanding.status).toBe("building");
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "ready", tellReady: true },
    );
  });

  test("follows the proposal, not the chat: New chat does not end it", () => {
    reportCodeMode({ name: "p1", displayName: "First version", on: true });
    setConversationThread({
      setup: setup(),
      segments: [{ phase: "code", sessionId: S1 }],
    });
    expect(setupModeNow().kind).toBe("on");
    // New chat, or another chat picked: the chat leaves the thread.
    setConversationThread(null);
    const after = setupModeNow();
    expect(after.kind).toBe("on");
    expect(after.kind === "on" && after.status).toBe("building");
  });

  test("New chat before the brief has gone: nothing builds it, so it stopped until the chat is back", () => {
    reportCodeMode({ name: "p1", displayName: "First version", on: true });
    setConversationThread({ setup: setup(), segments: [] });
    expect(setupModeNow()).toMatchObject({ status: "building" });
    setConversationThread(null);
    expect(setupModeNow()).toMatchObject({
      status: "failed",
      failure: BRIEF_NOT_SENT,
    });
    returnToThreadOfTab();
    expect(setupModeNow()).toMatchObject({ status: "building" });
    // Nor without code mode.
    reportCodeMode({ name: "p1", displayName: "First version", on: false });
    expect(setupModeNow()).toMatchObject({ status: "failed" });
  });

  test("code mode off as the proposal opens is on its way on, until it is refused", () => {
    reportCodeMode({ name: "p1", displayName: "First version", on: false });
    setConversationThread({ setup: setup(), segments: [] });
    expect(setupModeNow()).toMatchObject({ status: "building" });
    noteCodeModeRefused("p1");
    expect(setupModeNow()).toMatchObject({
      status: "failed",
      failure: BRIEF_NOT_SENT,
    });
  });

  describe("arriving with ?setup=", () => {
    test("is arriving until both the proposal and content's answer are known", () => {
      const arriving = { arrivingSetupId: "setup-1" };
      expect(setupModeOf(input({ ...arriving, setup: null })).kind).toBe(
        "arriving",
      );
      resetSetupTab({ located: true });
      expect(setupModeOf(input({ ...arriving, setup: null })).kind).toBe(
        "arriving",
      );
      resetSetupTab({ setupAnswered: true });
      expect(setupModeOf(input({ ...arriving })).kind).toBe("arriving");
      resetSetupTab({ located: true, setupAnswered: true });
      expect(setupModeOf(input({ ...arriving })).kind).toBe("on");
    });

    test("then the Studio as it opens without a setup, when content says there is none", () => {
      resetSetupTab({ located: true, setupAnswered: true });
      expect(
        setupModeOf(input({ arrivingSetupId: "setup-1", setup: null })).kind,
      ).toBe("off");
      expect(
        setupModeOf(
          input({
            arrivingSetupId: "setup-1",
            setup: setup({ firstVersion: null }),
          }),
        ).kind,
      ).toBe("off");
    });

    test("does not wait for ever", () => {
      resetSetupTab({ arrivalTimedOut: true });
      expect(
        setupModeOf(input({ arrivingSetupId: "setup-1", setup: null })).kind,
      ).toBe("off");
    });

    test("is never arriving without a setup in the address", () => {
      expect(setupModeOf(input({ arrivingSetupId: null })).kind).toBe("on");
    });
  });

  test("the bar never goes down, and ready always ends full", () => {
    reportBuildSteps(PLAN);
    reportBuildSteps({ done: "plan" });
    const third = setupModeOf(input());
    if (third.kind !== "on") throw new Error("off");
    expect(third.progress).toBeCloseTo(1 / 3);
    // Planned again with more steps: what was full stays full.
    reportBuildSteps({
      steps: [
        ...PLAN.steps,
        { id: "hours", doing: "Adding the opening hours", done: "Hours" },
        { id: "cakes", doing: "Writing the cakes page", done: "Cakes" },
      ],
    });
    const regrown = setupModeOf(input());
    if (regrown.kind !== "on") throw new Error("off");
    expect(regrown.progress).toBeCloseTo(1 / 3);
    expect(regrown.current).toMatchObject({ index: 1, total: 5 });
    // Ready with steps left undone: still the whole bar.
    const ready = setupModeOf(
      input({
        setup: setup({ firstVersion: { status: "ready", proposal: "p1" } }),
      }),
    );
    expect(ready.kind === "on" && ready.progress).toBe(1);
  });
});

describe("ready is said once, in the visit that found it", () => {
  const readyByContent = (card: SetupForStudio["card"]) =>
    input({
      setup: setup({
        card,
        firstVersion: { status: "ready", proposal: "p1" },
      }),
    });

  test("the tab that found it says so, before and after content is told", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "ok" }, S1);
    const found = setupModeOf(
      input({ built: true, setup: setup({ card: { closed: true } }) }),
    );
    expect(announcesReady(found)).toBe(true);
    expect(setupChromeOf(found)).toBe("ready");
    resetSetupTab({ readyHere: true });
    const told = setupModeOf(readyByContent({ closed: true }));
    expect(announcesReady(told)).toBe(true);
    expect(setupChromeOf(told)).toBe("ready");
  });

  test("on the next open it is content's word alone: an ordinary Studio", () => {
    const reloaded = setupModeOf(readyByContent({ closed: true }));
    expect(announcesReady(reloaded)).toBe(false);
    expect(setupChromeOf(reloaded)).toBe("off");
  });

  test("also when content never heard that the card was closed", () => {
    expect(setupChromeOf(setupModeOf(readyByContent({ closed: false })))).toBe(
      "off",
    );
  });
});

describe("content is told until it keeps it", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    registerSetupWriter(null);
    jest.useRealTimers();
  });

  test("an update that got no answer is told again, and then no more", async () => {
    const told: SetupUpdate[] = [];
    registerSetupWriter(async (_setupId, update) => {
      told.push(update);
      return told.length < 3
        ? null
        : setup({ firstVersion: { status: "ready", proposal: "p1" } });
    });
    noteSetupReady("setup-1");
    await jest.advanceTimersByTimeAsync(60_000);
    expect(told).toEqual([
      { firstVersion: "ready" },
      { firstVersion: "ready" },
      { firstVersion: "ready" },
    ]);
  });

  test("content that does not keep it is not asked for ever", async () => {
    const writer = jest.fn(async () => null);
    registerSetupWriter(writer);
    noteSetupReady("setup-1");
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(writer.mock.calls.length).toBeLessThanOrEqual(5);
  });
});

const says = (turnId: string, content: string): AITranscriptEntry => ({
  kind: "user",
  seq: 0,
  turnId,
  from: "person",
  messageId: null,
  content,
  authorId: null,
});
const ended = (turnId: string, reason: string): AITranscriptEntry => ({
  kind: "turn_ended",
  seq: 0,
  turnId,
  reason,
  outputTokens: null,
  elapsedMs: null,
});

/** The setup's conversation has these parts. */
function inThread(...sessionIds: string[]): void {
  setConversationThread({
    setup: setup(),
    segments: sessionIds.map((sessionId, i) => ({
      phase: i % 2 === 0 ? "code" : "content",
      sessionId,
    })),
  });
}

describe("the turn that builds it, from the transcript after a reload", () => {
  beforeEach(() => inThread(S1));

  test("ended well with a step never reported: ready once built, not building for ever", () => {
    reportBuildSteps(PLAN);
    replay([says("t1", "A bakery"), ended("t1", "done")]);
    expect(setupModeOf(input()).kind === "on").toBe(true);
    expect(setupModeOf(input())).toMatchObject({ status: "building" });
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "ready",
      tellReady: true,
    });
  });

  test("still running: nothing is known yet", () => {
    replay([says("t1", "A bakery")]);
    expect(tabNow().firstTurn).toBe(null);
  });

  test("stopped: still stopped, and Try again's turn is the one that counts after", () => {
    const stopped = [says("t1", "A bakery"), ended("t1", "cancelled")];
    replay(stopped);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "failed",
      failure: BUILD_STOPPED,
    });
    resetSetupTab();
    replay([...stopped, says("t2", CARRY_ON_BUILDING)]);
    expect(tabNow().firstTurn).toBe(null);
    replay([...stopped, says("t2", CARRY_ON_BUILDING), ended("t2", "done")]);
    expect(tabNow().firstTurn).toEqual({ status: "ok" });
  });

  test("another message's turn is not the one that builds it", () => {
    replay([
      says("t1", "A bakery"),
      ended("t1", "error"),
      says("t2", "What colours did you pick?"),
      ended("t2", "done"),
    ]);
    expect(tabNow().firstTurn).toMatchObject({ status: "failed" });
  });

  test("what this tab saw stands", () => {
    noteFirstTurnSent();
    replay([says("t1", "A bakery"), ended("t1", "cancelled")]);
    expect(tabNow().firstTurn).toBe(null);
  });
});

describe("the transcript read again, after another tab's turn", () => {
  beforeEach(() => inThread(S1));

  const stopped = [says("t1", "A bakery"), ended("t1", "error")];
  const finishedElsewhere = [
    ...stopped,
    says("t2", CARRY_ON_BUILDING),
    ended("t2", "done"),
  ];

  test("Try again pressed in another tab: not stopped here either", () => {
    replay(stopped);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "failed",
    });
    replay(finishedElsewhere);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "ready",
    });
  });

  test("also when this tab saw it stop itself", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    replay(finishedElsewhere);
    expect(tabNow().firstTurn).toEqual({ status: "ok" });
  });

  test("the same end again keeps this tab's words for it", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    replay(stopped);
    expect(tabNow().firstTurn).toEqual({
      status: "failed",
      reason: "Overloaded",
    });
  });

  test("an answer from before a turn of this tab's does not undo it", () => {
    replay(stopped);
    const asked = setupTurnsSeen();
    noteFirstTurnSent();
    noteTurnEnded({ status: "ok" }, S1);
    replay(stopped, S1, asked);
    expect(tabNow().firstTurn).toEqual({ status: "ok" });
  });
});

describe("the turn that builds it is the latest one, wherever it runs", () => {
  const built = [says("t1", "A bakery"), ended("t1", "done")];
  const failed = [says("t1", "A bakery"), ended("t1", "error")];
  const retried = says("t2", CARRY_ON_BUILDING);
  const started: Parameters<typeof noteWatchedTurn>[0] = {
    type: "ai_turn_started",
    id: "p2",
    sessionId: S1,
    authorId: "a1",
    message: [{ type: "text", text: `${CARRY_ON_BUILDING} It said: …` }],
  };
  const doAllSteps = () => {
    reportBuildSteps(PLAN);
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id });
  };
  const status = () => {
    const mode = setupModeOf(input({ built: true, firstSession: S1 }));
    return mode.kind === "on" ? mode.status : mode.kind;
  };
  beforeEach(() => {
    inThread(S1);
    doAllSteps();
  });

  test("Try again in another tab: not ready on the turn before it, and stopped when it stops", () => {
    replay(built);
    noteWatchedTurn(started, S1);
    expect(status()).toBe("building");
    noteWatchedTurn(
      {
        type: "ai_error",
        code: "internal_error",
        id: "p2",
        message: "Overloaded",
      },
      S1,
    );
    noteWatchedTurn({ type: "ai_turn_ended", id: "p2", sessionId: S1 }, S1);
    expect(status()).toBe("failed");
    // Read again, as after every turn of another tab's: the same turn.
    replay([...built, retried, ended("t2", "error")]);
    expect(setupModeOf(input({ built: true }))).toMatchObject({
      status: "failed",
      failure: "Overloaded",
    });
  });

  test("Try again in another tab, seen only in the transcript: it has to end well", () => {
    replay(built);
    replay([...built, retried]);
    // Content has not said whether it still runs, then that it does.
    expect(status()).toBe("building");
    reportWatched({ sessionId: S1, running: true });
    expect(status()).toBe("building");
    noteWatchedTurn({ type: "ai_turn_ended", id: "p2", sessionId: S1 }, S1);
    replay([...built, retried, ended("t2", "cancelled")]);
    expect(status()).toBe("failed");
  });

  test("a turn runs in another tab, and what it is has not been read: not ready before it ends", () => {
    replay(built);
    reportWatched({ sessionId: S1, running: true });
    expect(status()).toBe("building");
  });

  test("a turn with no end in the log, when nobody is at work: stopped, with every step reported too", () => {
    replay([says("t1", "A bakery")]);
    expect(status()).toBe("building");
    const asked = setupTurnsSeen();
    reportWatched({ sessionId: S1, running: false });
    // Asked for before content said so, it may lack an end that came since.
    replay([says("t1", "A bakery")], S1, asked);
    expect(status()).toBe("building");
    replay([says("t1", "A bakery")]);
    expect(status()).toBe("failed");
    // The log's own word for it counts over that.
    replay(built);
    expect(status()).toBe("ready");
  });

  test("a turn with no end in the log, and a later message: it is over", () => {
    replay([says("t1", "A bakery"), says("t2", "Hello?"), ended("t2", "done")]);
    expect(status()).toBe("failed");
  });

  test.each(["error", "cancelled"])(
    "every step reported and then %s: stopped, live and after a reload",
    (reason) => {
      noteFirstTurnSent();
      noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
      expect(status()).toBe("failed");
      resetSetupTab();
      doAllSteps();
      replay([says("t1", "A bakery"), ended("t1", reason)]);
      expect(status()).toBe("failed");
    },
  );

  test("an older transcript that comes late does not take a newer one back", () => {
    const asked = setupTurnsSeen();
    replay([...failed, retried, ended("t2", "done")], S1, asked);
    replay(failed, S1, asked);
    expect(tabNow().firstTurn).toEqual({ status: "ok" });
    // Nor one from while the retry ran.
    replay([...failed, retried], S1, asked);
    expect(tabNow().firstTurn).toEqual({ status: "ok" });
  });

  test("Try again here that content never took: the turn before it does not count for it", () => {
    replay(built);
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Someone else is asking" }, S1);
    replay(built);
    expect(status()).toBe("failed");
  });

  describe("its end went by while the connection was down", () => {
    beforeEach(() => {
      noteFirstTurnSent();
      noteTurnEndMissed(S1);
    });

    test("is taken from the transcript", () => {
      expect(setupTurnOpen(S1)).toBe(true);
      replay(built);
      expect(setupTurnOpen(S1)).toBe(false);
      settleMissedEnd(S1);
      expect(status()).toBe("ready");
    });

    test("one that failed: stopped, with the log's words", () => {
      replay(failed);
      expect(status()).toBe("failed");
    });

    test("not in the transcript: open until it is given up on, then stopped", () => {
      replay([]);
      expect(setupTurnOpen(S1)).toBe(true);
      expect(status()).toBe("building");
      settleMissedEnd(S1);
      expect(status()).toBe("failed");
      // It was on its way after all.
      replay(built);
      expect(status()).toBe("ready");
    });
  });

  describe("asked for in the person's own words, after it stopped", () => {
    const mine = says("t2", "Do the opening hours too");
    const done = (id: string): AITranscriptEntry => ({
      kind: "tool_call",
      seq: 0,
      turnId: "t2",
      iteration: 1,
      toolCallId: "c1",
      name: "report_build_steps",
      arguments: { done: id },
    });
    const stopHalfway = () => {
      resetSetupTab();
      reportBuildSteps(PLAN);
      reportBuildSteps({ done: "plan" });
      noteFirstTurnSent();
      noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    };

    test("the turn that does the steps left makes it ready, once it ends well", () => {
      stopHalfway();
      reportBuildSteps({ done: "hero" }, S1);
      reportBuildSteps({ done: "menu" }, S1);
      expect(status()).toBe("building");
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("ready");
    });

    test("not from another chat, whatever it reports, and however it ends", () => {
      stopHalfway();
      expect(reportBuildSteps({ done: "hero" }, S3)).toMatchObject({
        success: false,
      });
      expect(reportBuildSteps(PLAN, S3)).toMatchObject({ success: false });
      noteTurnEnded({ status: "ok" }, S3);
      expect(setupModeOf(input({ built: true }))).toMatchObject({
        status: "failed",
        failure: "Overloaded",
        steps: [{ state: "done" }, { state: "doing" }, { state: "todo" }],
      });
      // Tried again: a turn that ends in another chat is not the one asked for.
      noteFirstTurnSent();
      noteTurnEnded({ status: "ok" }, S3);
      expect(status()).toBe("building");
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("ready");
    });

    test("not when it is stopped after the last step", () => {
      stopHalfway();
      reportBuildSteps({ done: "hero" }, S1);
      reportBuildSteps({ done: "menu" }, S1);
      noteTurnEnded({ status: "failed", reason: BUILD_STOPPED }, S1);
      expect(status()).toBe("failed");
    });

    test("nor when steps are left, and it says so", () => {
      stopHalfway();
      reportBuildSteps({ done: "hero" }, S1);
      noteTurnEnded({ status: "ok" }, S1);
      expect(setupModeOf(input({ built: true }))).toMatchObject({
        status: "failed",
        failure: BUILD_INCOMPLETE,
        steps: [{ state: "done" }, { state: "done" }, { state: "doing" }],
      });
    });

    const edit: AITranscriptEntry = {
      kind: "tool_call",
      seq: 0,
      turnId: "t2",
      iteration: 1,
      toolCallId: "c2",
      name: "edit_file",
      arguments: { path: "/src/a.tsx" },
    };
    const look: AITranscriptEntry = { ...edit, name: "read_file" };

    test("every step reported and then a failure: a turn that only changes code finishes it", () => {
      const allReported = () => {
        resetSetupTab();
        doAllSteps();
        noteFirstTurnSent();
        noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
      };
      allReported();
      // A look at the site is not work on it, nor is another chat's edit.
      noteBuildCall("read_file", { path: "/src/a.tsx" }, S1);
      noteBuildCall("edit_file", { path: "/src/a.tsx" }, "another-chat");
      expect(status()).toBe("failed");
      noteBuildCall("edit_file", { path: "/src/a.tsx" }, S1);
      expect(status()).toBe("building");
      noteTurnEnded({ status: "failed", reason: BUILD_STOPPED }, S1);
      expect(status()).toBe("failed");
      noteBuildCall("edit_file", { path: "/src/a.tsx" }, S1);
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("ready");

      const read = (call: AITranscriptEntry, reason: string) => {
        resetSetupTab();
        doAllSteps();
        replay([...failed, mine, call, ended("t2", reason)]);
        return status();
      };
      expect(read(edit, "done")).toBe("ready");
      expect(read(edit, "cancelled")).toBe("failed");
      expect(read(look, "done")).toBe("failed");
    });

    test("code changed with steps left: still stopped", () => {
      stopHalfway();
      noteBuildCall("edit_file", { path: "/src/a.tsx" }, S1);
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("failed");
    });

    describe("after a turn that went well, whose code could not be built", () => {
      const wentWell = () => {
        resetSetupTab();
        doAllSteps();
        noteFirstTurnSent();
        noteTurnEnded({ status: "ok" }, S1);
      };
      const editNow = () =>
        noteBuildCall("edit_file", { path: "/src/a.tsx" }, S1);

      test("a fix is a turn that builds it: how it ends decides", () => {
        wentWell();
        editNow();
        expect(status()).toBe("building");
        noteTurnEnded({ status: "failed", reason: BUILD_STOPPED }, S1);
        expect(status()).toBe("failed");
        editNow();
        noteTurnEnded({ status: "ok" }, S1);
        expect(status()).toBe("ready");
      });

      test("the same from the transcript", () => {
        const read = (reason: string) => {
          resetSetupTab();
          replay([...built, mine, edit, ended("t2", reason)]);
          return status();
        };
        expect(read("cancelled")).toBe("failed");
        expect(read("done")).toBe("ready");
      });

      test("once it is ready, code changed is not a part of it", () => {
        const done = [{ state: "done" }, { state: "done" }, { state: "done" }];
        wentWell();
        noteSetupReady("setup-1");
        editNow();
        noteTurnEnded({ status: "failed", reason: BUILD_STOPPED }, S1);
        expect(setupModeOf(input({ built: true }))).toMatchObject({
          status: "ready",
          steps: done,
        });
        // And on the next open, with nothing but what content has.
        const ready = setup({
          firstVersion: { status: "ready", proposal: "p1" },
        });
        setConversationThread({
          setup: ready,
          segments: [{ phase: "code", sessionId: S1 }],
        });
        resetSetupTab();
        reportBuildSteps(PLAN);
        replay([...built, mine, edit, ended("t2", "cancelled")]);
        expect(setupModeOf(input({ setup: ready, built: true }))).toMatchObject(
          { status: "ready", steps: done },
        );
      });
    });

    test("a fix to a build that was done needs no steps it left out", () => {
      const fix = [mine, done("hero"), ended("t2", "done")];
      const halfReported = () => {
        resetSetupTab();
        reportBuildSteps(PLAN);
      };
      halfReported();
      noteFirstTurnSent();
      noteTurnEnded({ status: "ok" }, S1);
      reportBuildSteps({ done: "hero" }, S1);
      expect(status()).toBe("building");
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("ready");
      halfReported();
      replay([...built, ...fix]);
      expect(status()).toBe("ready");
      // In a later part, read before the one it fixes.
      inThread(S1, S2, S3);
      halfReported();
      replay([says("t5", "Hello again"), ended("t5", "done"), ...fix], S3);
      expect(status()).toBe("failed");
      replay(built, S1);
      expect(status()).toBe("ready");
    });

    test("a turn that only answers a question changes nothing", () => {
      stopHalfway();
      noteTurnEnded({ status: "ok" }, S1);
      expect(status()).toBe("failed");
    });

    test("the same from the transcript, and from another tab", () => {
      replay([...failed, mine, done("menu"), ended("t2", "done")]);
      expect(status()).toBe("ready");
      resetSetupTab();
      doAllSteps();
      replay([...failed, mine, done("menu"), ended("t2", "cancelled")]);
      expect(status()).toBe("failed");
      resetSetupTab();
      doAllSteps();
      replay(failed);
      const reports: Parameters<typeof noteWatchedTurn>[0] = {
        type: "ai_tool_activity",
        id: "p2",
        toolCallId: "c1",
        name: "report_build_steps",
        status: "pending",
      };
      noteWatchedTurn(reports, S1);
      expect(status()).toBe("building");
      noteWatchedTurn(
        { type: "ai_response", id: "p2", sessionId: S1, response: "Done" },
        S1,
      );
      expect(status()).toBe("ready");
    });
  });

  describe("not ready before the whole conversation is read", () => {
    const stoppedRetry = [
      says("t5", "Hello again"),
      ended("t5", "done"),
      retried,
      ended("t2", "cancelled"),
    ];
    const talk = [says("t3", "When are we open?"), ended("t3", "done")];
    const now = () => {
      const mode = setupModeNow();
      return mode.kind === "on" ? mode.status : mode.kind;
    };
    beforeEach(() => {
      reportCodeMode({ name: "p1", displayName: "P", on: true });
      reportProposalFacts(
        new Map([["p1", { built: true, published: false }]]),
        { url: null, domainsUrl: null },
      );
      inThread(S1, S2, S3);
    });
    afterEach(() =>
      reportProposalFacts(new Map(), { url: null, domainsUrl: null }),
    );

    test("a retry that was stopped, in a part read after the turn that went well", () => {
      expect(now()).toBe("building");
      replay(built, S1);
      expect(now()).toBe("building");
      replay(talk, S2);
      expect(now()).toBe("building");
      replay(stoppedRetry, S3);
      expect(now()).toBe("failed");
    });

    test("and in a part read before it", () => {
      replay(stoppedRetry, S3);
      expect(now()).toBe("failed");
      replay(talk, S2);
      replay(built, S1);
      expect(now()).toBe("failed");
    });

    test("ready once the last part is read, with nothing later in it", () => {
      replay(built, S1);
      replay(talk, S3);
      expect(now()).toBe("building");
      replay(talk, S2);
      expect(now()).toBe("ready");
    });

    test("content with no transcripts: by its steps, once it has said so for every part", () => {
      const none = (sessionId: string) =>
        replaySetupSession(sessionId, null, setupTurnsSeen());
      none(S1);
      none(S2);
      expect(now()).toBe("building");
      none(S3);
      expect(now()).toBe("ready");
    });

    describe("a transcript that is not all of it", () => {
      const incomplete = (
        entries: AITranscriptEntry[],
        sessionId = S1,
        times = RETRY_ATTEMPTS,
      ) => {
        for (let i = 0; i < times; i++) {
          replaySetupSession(
            sessionId,
            { complete: false, entries: log(entries) },
            setupTurnsSeen(),
          );
        }
      };
      const report = (args: unknown): AITranscriptEntry => ({
        kind: "tool_call",
        seq: 0,
        turnId: "t1",
        iteration: 1,
        toolCallId: "c1",
        name: "report_build_steps",
        arguments: args,
      });

      test("a later question is not taken for the brief", () => {
        inThread(S1);
        resetSetupTab();
        incomplete([report(PLAN), ...talk]);
        expect(now()).toBe("building");
        reportWatched({ sessionId: S1, running: true });
        expect(now()).toBe("building");
        // Nobody is at work on the steps left: Try again, not for ever.
        reportWatched({ sessionId: S1, running: false });
        expect(setupModeNow()).toMatchObject({
          status: "failed",
          failure: BUILD_INCOMPLETE,
        });
        // One that is answered here says nothing of the build either.
        noteTurnEnded({ status: "ok" }, S1);
        expect(now()).toBe("failed");
      });

      test("ready by its steps", () => {
        inThread(S1);
        resetSetupTab();
        incomplete([
          report(PLAN),
          ...PLAN.steps.map((step) => report({ done: step.id })),
          ...talk,
        ]);
        expect(now()).toBe("ready");
      });

      test("in a later part, it is asked for again, and then the steps say", () => {
        inThread(S1, S2);
        resetSetupTab();
        replay(built, S1);
        incomplete(talk, S2, RETRY_ATTEMPTS - 1);
        expect(setupSessionRead(S2)).toBe(false);
        expect(now()).toBe("building");
        // What was missing came: a retry that was stopped.
        replay([retried, ended("t2", "cancelled")], S2);
        expect(now()).toBe("failed");

        resetSetupTab();
        replay(built, S1);
        incomplete(talk, S2);
        expect(now()).toBe("failed");
        resetSetupTab();
        doAllSteps();
        replay(built, S1);
        incomplete(talk, S2);
        expect(now()).toBe("ready");
      });
    });

    test("a turn this tab saw to its end needs no other part", () => {
      noteFirstTurnSent();
      noteTurnEnded({ status: "ok" }, S3);
      expect(now()).toBe("ready");
      // Nor does one from an earlier part, read now, take its place.
      resetSetupTab();
      noteFirstTurnSent();
      noteTurnEnded({ status: "failed", reason: "Overloaded" }, S3);
      replay(built, S1);
      expect(now()).toBe("failed");
    });
  });

  describe("in a later part of the conversation", () => {
    const later = [says("t5", "Hello again"), ended("t5", "done")];
    beforeEach(() => inThread(S1, S2, S3));

    test("Try again's end there is the one that counts, whichever is read first", () => {
      replay([...later, retried, ended("t2", "done")], S3);
      replay(failed, S1);
      expect(status()).toBe("ready");
      resetSetupTab();
      replay(failed, S1);
      expect(status()).toBe("failed");
      replay([...later, retried, ended("t2", "done")], S3);
      expect(status()).toBe("ready");
    });

    test("reloaded while it runs: how it ends live counts", () => {
      replay(failed, S1);
      replay([...later, retried], S3);
      expect(status()).toBe("building");
      noteTurnEnded({ status: "ok" }, S3);
      expect(status()).toBe("ready");
    });

    test("also when it ended before its transcript came", () => {
      replay(failed, S1);
      const asked = setupTurnsSeen();
      noteTurnEnded({ status: "ok" }, S3);
      replay([...later, retried], S3, asked);
      expect(status()).toBe("ready");
    });

    test("another message there is not it", () => {
      replay(failed, S1);
      replay(later, S3);
      expect(status()).toBe("failed");
    });

    test("one asked for in the person's own words that finishes the steps is it, once it ends well", () => {
      const asked = (reason: "done" | "error"): AITranscriptEntry[] => [
        ...later,
        says("t6", "Please finish the site"),
        {
          kind: "tool_call",
          seq: 0,
          turnId: "t6",
          iteration: 1,
          toolCallId: "c6",
          name: "report_build_steps",
          arguments: { done: PLAN.steps.at(-1)?.id },
        },
        ended("t6", reason),
      ];
      const planned: AITranscriptEntry[] = [
        says("t1", "A bakery"),
        ...[
          PLAN,
          ...PLAN.steps.slice(0, -1).map(({ id }) => ({ done: id })),
        ].map(
          (args, i): AITranscriptEntry => ({
            kind: "tool_call",
            seq: 0,
            turnId: "t1",
            iteration: 1,
            toolCallId: `p${i}`,
            name: "report_build_steps",
            arguments: args,
          }),
        ),
        ended("t1", "error"),
      ];
      replay(planned, S1);
      replay(asked("error"), S3);
      expect(status()).toBe("failed");
      resetSetupTab();
      replay(planned, S1);
      expect(status()).toBe("failed");
      replay(asked("done"), S3);
      expect(status()).toBe("ready");
    });

    test("the steps it did are the build's too", () => {
      resetSetupTab();
      const call = (args: unknown): AITranscriptEntry => ({
        kind: "tool_call",
        seq: 0,
        turnId: "t",
        iteration: 1,
        toolCallId: "c",
        name: "report_build_steps",
        arguments: args,
      });
      replay([call({ done: "plan" })], S3);
      replay([call(PLAN)], S1);
      expect(tabNow().build.finished.has("plan")).toBe(true);
    });
  });
});

describe("what the assistant made could not be built", () => {
  const failed = {
    built: true,
    updating: true,
    buildError: "Unexpected token",
  };

  test("is stopped once its turn is over, with the builder's error", () => {
    noteFirstTurnSent();
    expect(setupModeOf(input(failed))).toMatchObject({
      status: "building",
      buildError: null,
    });
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input(failed))).toMatchObject({
      status: "failed",
      failure: BUILD_FAILED,
      buildError: "Unexpected token",
    });
  });

  test("not while a turn runs, which may be fixing it", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "ok" }, S1);
    reportSetupTurnRunning(true);
    expect(setupModeOf(input(failed))).toMatchObject({ status: "building" });
  });

  test("a turn that failed as well: the builder's error is kept beside it", () => {
    noteFirstTurnSent();
    expect(setupModeOf(input(failed))).toMatchObject({ previewError: null });
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    expect(setupModeOf(input(failed))).toMatchObject({
      failure: "Overloaded",
      previewError: "Unexpected token",
    });
    // The assistant is at work on it again.
    noteFirstTurnSent();
    expect(setupModeOf(input(failed))).toMatchObject({ previewError: null });
  });

  test("a turn that failed is that, whatever the build says", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    expect(setupModeOf(input(failed))).toMatchObject({
      status: "failed",
      failure: "Overloaded",
      buildError: null,
    });
  });
});

describe("waiting for the setup's chat to try again", () => {
  beforeEach(() => {
    reportCodeMode({ name: "p1", displayName: "First version", on: true });
    setConversationThread({
      setup: setup(),
      segments: [{ phase: "code", sessionId: S1 }],
    });
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
    reportChatPhase(null);
  });

  test("is over at once when the person leaves the proposal meanwhile", async () => {
    const waited = whenSetupChat("setup-1", 60_000);
    reportCodeMode(null);
    await expect(waited).resolves.toBe("over");
  });

  test("ends as not there in time, while it is still stopped", async () => {
    await expect(whenSetupChat("setup-1", 1)).resolves.toBe("coming");
  });
});

describe("going on without the setup, where it stopped", () => {
  const stop = () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, S1);
  };

  test("is an ordinary Studio at once, that announces nothing", () => {
    reportBuildSteps(PLAN);
    reportBuildSteps({ done: "plan" });
    stop();
    expect(setupChromeOf(setupModeOf(input()))).not.toBe("off");
    leaveSetup("setup-1");
    const left = setupModeOf(input({ built: true }));
    expect(setupChromeOf(left)).toBe("off");
    expect(announcesReady(left)).toBe(false);
    expect(firstVersionBuilding(left)).toBe(false);
    expect(left).toMatchObject({ tellReady: false, tellOver: true });
    // And does not claim what was not built.
    expect(left.kind === "on" && left.steps.map((step) => step.state)).toEqual([
      "done",
      "todo",
      "todo",
    ]);
  });

  test("a turn that ends well later does not bring it back", () => {
    stop();
    leaveSetup("setup-1");
    noteTurnEnded({ status: "ok" }, S1);
    expect(
      setupChromeOf(setupModeOf(input({ built: true, firstSession: S1 }))),
    ).toBe("off");
  });

  test("holds on the next open while content still says building, which is told then", () => {
    const next = setupModeOf(input({ leftBefore: true }));
    expect(setupChromeOf(next)).toBe("off");
    expect(next).toMatchObject({ tellOver: true });
    const told = setupModeOf(
      input({
        leftBefore: true,
        setup: setup({ firstVersion: { status: "ready", proposal: "p1" } }),
      }),
    );
    expect(told).toMatchObject({ tellOver: false });
  });

  test("another setup is not over by it", () => {
    leaveSetup("setup-0");
    expect(setupModeOf(input())).toMatchObject({
      status: "building",
      cardOpen: true,
    });
  });
});

test("a turn in another chat is not the assistant working on it", () => {
  reportCodeMode({ name: "p1", displayName: "First version", on: true });
  const thread: ConversationThread = {
    setup: setup(),
    segments: [{ phase: "code", sessionId: S1 }],
  };
  setConversationThread(thread);
  noteFirstTurnSent();
  noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
  const carryingOn = () => {
    const mode = setupModeNow();
    return mode.kind === "on" && mode.carryingOn;
  };
  reportSetupTurnRunning(true, S1);
  expect(carryingOn()).toBe(true);
  reportSetupTurnRunning(true, S2);
  expect(carryingOn()).toBe(false);
  // New chat, which has no session until its first message is sent.
  setConversationThread(null);
  reportSetupTurnRunning(true, null);
  expect(carryingOn()).toBe(false);
  reportSetupTurnRunning(false, null);
  // The same for one that another tab runs.
  reportWatched({ sessionId: S2, running: true });
  expect(carryingOn()).toBe(false);
  setConversationThread(thread);
  reportWatched({ sessionId: S1, running: true });
  expect(carryingOn()).toBe(true);
});
