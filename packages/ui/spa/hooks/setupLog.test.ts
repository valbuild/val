import type { TurnSnapshot } from "./transcriptMessages";
import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { reportCodeMode } from "../proposals/codeMode";
import {
  resetProposalBuild,
  setProposalBuildState,
} from "../proposals/proposalBuildStore";
import {
  resetConversationThreads,
  setConversationThread,
  type ConversationThread,
  type SetupForStudio,
} from "./conversationThread";
import {
  EMPTY_LOG,
  linesOf,
  logged,
  noteSetupEvent,
  noteSetupMessage,
  previewBuildNow,
  replaySetup,
  replaySetupSnapshot,
  setupTakeover,
  resetSetupLog,
  setupBarNow,
  setupLogEntriesNow,
  windowLines,
  type SetupLogEvent,
  type SetupWindowInput,
} from "./setupLog";
import {
  reportBuildSteps,
  resetSetupTab,
  setupTabState,
  setupTurnsSeen,
  type SetupTranscript,
} from "./setupMode";
import type { AIServerMessage } from "./useAIWebSocket";

/**
 * The window's log, through what the Studio calls: the socket's messages
 * (`noteSetupMessage`), the answers to this tab's own calls
 * (`noteSetupEvent`), and the transcript after a reload (`replaySetup`).
 */
const SESSION = "11111111-1111-4111-8111-111111111111";
const PLAN = {
  steps: [
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
  ],
};

function thread(segments: ConversationThread["segments"]): ConversationThread {
  const setup: SetupForStudio = {
    id: "setup-1",
    brief: "A site for my bakery in Bergen",
    picture: null,
    summary: "",
    features: [],
    progress: [],
    proposal: { name: "p1", status: "building", reason: null, removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: "p1" },
  };
  return { setup, segments };
}

beforeEach(() => {
  resetSetupTab();
  resetSetupLog();
  resetProposalBuild();
  resetConversationThreads();
  reportCodeMode({ name: "p1", displayName: "First version", on: true });
  setConversationThread(thread([{ phase: "code", sessionId: SESSION }]));
});
afterEach(() => reportCodeMode(null));

const say = (chunk: string) =>
  noteSetupMessage({ type: "ai_streaming", id: "t", chunk }, SESSION);
const writing = (toolCallId: string, name: string, path?: string) =>
  noteSetupMessage(
    {
      type: "ai_tool_call_progress",
      id: "t",
      toolCallId,
      name,
      status: "writing",
      ...(path !== undefined ? { arguments: { path } } : {}),
    },
    SESSION,
  );
const call = (toolCallId: string, name: string, args: unknown) => {
  noteSetupMessage(
    { type: "ai_tool_call", id: "t", toolCallId, name, arguments: args },
    SESSION,
  );
  // As the tool itself does when it runs.
  if (name === "report_build_steps") reportBuildSteps(args);
};
const answered = (id: string, ok = true) =>
  noteSetupEvent({ type: "call-ended", id, ok }, SESSION);

const texts = () =>
  linesOf(setupLogEntriesNow()).map((line) =>
    line.state === "done" ? line.text : `${line.state}: ${line.text}`,
  );

/** A turn as it goes: read, plan, say, write, finish, write more. */
function aTurn(): void {
  call("c1", "get_all_schema", {});
  answered("c1");
  for (const [id, path] of [
    ["c2", "/src/routes/index.tsx"],
    ["c3", "/src/components/Hero.tsx"],
    ["c4", "/src/styles.css"],
  ]) {
    call(id, "read_file", { path });
    answered(id);
  }
  call("c5", "report_build_steps", PLAN);
  answered("c5");
  say("I'll start with ");
  say("the front page. It needs a new hero.");
  writing("c6", "write_files");
  writing("c6", "write_files", "/src/components/Hero.tsx");
  call("c6", "write_files", { files: [{ path: "/src/components/Hero.tsx" }] });
  answered("c6");
  call("c7", "typecheck", {});
  answered("c7", false);
  call("c8", "typecheck", {});
  answered("c8");
  call("c9", "report_build_steps", { done: "hero" });
  answered("c9");
  writing("c10", "edit_file", "/src/routes/menu.tsx");
}
const A_TURN = [
  "Read 3 files",
  "Planned 2 steps",
  "said: I'll start with the front page.",
  "Wrote the Hero section",
  "Checked the work",
  "Finished: Hero",
  "running: Writing the Menu page",
];

