/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  noteSetupEvent,
  noteSetupMessage,
  reportAssistantConnected,
  resetSetupLog,
} from "../../hooks/setupLog";
import {
  noteFirstTurnSent,
  noteTurnEnded,
  reportBuildSteps,
  resetSetupTab,
} from "../../hooks/setupMode";
import { reportCodeMode } from "../../proposals/codeMode";
import { SetupPromptCard, SetupStatusNotice } from "./SetupMode";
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

test("the bar moves when something happened, not with time", () => {
  render(
    <>
      <SetupPromptCard />
      <SetupStatusNotice />
    </>,
  );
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

describe("each way it stops has what helps beside it", () => {
  const close = jest.fn();
  const does = jest.fn();
  beforeEach(() => {
    close.mockClear();
    does.mockClear();
  });

  test("the preview could not be built", () => {
    const again = jest.fn();
    render(
      <SetupStopped
        lines={[]}
        onClose={close}
        stop={{
          kind: "preview-failed",
          error: "Price is not exported",
          onAskToFix: does,
          onBuildAgain: again,
        }}
      />,
    );
    // The error itself is there for whoever wants it, under Details.
    expect(
      screen.getByText("Price is not exported").closest("details")?.open,
    ).toBe(false);
    fireEvent.click(
      screen.getByRole("button", { name: "Ask the assistant to fix it" }),
    );
    expect(does).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  test("the assistant cannot be reached", () => {
    render(
      <SetupStopped
        lines={[]}
        onClose={close}
        stop={{
          kind: "assistant-unreachable",
          message: null,
          onReconnect: does,
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(does).toHaveBeenCalledTimes(1);
  });

  test("signed out", () => {
    render(
      <SetupStopped
        lines={[]}
        onClose={close}
        stop={{ kind: "signed-out", signInHref: "/api/val/authorize" }}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Sign in" }).getAttribute("href"),
    ).toBe("/api/val/authorize");
  });

  test("no AI key: trying again cannot help, so it is not offered", () => {
    render(
      <SetupStopped lines={[]} onClose={close} stop={{ kind: "no-model" }} />,
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open the assistant" }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});
