/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  reportProposalUpdating,
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  noteSetupEvent,
  noteSetupMessage,
  reportAssistantConnected,
  resetSetupLog,
  setupBarNow,
} from "../../hooks/setupLog";
import {
  firstVersionBuilding,
  noteFirstTurnSent,
  noteTurnEnded,
  reportAssistantUnavailable,
  reportBuildSteps,
  resetSetupTab,
  setupBuildingNow,
  setupModeNow,
} from "../../hooks/setupMode";
import { reportCodeMode } from "../../proposals/codeMode";
import {
  resetProposalBuild,
  setProposalBuildState,
} from "../../proposals/proposalBuildStore";
import type { AICredits } from "../aiCreditsModel";
import { SetupPromptCard, setupChromeOf } from "./SetupMode";
import { SetupStopped } from "./SetupStopped";

/**
 * The window in the prompt card, with the Studio's own stores under it: the
 * person can always see that something goes on.
 */
const SETUP: SetupForStudio = {
  id: "setup-1",
  brief: "A site for my bakery in Bergen",
  picture: null,
  summary: "",
  features: [],
  progress: [
    {
      kind: "name",
      name: "Nordnes Bakeri",
      applied: true,
      reason: null,
      text: "Named it Nordnes Bakeri",
      change: null,
    },
  ],
  proposal: { name: "p1", status: "building", reason: null, removing: [] },
  card: { closed: false },
  firstVersion: { status: "building", proposal: "p1" },
};
const PLAN = {
  steps: [
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
  ],
};

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});
beforeEach(() => {
  jest.useFakeTimers();
  resetSetupTab();
  resetSetupLog();
  resetProposalBuild();
  reportProposalUpdating(null);
  resetConversationThreads();
  reportCodeMode({ name: "p1", displayName: "First version", on: true });
  setConversationThread({ setup: SETUP, segments: [] });
  noteFirstTurnSent();
});
afterEach(() => {
  jest.useRealTimers();
  reportCodeMode(null);
});

const call = (toolCallId: string, name: string, args: unknown = {}) =>
  act(() => {
    noteSetupMessage(
      { type: "ai_tool_call", id: "t", toolCallId, name, arguments: args },
      null,
    );
    if (name === "report_build_steps") reportBuildSteps(args);
  });
const answered = (id: string) =>
  act(() => noteSetupEvent({ type: "call-ended", id, ok: true }, null));
const pass = (seconds: number) =>
  act(() => {
    jest.advanceTimersByTime(seconds * 1000);
  });
const lines = () =>
  screen.getAllByTestId("setup-line").map((line) => line.textContent);
const barNow = () =>
  Number(screen.getByRole("progressbar").getAttribute("aria-valuenow"));

test("what goes on is there from the start, and as it goes", () => {
  render(<SetupPromptCard />);
  expect(lines()).toEqual(["Named it Nordnes Bakeri", "Reading your prompt…"]);
  call("1", "read_file", { path: "/src/styles.css" });
  expect(lines()).toEqual([
    "Named it Nordnes Bakeri",
    "Read your prompt",
    "Reading the styles…",
  ]);
  answered("1");
  call("2", "report_build_steps", PLAN);
  call("3", "write_files", { files: [{ path: "/src/components/Hero.tsx" }] });
  pass(14);
  // The newest three, and how long the last has run.
  expect(lines()).toEqual([
    "Read the styles",
    "Planned 2 steps",
    "Writing the Hero section…14 s",
  ]);
  pass(61);
  expect(lines().at(-1)).toBe("Writing the Hero section…1 min 15 s");
});