/** The same turn, as content's transcript has it. */
const whole = (entries: AITranscriptEntry[]): SetupTranscript => ({
  complete: true,
  entries,
});

function transcriptOfATurn(): AITranscriptEntry[] {
  let seq = 0;
  const at = () => ({ seq: ++seq, turnId: "turn-1" });
  const tool = (
    toolCallId: string,
    name: string,
    args: unknown,
    isError = false,
  ): AITranscriptEntry[] => [
    {
      ...at(),
      kind: "tool_call",
      iteration: 1,
      toolCallId,
      name,
      arguments: args,
    },
    {
      ...at(),
      kind: "tool_result",
      iteration: 1,
      toolCallId,
      name,
      isError,
      output: "",
      truncated: false,
    },
  ];
  return [
    {
      ...at(),
      kind: "user",
      from: "person",
      messageId: null,
      content: "A site for my bakery",
      authorId: null,
    },
    { ...at(), kind: "thinking", iteration: 1, text: "Let me see." },
    ...tool("c1", "get_all_schema", {}),
    ...tool("c2", "read_file", { path: "/src/routes/index.tsx" }),
    ...tool("c3", "read_file", { path: "/src/components/Hero.tsx" }),
    ...tool("c4", "read_file", { path: "/src/styles.css" }),
    ...tool("c5", "report_build_steps", PLAN),
    {
      ...at(),
      kind: "text",
      iteration: 2,
      text: "I'll start with the front page. It needs a new hero.",
      partial: false,
    },
    ...tool("c6", "write_files", {
      files: [{ path: "/src/components/Hero.tsx" }],
    }),
    ...tool("c7", "typecheck", {}, true),
    ...tool("c8", "typecheck", {}),
    ...tool("c9", "report_build_steps", { done: "hero" }),
  ];
}

test("a turn, one line per thing", () => {
  aTurn();
  expect(texts()).toEqual(A_TURN);
});

test("the same after a reload, and the bar where it was", () => {
  aTurn();
  const bar = setupBarNow().all;
  // The page is loaded again: nothing is known, and the chat is read.
  resetSetupTab();
  resetSetupLog();
  replaySetup(SESSION, whole(transcriptOfATurn()), setupTurnsSeen());
  expect(texts()).toEqual(A_TURN.slice(0, -1));
  expect(setupBarNow().all).toBeCloseTo(bar);
  // And goes on from there with what arrives.
  writing("c10", "edit_file", "/src/routes/menu.tsx");
  expect(texts()).toEqual(A_TURN);
});

test("read again while it is shown, it adds nothing twice and loses nothing", () => {
  aTurn();
  const bar = setupBarNow().all;
  replaySetup(SESSION, whole(transcriptOfATurn()), setupTurnsSeen());
  expect(texts()).toEqual(A_TURN);
  expect(setupBarNow().all).toBeCloseTo(bar);
  // From a transcript that is behind, as well.
  replaySetup(
    SESSION,
    whole(transcriptOfATurn().slice(0, 6)),
    setupTurnsSeen(),
  );
  expect(texts()).toEqual(A_TURN);
});

test("taken over while it writes: the sentence is whole, not from where the reload was", () => {
  const snapshot: TurnSnapshot = {
    turnId: "turn-1",
    afterSeq: 6,
    entries: [],
    streaming: { text: "Now I add the me", thinking: "" },
  };
  const entries = transcriptOfATurn().slice(0, 6);
  replaySetup(SESSION, whole(entries), setupTurnsSeen(), snapshot);
  say("nu page. Then");
  expect(texts().at(-1)).toBe("said: Now I add the menu page.");
  // The connection came back with some of it here already.
  resetSetupLog();
  replaySetup(SESSION, whole(entries), setupTurnsSeen());
  say("Now I add");
  replaySetup(SESSION, whole(entries), setupTurnsSeen(), snapshot);
  say("nu page. Then");
  expect(texts().at(-1)).toBe("said: Now I add the menu page.");
});

