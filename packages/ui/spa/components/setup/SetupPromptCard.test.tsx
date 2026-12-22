/** @jest-environment jsdom */
import { act, render, screen } from "@testing-library/react";
import {
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  noteFirstTurnSent,
  noteTurnEnded,
  resetSetupTab,
  setupTabState,
} from "../../hooks/setupMode";
import { reportCodeMode } from "../../proposals/codeMode";
import { SetupPromptCard } from "./SetupMode";

/**
 * The card over the preview, when the first version is done while it is
 * still open: it goes into the assistant by itself, as Close takes it, and
 * is closed for good. When the first turn stopped instead, it stays, since
 * Try again is on it.
 */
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

beforeAll(() => {
  // jsdom has no matchMedia: no reduced motion asked for.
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
  resetConversationThreads();
  reportCodeMode({ name: "p1", displayName: "First version", on: true });
});

afterEach(() => {
  jest.useRealTimers();
  reportCodeMode(null);
});

test("ready while open: the card closes by itself, for good", () => {
  setConversationThread({ setup: setup(), segments: [] });
  render(<SetupPromptCard />);
  expect(screen.getByTestId("setup-prompt-card")).toBeTruthy();
  expect(setupTabState().closedHere).toBe(false);
  act(() => {
    setConversationThread({
      setup: setup({ firstVersion: { status: "ready", proposal: "p1" } }),
      segments: [],
    });
  });
  // The same way Close goes: the card moves into the assistant, then closes.
  act(() => {
    jest.advanceTimersByTime(1_000);
  });
  expect(setupTabState().closedHere).toBe(true);
});

test("stopped while open: the card stays, with Try again", () => {
  setConversationThread({ setup: setup(), segments: [] });
  noteFirstTurnSent();
  render(<SetupPromptCard />);
  act(() => {
    noteTurnEnded(
      { status: "failed", reason: "The model is overloaded" },
      null,
    );
  });
  act(() => {
    jest.advanceTimersByTime(1_000);
  });
  expect(setupTabState().closedHere).toBe(false);
  expect(screen.getByTestId("setup-card-failed")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
});