test("Show all shows every line, and Show less the newest again", () => {
  render(<SetupPromptCard />);
  for (const [id, path] of [
    ["1", "/src/routes/index.tsx"],
    ["2", "/src/components/Hero.tsx"],
  ]) {
    call(id, "write_files", { files: [{ path }] });
    answered(id);
  }
  const more = screen.getByRole("button", { name: "Show all 5" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(lines()).toHaveLength(3);
  fireEvent.click(more);
  expect(lines()).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(lines()).toHaveLength(3);
});

test("exactly three lines: a phone, which hides the first, can show them all", () => {
  render(<SetupPromptCard />);
  call("1", "read_file", { path: "/src/styles.css" });
  expect(lines()).toHaveLength(3);
  const more = screen.getByRole("button", { name: "Show all 3" });
  // Wider than a phone, all three are there already.
  expect(more.className).toContain("sm:hidden");
  fireEvent.click(more);
  expect(screen.getAllByTestId("setup-line")[0].className).not.toContain(
    "hidden",
  );
});

test("a line is cut only where Show all has the rest of it", () => {
  render(<SetupPromptCard />);
  const words = () => screen.getAllByTestId("setup-line").at(-1)?.lastChild;
  const cut = () => {
    const el = words();
    if (!(el instanceof HTMLElement)) throw new Error("No words");
    return {
      phone: el.className.includes("truncate"),
      wider:
        el.className.includes("truncate") &&
        !el.className.includes("sm:whitespace-normal"),
    };
  };
  // Two lines, and no button.
  expect(cut()).toEqual({ phone: false, wider: false });
  // Three: only a phone has the button.
  call("1", "read_file", { path: "/src/styles.css" });
  expect(cut()).toEqual({ phone: true, wider: false });
  answered("1");
  call("2", "write_files", { files: [{ path: "/src/routes/index.tsx" }] });
  expect(cut()).toEqual({ phone: true, wider: true });
});

test("what happens now is read aloud as it changes, without the seconds", () => {
  render(<SetupPromptCard />);
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("Reading your prompt…");
  call("1", "read_file", { path: "/src/styles.css" });
  pass(20);
  expect(status.textContent).toBe("Reading the styles…");
  act(() => reportAssistantConnected(false));
  expect(status.textContent).toBe("Reconnecting to the assistant…");
});

test("a long silence is said to be normal, until something arrives", () => {
  render(<SetupPromptCard />);
  call("1", "write_files", { files: [{ path: "/src/routes/index.tsx" }] });
  pass(29);
  expect(screen.queryByTestId("setup-quiet")).toBeNull();
  pass(2);
  expect(screen.getByTestId("setup-quiet").textContent).toBe(
    "Still working. Some steps take a few minutes.",
  );
  // It thinks: no line changes, and it is heard from.
  act(() =>
    noteSetupMessage({ type: "ai_thinking", id: "t", chunk: "Hm" }, null),
  );
  pass(1);
  expect(screen.queryByTestId("setup-quiet")).toBeNull();
});

test("it is there for a screen reader before it is said", () => {
  render(<SetupPromptCard />);
  call("1", "write_files", { files: [{ path: "/src/routes/index.tsx" }] });
  const live = document.querySelector("[aria-live=polite]");
  expect(live?.textContent).toBe("");
  pass(31);
  expect(live?.textContent).toMatch(/^Still working/);
});

test("reconnecting after a silence: timed from when it was lost, and not said to work", () => {
  render(<SetupPromptCard />);
  pass(120);
  expect(screen.getByTestId("setup-quiet")).toBeTruthy();
  act(() => reportAssistantConnected(false));
  expect(screen.queryByTestId("setup-seconds")).toBeNull();
  expect(screen.queryByTestId("setup-quiet")).toBeNull();
  pass(40);
  expect(screen.getByTestId("setup-seconds").textContent).toBe("40 s");
  expect(screen.queryByTestId("setup-quiet")).toBeNull();
});

test("a web search has its line, and does not move the bar: a reload does not know of it", () => {
  render(<SetupPromptCard />);
  call("1", "report_build_steps", PLAN);
  const before = barNow();
  act(() =>
    noteSetupMessage({ type: "ai_web_search", id: "t", query: "Bergen" }, null),
  );
  expect(lines()).toContain("Searched the web");
  expect(barNow()).toBe(before);
});

test("the bar moves when something happened, not with time", () => {
  render(<SetupPromptCard />);
  call("1", "report_build_steps", PLAN);
  const planned = barNow();
  pass(120);
  expect(barNow()).toBe(planned);
  call("2", "read_file", { path: "/src/styles.css" });
  answered("2");
  expect(barNow()).toBeGreaterThan(planned);
  call("3", "report_build_steps", { done: "hero" });
  call("4", "report_build_steps", { done: "menu" });
  // The preview is not built yet: not full, and the card says what is left.
  expect(barNow()).toBe(90);
  expect(screen.getByText("Almost done")).toBeTruthy();
  expect(screen.getByText("Building the preview…")).toBeTruthy();
});

test("a lost connection is told of, and gone once it is back", () => {
  render(<SetupPromptCard />);
  act(() => reportAssistantConnected(false));
  expect(lines().at(-1)).toBe("Reconnecting to the assistant…");
  act(() => reportAssistantConnected(true));
  expect(lines().at(-1)).toBe("Reading your prompt…");
});

const buildingThePreview = (index: number) =>
  setProposalBuildState({
    building: true,
    startedAt: 1,
    step: {
      kind: "on-server",
      since: 1,
      progress: {
        queued: null,
        step: { label: "Building the site", index, of: 4 },
        built: false,
      },
    },
  });

test("a connection lost once the assistant is done: the preview's build is still told of", () => {
  render(<SetupPromptCard />);
  act(() => {
    reportBuildSteps(PLAN);
    reportBuildSteps({ done: "hero" });
    reportBuildSteps({ done: "menu" });
    noteTurnEnded({ status: "ok" }, null);
    buildingThePreview(3);
    reportAssistantConnected(false);
  });
  // The line, and what is read aloud.
  expect(screen.getAllByText(/^Building the site \(3 of 4\)/)).toHaveLength(2);
  expect(screen.queryAllByText(/^Reconnecting/)).toHaveLength(0);
});

test("more steps planned after the preview was built: what was full of it stays full", () => {
  render(<SetupPromptCard />);
  const filled = () => {
    const bar = screen.getByRole("progressbar", { name: "The first version" });
    const preview = bar.lastElementChild?.querySelector(".val-build-fill");
    return preview instanceof HTMLElement ? parseFloat(preview.style.width) : 0;
  };
  act(() => {
    reportBuildSteps(PLAN);
    reportBuildSteps({ done: "hero" });
    reportBuildSteps({ done: "menu" });
    buildingThePreview(3);
  });
  const before = filled();
  expect(before).toBeGreaterThan(10);
  act(() => {
    reportBuildSteps({
      steps: [
        ...PLAN.steps,
        { id: "about", doing: "Writing About", done: "About" },
      ],
    });
  });
  expect(screen.getByText("Step 3 of 3")).toBeTruthy();
  expect(filled()).toBe(before);
});

test("stopped: how far it came is kept, and nothing is said to go on", () => {
  render(<SetupPromptCard />);
  call("1", "write_files", { files: [{ path: "/src/routes/menu.tsx" }] });
  act(() => {
    noteTurnEnded({ status: "failed", reason: "It is overloaded" }, null);
    noteSetupMessage({ type: "ai_cancelled", id: "t" }, null);
  });
  expect(screen.getByText("It is overloaded")).toBeTruthy();
  expect(
    screen
      .getAllByTestId("setup-line")
      .map((line) => line.getAttribute("data-state")),
  ).toEqual(["done", "done", "failed"]);
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

/** Every way the first version can stop, as the Studio finds it. */
const STOPS: [string, () => void][] = [
  [
    "the turn failed",
    () => noteTurnEnded({ status: "failed", reason: "It broke" }, null),
  ],
  [
    "the assistant cannot be reached",
    () =>
      reportAssistantUnavailable(
        { kind: "assistant-unreachable", message: "No answer" },
        () => {},
      ),
  ],
  [
    "signed out",
    () => reportAssistantUnavailable({ kind: "signed-out" }, () => {}),
  ],
  [
    "no AI key",
    () => reportAssistantUnavailable({ kind: "no-model" }, () => {}),
  ],
  [
    "out of free AI",
    () =>
      reportAssistantUnavailable(
        { kind: "out-of-credits", credits: CREDITS },
        () => {},
      ),
  ],
];

const CREDITS: AICredits = {
  active: true,
  available: false,
  percentLeft: 0,
  level: "out",
  reason: "spent",
  spentByPhase: { setup: 4, code: 96, content: 0 },
  actions: {
    upgrade: { label: "Upgrade to Pro", url: "https://admin.val.build/pro" },
    ownKey: { label: "Use your own key", url: "https://admin.val.build/key" },
  },
};

describe.each(STOPS)("stopped: %s", (_name, stop) => {
  test("the card tries again, and goes on in the assistant with nothing held back", () => {
    render(<SetupPromptCard />);
    expect(firstVersionBuilding(setupModeNow())).toBe(true);
    act(stop);
    expect(
      screen.queryByRole("button", { name: "Try again" }) ??
        screen.queryByRole("link", { name: "Sign in and try again" }),
    ).not.toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Continue in the assistant" }),
    );
    pass(1);
    // The card is away, and the pill
    // still offers to try again.
    expect(setupChromeOf(setupModeNow())).toBe("stopped");
    expect(firstVersionBuilding(setupModeNow())).toBe(false);
    // What the assistant is asked now is still about the first version.
    expect(setupBuildingNow()).toBe(true);
  });
});

test("the assistant can be reached again: the build goes on by itself", () => {
  render(<SetupPromptCard />);
  const retry = jest.fn(() => reportAssistantUnavailable(null, () => {}));
  act(() =>
    reportAssistantUnavailable(
      { kind: "assistant-unreachable", message: "No answer" },
      retry,
    ),
  );
  expect(screen.getByText("No answer")).toBeTruthy();
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
  expect(retry).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("setup-card-building")).toBeTruthy();
});

test("Try again says so when there is still no AI key", async () => {
  render(<SetupPromptCard />);
  act(() => reportAssistantUnavailable({ kind: "no-model" }, async () => {}));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
  expect(screen.getByText("There is still no AI key.")).toBeTruthy();
});

test.each([
  ["is never answered", () => new Promise<boolean>(() => {})],
  ["fails", async () => false],
])(
  "Try again can be pressed again when it %s, and does not say there is no key",
  async (_, retry) => {
    render(<SetupPromptCard />);
    act(() => reportAssistantUnavailable({ kind: "no-model" }, retry));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    const again = screen.getByRole("button", { name: "Try again" });
    expect(again.hasAttribute("disabled")).toBe(false);
    expect(screen.getByText(/could not be checked just now/)).toBeTruthy();
    expect(screen.queryByText("There is still no AI key.")).toBeNull();
  },
);

test("no AI key: a link to where the project's keys are", () => {
  render(<SetupPromptCard />);
  const aiSettings = "https://admin.val.build/manage-ai/acme/site";
  act(() =>
    reportAssistantUnavailable({ kind: "no-model", aiSettings }, () => {}),
  );
  expect(
    screen.getByRole("link", { name: "Add an AI key" }).getAttribute("href"),
  ).toBe(aiSettings);
});

test("out of free AI: why, and the chat's ways to get more", async () => {
  render(<SetupPromptCard />);
  const spent = (credits: AICredits) =>
    act(() =>
      reportAssistantUnavailable(
        { kind: "out-of-credits", credits },
        async () => {},
      ),
    );
  spent(CREDITS);
  expect(screen.getByText("You've used your free AI.")).toBeTruthy();
  const link = (name: string) =>
    screen.queryByRole("link", { name })?.getAttribute("href");
  expect(link("Upgrade to Pro")).toBe("https://admin.val.build/pro");
  expect(link("Use your own key")).toBe("https://admin.val.build/key");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
  expect(screen.getByText("The free AI is still not available.")).toBeTruthy();
  // On Pro already: nothing to upgrade to.
  spent({
    ...CREDITS,
    reason: "paused_today",
    actions: { ...CREDITS.actions, upgrade: null },
  });
  expect(screen.getByText(/^Free AI is paused for today/)).toBeTruthy();
  expect(link("Upgrade to Pro")).toBeUndefined();
  expect(link("Use your own key")).toBe("https://admin.val.build/key");
  act(() => reportAssistantUnavailable(null, () => {}));
  expect(screen.getByTestId("setup-card-building")).toBeTruthy();
});

test("the preview could not be built, and the assistant is gone: both are said", () => {
  render(<SetupPromptCard />);
  act(() => {
    reportProposalUpdating("p1", "Price is not exported");
    reportBuildSteps(PLAN);
    reportBuildSteps({ done: "hero" });
    reportBuildSteps({ done: "menu" });
    noteFirstTurnSent();
    noteTurnEnded({ status: "ok" }, null);
    reportAssistantUnavailable(
      { kind: "out-of-credits", credits: CREDITS },
      () => {},
    );
  });
  expect(screen.getByText("You've used your free AI.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Upgrade to Pro" })).toBeTruthy();
  expect(screen.getByText("Price is not exported")).toBeTruthy();
});

test("the assistant failed, and so did the preview: both are said, with one Try again", () => {
  render(<SetupPromptCard />);
  act(() => {
    reportProposalUpdating("p1", "Price is not exported");
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, null);
  });
  expect(screen.getByText("Overloaded")).toBeTruthy();
  expect(screen.getByText("Price is not exported")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
});

test("planned again with a step half done: the steps still fill their part of the bar", () => {
  render(<SetupPromptCard />);
  act(() => {
    reportBuildSteps(PLAN);
    for (const id of ["w1", "w2"]) {
      noteSetupEvent(
        {
          type: "call",
          id,
          name: "write_files",
          arguments: { files: [{ path: `/src/${id}.tsx` }] },
        },
        null,
      );
      noteSetupEvent({ type: "call-ended", id, ok: true }, null);
    }
    reportBuildSteps({
      steps: [...PLAN.steps, { id: "about", doing: "About", done: "About" }],
    });
  });
  expect(setupBarNow().lead).toBeGreaterThan(0);
  const tracks = [
    ...screen
      .getByTestId("setup-progress")
      .style.gridTemplateColumns.matchAll(/([\d.]+)fr/g),
  ].map((match) => Number(match[1]));
  expect(tracks).toHaveLength(3);
  expect(tracks.reduce((sum, track) => sum + track, 0)).toBeCloseTo(1);
});

test("the preview could not be built: the error is under Details, and the assistant can fix it", () => {
  const close = jest.fn();
  const again = jest.fn();
  render(
    <SetupStopped
      lines={[]}
      onClose={close}
      stop={{
        kind: "preview-failed",
        error: "Price is not exported",
        onTryAgain: again,
      }}
    />,
  );
  expect(
    screen.getByText("Price is not exported").closest("details")?.open,
  ).toBe(false);
  for (const [name, does] of [
    ["Try again", again],
    ["Continue in the assistant", close],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(does).toHaveBeenCalledTimes(1);
  }
});