test("taken over, with a transcript read later than the snapshot: up to the snapshot, and what comes then once", () => {
  const all = transcriptOfATurn();
  const written = all.findIndex((entry) => entry.kind === "text");
  const snapshot: TurnSnapshot = {
    turnId: "turn-1",
    afterSeq: written,
    entries: [],
    streaming: { text: "I'll start with the fr", thinking: "" },
  };
  // Read meanwhile, by itself, and further on: the text is whole there.
  replaySetup(SESSION, whole(all), setupTurnsSeen());
  resetSetupLog();
  replaySetup(
    SESSION,
    whole(all.slice(0, written)),
    setupTurnsSeen(),
    snapshot,
  );
  expect(texts()).toEqual(["Read 3 files", "Planned 2 steps"]);
  // And read again before what was held is played.
  replaySetup(SESSION, whole(all), setupTurnsSeen());
  say("ont page. It needs a new hero.");
  writing("c6", "write_files", "/src/components/Hero.tsx");
  call("c6", "write_files", { files: [{ path: "/src/components/Hero.tsx" }] });
  answered("c6");
  expect(texts()).toEqual(A_TURN.slice(0, -1));
});

test("read again while it works: what it wrote before is a line of its own", () => {
  replaySetup(
    SESSION,
    whole([
      {
        kind: "text",
        seq: 1,
        turnId: "turn-1",
        iteration: 1,
        text: "Looking at the front page",
        partial: false,
      },
    ]),
    setupTurnsSeen(),
  );
  say("It needs a hero. Then");
  expect(texts()).toEqual([
    "said: Looking at the front page",
    "said: It needs a hero.",
  ]);
});

test("taken over, and the transcript cannot be read: what the snapshot has", () => {
  const read = transcriptOfATurn().slice(0, 6);
  const rest = transcriptOfATurn().slice(6);
  const snapshot: TurnSnapshot = {
    turnId: "turn-1",
    afterSeq: 6,
    entries: rest.map(({ seq: _seq, ...entry }) => entry),
    streaming: { text: "Now I add the me", thinking: "" },
  };
  replaySetup(SESSION, whole(read), setupTurnsSeen());
  replaySetupSnapshot(SESSION, snapshot);
  say("nu page. Then");
  expect(texts()).toEqual([
    ...A_TURN.slice(0, -1),
    "said: Now I add the menu page.",
  ]);
  expect(setupTabState().build.finished.has("hero")).toBe(true);
  // Another chat's says nothing of the first version.
  resetSetupLog();
  replaySetupSnapshot("22222222-2222-4222-8222-222222222222", snapshot);
  expect(texts()).toEqual([]);
});

test("taken over, and the transcript comes after the turn went on: nothing written since is lost", () => {
  const entries = transcriptOfATurn().slice(0, 6);
  const snapshot: TurnSnapshot = {
    turnId: "turn-1",
    afterSeq: 6,
    entries: [],
    streaming: { text: "Now I add the me", thinking: "" },
  };
  for (const late of [whole(entries), null]) {
    resetSetupLog();
    const takeover = setupTakeover(SESSION, snapshot, true);
    takeover.goOn();
    say("nu page");
    takeover.read(late, setupTurnsSeen());
    say(" and its prices. Then");
    expect(texts().at(-1)).toBe(
      "said: Now I add the menu page and its prices.",
    );
  }
  // In time, it goes on from the snapshot, and only once.
  resetSetupLog();
  const takeover = setupTakeover(SESSION, snapshot, true);
  takeover.read(whole(entries), setupTurnsSeen());
  takeover.goOn();
  say("nu page. Then");
  expect(texts().at(-1)).toBe("said: Now I add the menu page.");
});

test("taken over, and the snapshot comes after the turn went on: nothing written since is lost", () => {
  const entries = transcriptOfATurn().slice(0, 6);
  const snapshot: TurnSnapshot = {
    turnId: "turn-1",
    afterSeq: 6,
    entries: [],
    streaming: { text: "Now I", thinking: "" },
  };
  for (const read of [whole(entries), null]) {
    resetSetupLog();
    say("Now I add the menu");
    const takeover = setupTakeover(SESSION, snapshot, false);
    takeover.read(read, setupTurnsSeen());
    takeover.goOn();
    say(" page. Then");
    expect(texts().at(-1)).toBe("said: Now I add the menu page.");
  }
});

test("another chat's work, before the setup has a chat of its own, is not the first version's", () => {
  setConversationThread(thread([]));
  // New chat: the tab still has the setup's conversation, without a part.
  setConversationThread(null);
  const before = setupBarNow();
  call("c1", "write_files", { files: [{ path: "/src/routes/index.tsx" }] });
  answered("c1");
  expect(setupLogEntriesNow()).toEqual([]);
  expect(setupBarNow()).toEqual(before);
});

