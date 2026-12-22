import {
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "./conversationThread";
import { reportCodeMode } from "../proposals/codeMode";
import {
  firstVersionBuilding,
  firstVersionUnfinished,
  noteFirstTurnSent,
  noteTurnEnded,
  noteTurnEndedBefore,
  reportAssistantUnavailable,
  reportBuildSteps,
  reportSetupTurnRunning,
  resetSetupTab,
  setupModeNow,
  setupModeOf,
  setupTabState,
  type SetupModeInput,
  type SetupTabState,
} from "./setupMode";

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

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  resetSetupTab();
  resetConversationThreads();
  reportCodeMode(null);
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

  test("a failure is made good by a later turn in the session that builds it", () => {
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "The model is overloaded" }, S1);
    // Asked in the person's own words, not with Try again.
    reportSetupTurnRunning(true);
    expect(setupModeOf(input({ firstSession: S1 }))).toMatchObject({
      status: "failed",
      carryingOn: true,
    });
    reportSetupTurnRunning(false);
    noteTurnEnded({ status: "ok" }, S2);
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "failed", carryingOn: false },
    );
    noteTurnEnded({ status: "ok" }, S1);
    expect(setupModeOf(input({ firstSession: S1, built: true }))).toMatchObject(
      { status: "ready", tellReady: true },
    );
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
    reportAssistantUnavailable({ kind: "no-model" }, () => {});
    expect(status()).toBe("failed");
    // A turn that runs has a model.
    reportSetupTurnRunning(true);
    expect(status()).toBe("building");
    reportSetupTurnRunning(false);
    reportAssistantUnavailable(null, () => {});
    expect(status()).toBe("building");
    reportBuildSteps(PLAN);
    for (const step of PLAN.steps) reportBuildSteps({ done: step.id });
    reportAssistantUnavailable({ kind: "signed-out" }, () => {});
    expect(status()).toBe("building");
  });

  test("how the turn ended before a reload counts, unless this tab knows better", () => {
    noteTurnEndedBefore({ status: "failed", reason: "Interrupted" }, S1);
    expect(setupModeOf(input({ firstSession: S1 }))).toMatchObject({
      status: "failed",
      failure: "Interrupted",
    });
    resetSetupTab();
    noteFirstTurnSent();
    noteTurnEndedBefore({ status: "failed", reason: "Interrupted" }, S1);
    const asked = setupModeOf(input({ firstSession: S1 }));
    expect(asked.kind === "on" && asked.status).toBe("building");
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
    setConversationThread({ setup: setup(), segments: [] });
    expect(setupModeNow().kind).toBe("on");
    // New chat, or another chat picked: the chat leaves the thread.
    setConversationThread(null);
    const after = setupModeNow();
    expect(after.kind).toBe("on");
    expect(after.kind === "on" && after.status).toBe("building");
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
