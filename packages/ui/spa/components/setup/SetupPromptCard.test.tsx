/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  conversationThread,
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  BRIEF_NOT_SENT,
  noteFirstTurnSent,
  noteTurnEnded,
  reportChatPhase,
  resetSetupTab,
  setupTabState,
} from "../../hooks/setupMode";
import {
  registerCodeModeTurnOn,
  reportCodeMode,
  resetCodeMode,
} from "../../proposals/codeMode";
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
  resetCodeMode();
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

test("Try again for a prompt that has not gone: the chat goes back for it, and nothing else is asked", async () => {
  setConversationThread({ setup: setup(), segments: [] });
  act(() => reportChatPhase("code"));
  // New chat.
  setConversationThread(null);
  render(<SetupPromptCard />);
  expect(screen.getByTestId("setup-card-failed").textContent).toContain(
    BRIEF_NOT_SENT,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  });
  expect(conversationThread()?.setup.id).toBe(setup().id);
  await act(async () => reportChatPhase("code"));
  // The chat sends the prompt, and says so when it has.
  expect(setupTabState().awaitingFirstTurn).toBe(false);
  expect(screen.queryByTestId("setup-card-failed")).toBe(null);
});

describe("Try again with code mode off", () => {
  const stopped = () => {
    reportCodeMode({ name: "p1", displayName: "First version", on: false });
    setConversationThread({ setup: setup(), segments: [] });
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, null);
    render(<SetupPromptCard />);
  };
  const tryAgain = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    });
  afterEach(() => registerCodeModeTurnOn(null));

  test("on first, and asked once the chat is in its part", async () => {
    const turnOn = jest.fn(() => Promise.resolve(null));
    registerCodeModeTurnOn(turnOn);
    stopped();
    act(() => reportChatPhase("content"));
    await tryAgain();
    await tryAgain();
    expect(turnOn).toHaveBeenCalledTimes(1);
    expect(setupTabState().awaitingFirstTurn).toBe(false);
    await act(async () => reportChatPhase("code"));
    expect(setupTabState()).toMatchObject({
      awaitingFirstTurn: true,
      closedHere: true,
    });
  });

  test("on, and the chat not there in time: the next press waits for it too", async () => {
    registerCodeModeTurnOn(() => {
      reportCodeMode({ name: "p1", displayName: "First version", on: true });
      return Promise.resolve(null);
    });
    stopped();
    act(() => reportChatPhase(null));
    await tryAgain();
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    await tryAgain();
    expect(setupTabState().awaitingFirstTurn).toBe(false);
    await act(async () => reportChatPhase("code"));
    expect(setupTabState().awaitingFirstTurn).toBe(true);
  });

  test("not turned on: nothing is asked, and it is still stopped", async () => {
    registerCodeModeTurnOn(() => Promise.resolve("You may not turn it on."));
    stopped();
    await tryAgain();
    expect(setupTabState().awaitingFirstTurn).toBe(false);
    expect(screen.getByTestId("setup-card-failed")).toBeTruthy();
  });
});