test("two steps with the same words are two lines, live and read again", () => {
  const plan = {
    steps: [
      { id: "home-hero", doing: "Writing the hero", done: "Hero" },
      { id: "menu-hero", doing: "Writing its hero", done: "Hero" },
    ],
  };
  const calls: [string, unknown][] = [
    ["d1", plan],
    ["d2", { done: "home-hero" }],
    ["d3", { done: "menu-hero" }],
    // Said again: no line.
    ["d4", { done: "menu-hero" }],
  ];
  for (const [id, args] of calls) call(id, "report_build_steps", args);
  const lines = texts();
  expect(lines).toHaveLength(3);
  expect(lines[1]).toBe(lines[2]);
  const entries = calls.map(([toolCallId, args], index) => ({
    kind: "tool_call" as const,
    seq: index + 1,
    turnId: "turn-1",
    iteration: 1,
    // Not the ids it had live.
    toolCallId: `read-${toolCallId}`,
    name: "report_build_steps",
    arguments: args,
  }));
  replaySetup(SESSION, whole(entries.slice(1, 3)), setupTurnsSeen());
  replaySetup(SESSION, whole(entries), setupTurnsSeen());
  expect(texts().filter((text) => text === lines[1])).toHaveLength(2);
});

test("a report the tool refuses is no line, live and from the transcript", () => {
  const refused: [string, unknown][] = [
    ["r1", { steps: [] }],
    ["r2", { steps: [{ id: "hero" }] }],
    ["r3", { done: "hero" }],
  ];
  for (const [id, args] of refused) call(id, "report_build_steps", args);
  expect(texts()).toEqual([]);
  call("r4", "report_build_steps", PLAN);
  // Another plan, without the menu: a step of the first is no step any more.
  call("r5", "report_build_steps", { steps: [PLAN.steps[0]] });
  call("r6", "report_build_steps", { done: "menu" });
  const lines = ["Planned 2 steps", "Planned 1 step"];
  expect(texts()).toEqual(lines);
  resetSetupLog();
  let seq = 0;
  replaySetup(
    SESSION,
    whole(
      [
        ...refused,
        ["r4", PLAN] as const,
        ["r5", { steps: [PLAN.steps[0]] }] as const,
        ["r6", { done: "menu" }] as const,
      ].map(([toolCallId, args]) => ({
        kind: "tool_call",
        seq: ++seq,
        turnId: "turn-1",
        iteration: 1,
        toolCallId,
        name: "report_build_steps",
        arguments: args,
      })),
    ),
    setupTurnsSeen(),
  );
  expect(texts()).toEqual(lines);
});

test("a plan or a step seen written first is still told of, and moves the bar once", () => {
  const report = (id: string, args: Record<string, unknown>) => {
    writing(id, "report_build_steps");
    call(id, "report_build_steps", args);
  };
  report("p", PLAN);
  expect(texts().at(-1)).toBe("Planned 2 steps");
  const bar = setupBarNow().all;
  answered("p");
  expect(setupBarNow().all).toBe(bar);
  report("h", { done: "hero" });
  expect(texts().at(-1)).toBe("Finished: Hero");
});

test("text that changes no line tells nobody", () => {
  aTurn();
  say("Now the menu, which has");
  const before = setupLogEntriesNow();
  say(" four kinds of cake");
  noteSetupMessage({ type: "ai_thinking", id: "t", chunk: "Hm" }, SESSION);
  noteSetupMessage(
    { type: "ai_usage", id: "t", outputTokens: 20, estimated: true },
    SESSION,
  );
  expect(setupLogEntriesNow()).toBe(before);
  say(". Then");
  expect(texts()).toContain(
    "said: Now the menu, which has four kinds of cake.",
  );
});

test("a call that came to nothing is taken away again", () => {
  writing("c1", "write_files", "/src/routes/menu.tsx");
  expect(texts()).toEqual(["running: Writing the Menu page"]);
  noteSetupMessage(
    {
      type: "ai_tool_call_progress",
      id: "t",
      toolCallId: "c1",
      name: "write_files",
      status: "dropped",
    },
    SESSION,
  );
  expect(texts()).toEqual([]);
});

test("a turn that failed crosses what it was doing", () => {
  call("c1", "report_build_steps", PLAN);
  call("c2", "write_files", { files: [{ path: "/src/routes/menu.tsx" }] });
  const failed: AIServerMessage = {
    type: "ai_error",
    id: "t",
    code: "internal_error",
    message: "The model is overloaded",
  };
  noteSetupMessage(failed, SESSION);
  expect(texts()).toEqual(["Planned 2 steps", "failed: Writing the Menu page"]);
});

test("another chat, and the Studio outside setup mode, are not logged", () => {
  setConversationThread(thread([{ phase: "code", sessionId: SESSION }]));
  noteSetupMessage(
    {
      type: "ai_tool_call",
      id: "t",
      toolCallId: "x",
      name: "read_file",
      arguments: { path: "/a.ts" },
    },
    "22222222-2222-4222-8222-222222222222",
  );
  expect(texts()).toEqual([]);
  resetConversationThreads();
  call("c1", "read_file", { path: "/src/routes/index.tsx" });
  expect(texts()).toEqual([]);
});

test("the bar: before the plan, a step's work, and the preview's build", () => {
  const seen = [setupBarNow().all];
  const see = () => {
    const now = setupBarNow().all;
    expect(now).toBeGreaterThan(seen[seen.length - 1]);
    seen.push(now);
  };
  expect(seen[0]).toBe(0);
  call("c1", "get_all_schema", {});
  answered("c1");
  see();
  call("c2", "report_build_steps", PLAN);
  see();
  call("c3", "read_file", { path: "/src/styles.css" });
  answered("c3");
  see();
  for (const [id, done] of [
    ["c4", "hero"],
    ["c5", "menu"],
  ]) {
    call(id, "report_build_steps", { done });
    see();
  }
  // Every step is done, and the site cannot be seen yet: not full.
  expect(seen[seen.length - 1]).toBeCloseTo(0.9);
  const building = (index: number) =>
    setProposalBuildState({
      building: true,
      startedAt: 1,
      step: {
        kind: "on-server",
        since: 1,
        progress: {
          queued: null,
          step: { label: `Step ${index}`, index, of: 4 },
          built: false,
        },
      },
    });
  building(1);
  see();
  building(3);
  see();
  // A second build starts over; the bar does not.
  building(1);
  expect(setupBarNow().all).toBe(seen[seen.length - 1]);
  expect(setupBarNow().all).toBeLessThan(1);
});

test("the preview's build: what it did, and what it does", () => {
  const building = (label: string, index: number) =>
    setProposalBuildState({
      building: true,
      startedAt: 1,
      step: {
        kind: "on-server",
        since: 1,
        progress: {
          queued: null,
          step: { label, index, of: 4 },
          built: false,
        },
      },
    });
  setProposalBuildState({
    building: true,
    startedAt: 1,
    step: {
      kind: "on-server",
      since: 1,
      progress: { queued: 2, step: null, built: false },
    },
  });
  expect(previewBuildNow().doing).toBe("Waiting for Val Build: 2 builds ahead");
  building("Reading the site", 1);
  previewBuildNow();
  building("Building the site", 3);
  expect(previewBuildNow()).toMatchObject({
    done: ["Reading the site"],
    doing: "Building the site (3 of 4)",
  });
  // The same object until it says something else.
  expect(previewBuildNow()).toBe(previewBuildNow());
  // Failed: where it was is kept, for the card to cross.
  setProposalBuildState({ building: false, error: "No export", step: null });
  expect(previewBuildNow()).toMatchObject({
    doing: null,
    failed: "Building the site (3 of 4)",
  });
});

describe("the last line is always what happens now", () => {
  const input = (over: Partial<SetupWindowInput> = {}): SetupWindowInput => ({
    choices: [],
    entries: [],
    changedAt: null,
    status: "building",
    planned: false,
    allDone: false,
    working: true,
    connected: true,
    build: { done: [], doing: null, since: null, failed: null },
    packages: null,
    ...over,
  });
  const entriesOf = (events: SetupLogEvent[]) =>
    events.reduce((log, event) => logged(log, event, 1), EMPTY_LOG).entries;
  const reading = entriesOf([
    { type: "call", id: "1", name: "read_file", arguments: { path: "/a.css" } },
  ]);
  const read = entriesOf([
    { type: "call", id: "1", name: "read_file", arguments: { path: "/a.css" } },
    { type: "call-ended", id: "1", ok: true },
  ]);
  test.each<[string, Partial<SetupWindowInput>, string]>([
    ["before anything", { working: false }, "Reading your prompt"],
    ["a call that runs", { entries: reading }, "Reading the styles"],
    ["thinking, before the plan", { entries: read }, "Planning the pages"],
    [
      "thinking, with a plan",
      { entries: read, planned: true },
      "Working out what to do next",
    ],
    [
      "thinking, after the last step",
      { entries: read, planned: true, allDone: true },
      "Finishing up",
    ],
    [
      "the turn is over",
      { entries: read, planned: true, allDone: true, working: false },
      "Updating the preview",
    ],
    [
      "the preview is built",
      {
        entries: read,
        planned: true,
        allDone: true,
        working: false,
        build: {
          done: [],
          doing: "Building the site (3 of 4)",
          since: 1,
          failed: null,
        },
      },
      "Building the site (3 of 4)",
    ],
    [
      "new packages",
      {
        entries: read,
        planned: true,
        working: false,
        packages: { title: "Installing packages", since: 1 },
      },
      "Installing packages",
    ],
    [
      "the connection is lost",
      { entries: reading, connected: false },
      "Reconnecting to the assistant",
    ],
  ])("%s", (_name, over, text) => {
    expect(windowLines(input(over)).at(-1)).toMatchObject({
      state: "running",
      text,
    });
  });
  test("once it stopped, nothing is said to go on", () => {
    const lines = windowLines(input({ status: "failed", entries: read }));
    expect(lines.map((line) => line.state)).toEqual(["done", "done"]);
  });
  test("the setup's choices come first, without those that were not made", () => {
    const lines = windowLines(
      input({
        choices: [
          {
            kind: "preset",
            preset: { id: "bakery", name: "Bakery" },
            text: "Started from a pre-made site: Bakery",
            change: null,
          },
          {
            kind: "name",
            name: "Nordnes",
            applied: false,
            reason: "It could not be written",
            text: "Named it Nordnes",
            change: null,
          },
          {
            kind: "look",
            swatches: ["#fff", "#a00", "#000"],
            applied: true,
            reason: null,
            text: "Colours from shopfront.jpg",
            change: null,
          },
          {
            kind: "building",
            proposal: "p1",
            status: "building",
            reason: null,
            text: "Building the first version",
            change: null,
          },
        ],
      }),
    );
    expect(lines.map((line) => line.text)).toEqual([
      "Started from a pre-made site: Bakery",
      "Colours from shopfront.jpg",
      "Reading your prompt",
    ]);
    expect(lines[1].swatches).toEqual(["#fff", "#a00", "#000"]);
  });
});

test("a build that stopped before a reload is stopped after it", () => {
  const stopped = transcriptOfATurn().slice(0, 6);
  replaySetup(
    SESSION,
    whole([
      ...stopped,
      {
        kind: "turn_ended",
        seq: 99,
        turnId: "turn-1",
        reason: "cancelled",
        outputTokens: null,
        elapsedMs: null,
      },
    ]),
    setupTurnsSeen(),
  );
  expect(setupTabState().firstTurn).toEqual({
    status: "failed",
    reason: "The build was stopped.",
  });
});

test("a turn that still runs after a reload is not stopped", () => {
  replaySetup(
    SESSION,
    whole(transcriptOfATurn().slice(0, 6)),
    setupTurnsSeen(),
  );
  expect(setupTabState().firstTurn).toBeNull();
});

test("taken over, and the turn ended before its transcript was read: the end counts", () => {
  const entries = transcriptOfATurn().slice(0, 6);
  const ended = whole([
    ...entries,
    {
      kind: "turn_ended",
      seq: 99,
      turnId: "turn-1",
      reason: "cancelled",
      outputTokens: null,
      elapsedMs: null,
    },
  ]);
  const takeover = setupTakeover(
    SESSION,
    {
      turnId: "turn-1",
      afterSeq: 6,
      entries: [],
      streaming: { text: "Now I add the me", thinking: "" },
    },
    true,
  );
  takeover.read(ended, setupTurnsSeen());
  takeover.goOn();
  // The events that waited come first: they say how far it had come.
  expect(setupTabState().firstTurn).toBeNull();
  say("nu page. Then");
  takeover.played();
  expect(texts().at(-1)).toBe("said: Now I add the menu page.");
  expect(setupTabState().firstTurn).toEqual({
    status: "failed",
    reason: "The build was stopped.",
  });
});
