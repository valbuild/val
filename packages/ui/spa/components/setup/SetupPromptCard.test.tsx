/** @jest-environment jsdom */
import type { AICredits } from "../aiCreditsModel";
import { useEffect, type ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import {
  conversationThread,
  resetConversationThreads,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  leaveSetup,
  BRIEF_NOT_SENT,
  reportWatched,
  noteFirstTurnSent,
  noteSetupReady,
  noteTurnEnded,
  reportAssistantUnavailable,
  reportChatPhase,
  resetSetupTab,
  setupModeNow,
  setupTabState,
  useSetupMode,
} from "../../hooks/setupMode";
import {
  registerCodeModeTurnOn,
  reportCodeMode,
  resetCodeMode,
} from "../../proposals/codeMode";
import {
  resetTourSeen,
  tourSeenNow,
  type TourSeen,
} from "../../hooks/tourSeen";
import { toast } from "../designSystem/sonner";
import { EDITING_TOUR_STEPS } from "../shell/editingTour";
import { ShellTourProvider } from "../shell/shellTour";
import type { TourRun } from "../shell/tourSteps";
import {
  AIChatActionsProvider,
  useAIChatActions,
} from "../AIChatActionsContext";
import {
  SetupBuildInChat,
  SetupBuildPill,
  SetupPromptCard,
  setupChromeOf,
} from "./SetupMode";

/**
 * The card over the preview, when the first version is done while it is
 * still open: it stays, with what the person can go on with, and any of it
 * closes the card for good. When the first turn stopped instead, Try again
 * is on it.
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
  // A setup left in one test is remembered there.
  localStorage.clear();
  resetSetupTab();
  resetConversationThreads();
  reportCodeMode({ name: "p1", displayName: "First version", on: true });
});

afterEach(() => {
  jest.useRealTimers();
  resetCodeMode();
});

/** The first version is ready, found by this tab, the way the driver does. */
function siteIsReady() {
  act(() => {
    noteSetupReady("setup-1");
    setConversationThread({
      setup: setup({ firstVersion: { status: "ready", proposal: "p1" } }),
      segments: [],
    });
  });
}

function Chat({ tour }: { tour?: () => void }) {
  return <SetupBuildInChat mode={useSetupMode()} tour={tour} />;
}

const pass = () =>
  act(() => {
    jest.advanceTimersByTime(60_000);
  });

test("ready while open: the card waits for the person, and Continue closes it for good", () => {
  setConversationThread({ setup: setup(), segments: [] });
  render(<SetupPromptCard />);
  siteIsReady();
  pass();
  expect(screen.getByTestId("setup-card-ready")).toBeTruthy();
  expect(setupTabState().closedHere).toBe(false);
  // No shell to draw it on (`useSetupTour`).
  expect(screen.queryByRole("button", { name: /Take a tour/ })).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Continue in the assistant" }),
  );
  pass();
  expect(setupTabState().closedHere).toBe(true);
  expect(setupChromeOf(setupModeNow())).toBe("ready");
});

test("the tour starts from the card, which closes", () => {
  setConversationThread({ setup: setup(), segments: [] });
  const tour = jest.fn();
  render(<SetupPromptCard tour={tour} />);
  siteIsReady();
  fireEvent.click(screen.getByRole("button", { name: /Take a tour/ }));
  pass();
  expect(tour).toHaveBeenCalledTimes(1);
  expect(setupTabState().closedHere).toBe(true);
});

describe("Take a tour, in the shell", () => {
  const start = jest.fn<void, [TourRun]>();
  /** The shell draws the card for as long as it is over the preview. */
  function CardInShell() {
    return setupChromeOf(useSetupMode()) === "card" ? (
      <SetupPromptCard />
    ) : null;
  }
  const inShell = () => {
    setConversationThread({ setup: setup(), segments: [] });
    render(
      <ShellTourProvider
        start={start}
        stop={() => {}}
        targetsOnScreen={() => []}
      >
        <CardInShell />
        <Chat />
      </ShellTourProvider>,
    );
    siteIsReady();
  };
  const tourButton = () => screen.queryByRole("button", { name: /tour/i });
  beforeEach(() => start.mockClear());
  afterEach(() => act(() => resetTourSeen()));

  test("it starts the editing tour, once the card has gone, and is offered in no other place", () => {
    resetTourSeen("none");
    // As the shell has it when the tour starts: what it points at is there.
    start.mockImplementation(() =>
      expect(setupChromeOf(setupModeNow())).toBe("ready"),
    );
    inShell();
    fireEvent.click(screen.getByRole("button", { name: /Take a tour/ }));
    expect(start).not.toHaveBeenCalled();
    pass();
    expect(start).toHaveBeenCalledTimes(1);
    const run = start.mock.calls[0][0];
    expect(run.steps.map((step) => step.id)).toEqual([...EDITING_TOUR_STEPS]);
    expect(screen.getByTestId("setup-ready")).toBeTruthy();
    expect(tourButton()).toBeNull();
    // Ended part way, it is not offered again.
    act(() => run.onClose?.({ backToChat: false }));
    expect(tourSeenNow()).toBe("dismissed");
  });

  test.each<TourSeen>(["completed", "dismissed", "unknown"])(
    "not offered when the tour is %s",
    (seen) => {
      resetTourSeen(seen);
      inShell();
      expect(screen.getByTestId("setup-card-ready")).toBeTruthy();
      expect(tourButton()).toBeNull();
    },
  );
});

test("a coding agent: its steps to copy, Esc back to the card, and Esc again closes it", () => {
  const copied: string[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: (text: string) => copied.push(text) },
  });
  setConversationThread({ setup: setup(), segments: [] });
  render(<SetupPromptCard />);
  siteIsReady();
  fireEvent.click(
    screen.getByRole("button", { name: /Use your own coding agent/ }),
  );
  // The focus goes with it, both ways: the button that had it is gone.
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Back" }),
  );
  expect(
    screen
      .getByRole("link", { name: "Open Claude's connectors" })
      .getAttribute("href"),
  ).toBe("https://claude.ai/customize/connectors");
  fireEvent.click(
    screen.getByRole("button", { name: "Copy the address for Claude Code" }),
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "Copy the first message for Claude Code",
    }),
  );
  expect(copied).toEqual([
    "https://admin.val.build/mcp",
    `Use Val Build to work on my site: ${window.location.origin}`,
  ]);
  // Radix picks a tab on mouse down.
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Codex" }));
  expect(screen.getByText(/press Add server/)).toBeTruthy();

  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByTestId("coding-agents")).toBeNull();
  expect(screen.getByText("Your site is ready")).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: /Use your own coding agent/ }),
  );
  pass();
  expect(setupTabState().closedHere).toBe(false);
  fireEvent.keyDown(window, { key: "Escape" });
  pass();
  expect(setupTabState().closedHere).toBe(true);
});

test("a browser that does not copy: nothing says Copied, and the text is there to copy", async () => {
  const writeText = jest.fn(
    (): Promise<void> => Promise.reject(new Error("NotAllowed")),
  );
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  setConversationThread({ setup: setup(), segments: [] });
  render(<SetupPromptCard />);
  siteIsReady();
  fireEvent.click(
    screen.getByRole("button", { name: /Use your own coding agent/ }),
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy both steps" }));
  });
  expect(screen.queryByText("Copied")).toBeNull();
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: /did not let Val copy this/,
  });
  expect(field.value).toContain("https://admin.val.build/mcp");
  expect(field.selectionEnd).toBe(field.value.length);
  // By keyboard, at once.
  expect(document.activeElement).toBe(field);
  writeText.mockImplementation(() => Promise.resolve());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Copy both steps" }));
  });
  expect(screen.getByText("Copied")).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("closed before it was ready: the chat has the choices, and nothing is over the preview", () => {
  setConversationThread({
    setup: setup({ card: { closed: true } }),
    segments: [],
  });
  const tour = jest.fn();
  render(
    <>
      <SetupBuildPill />
      <Chat tour={tour} />
    </>,
  );
  expect(screen.getByTestId("setup-pill")).toBeTruthy();
  expect(screen.queryByTestId("setup-ready-choices")).toBeNull();
  siteIsReady();
  expect(screen.queryByTestId("setup-pill")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Take a tour/ }));
  expect(tour).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole("button", { name: /Use your own coding agent/ }),
  );
  expect(screen.getByTestId("coding-agents")).toBeTruthy();
});

test("ready while the card is on its way out: the chat has the choices", () => {
  setConversationThread({ setup: setup(), segments: [] });
  function CardInShell() {
    return setupChromeOf(useSetupMode()) === "card" ? (
      <SetupPromptCard />
    ) : null;
  }
  render(
    <>
      <CardInShell />
      <Chat />
    </>,
  );
  // The card's own Close, and not the ✕ beside the prompt.
  fireEvent.click(screen.getByText("Close"));
  siteIsReady();
  pass();
  expect(screen.queryByTestId("setup-card-ready")).toBeNull();
  expect(screen.getByTestId("setup-ready-choices")).toBeTruthy();
});

test("said on the card: the chat does not offer the same again", () => {
  setConversationThread({ setup: setup(), segments: [] });
  render(
    <>
      <SetupPromptCard />
      <Chat />
    </>,
  );
  siteIsReady();
  expect(screen.getByTestId("setup-ready")).toBeTruthy();
  expect(screen.queryByTestId("setup-ready-choices")).toBeNull();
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

test("stopped and closed: the pill keeps Try again, and its ✕ ends the setup without announcing it", () => {
  setConversationThread({ setup: setup(), segments: [] });
  noteFirstTurnSent();
  render(
    <>
      <SetupPromptCard />
      <SetupBuildPill />
      <Chat />
    </>,
  );
  act(() => {
    noteTurnEnded(
      { status: "failed", reason: "The model is overloaded" },
      null,
    );
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Continue in the assistant" }),
  );
  pass();
  expect(setupChromeOf(setupModeNow())).toBe("stopped");
  const pill = screen.getByTestId("setup-pill");
  expect(within(pill).getByRole("button", { name: "Try again" })).toBeTruthy();
  fireEvent.click(within(pill).getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByTestId("setup-pill")).toBeNull();
  expect(screen.queryByTestId("setup-stopped-in-chat")).toBeNull();
  expect(screen.queryByTestId("setup-ready")).toBeNull();
});

/** Every control that is Try again, whatever it says now. */
const again = () =>
  screen.getAllByRole("button", { name: /^(Try again|Trying again…)$/ });

test("Try again for a prompt that has not gone: the chat goes back for it, and nothing else is asked", async () => {
  setConversationThread({ setup: setup(), segments: [] });
  act(() => reportChatPhase("code"));
  // New chat.
  setConversationThread(null);
  render(<SetupPromptCard />);
  expect(screen.getByTestId("setup-card-failed").textContent).toContain(
    BRIEF_NOT_SENT,
  );
  // Nothing was built yet.
  expect(screen.queryByText(/What was built so far is kept/)).toBe(null);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
  });
  expect(conversationThread()?.setup.id).toBe(setup().id);
  await act(async () => reportChatPhase("code"));
  // The chat sends the prompt, and says so when it has.
  expect(setupTabState().awaitingFirstTurn).toBe(false);
  expect(screen.queryByTestId("setup-card-failed")).toBe(null);
});

test("a prompt that has not gone, in the chat: nothing is said to be built", () => {
  setConversationThread({ setup: setup(), segments: [] });
  act(() => reportChatPhase("code"));
  // New chat.
  setConversationThread(null);
  render(<Chat />);
  const card = screen.getByTestId("setup-stopped-in-chat").textContent;
  expect(card).toContain("has not been sent to me yet");
  expect(card).not.toContain("What was built is kept");
  expect(screen.queryByText(/I started on the first version/)).toBe(null);
});

const OUT_OF_CREDITS: AICredits = {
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

describe("Try again with code mode off", () => {
  const sent = jest.fn(() => true);
  /** The chat, which sends what is asked. */
  function Surface() {
    const { setAskAssistantImpl } = useAIChatActions();
    useEffect(() => {
      setAskAssistantImpl(sent);
      return () => setAskAssistantImpl(null);
    }, [setAskAssistantImpl]);
    return null;
  }
  beforeEach(() => sent.mockClear());
  const stopped = (where: ReactNode = <SetupPromptCard />) => {
    reportCodeMode({ name: "p1", displayName: "First version", on: false });
    setConversationThread({ setup: setup(), segments: [] });
    noteFirstTurnSent();
    noteTurnEnded({ status: "failed", reason: "Overloaded" }, null);
    render(
      <AIChatActionsProvider isAIChatEnabled isAIChatOnline>
        <Surface />
        {where}
      </AIChatActionsProvider>,
    );
  };
  const tryAgain = () =>
    act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Try again|Trying again/ }),
      );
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
    expect(sent).not.toHaveBeenCalled();
    expect(setupTabState().awaitingFirstTurn).toBe(false);
    await act(async () => reportChatPhase("code"));
    expect(sent).toHaveBeenCalledTimes(1);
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

  test("turning it on is slow: told so, and trying again waits for the same request", async () => {
    const told = jest.spyOn(toast, "error").mockReturnValue(1);
    let answer: (refused: string | null) => void = () => {};
    const turnOn = jest.fn(
      () =>
        new Promise<string | null>((resolve) => {
          answer = resolve;
        }),
    );
    registerCodeModeTurnOn(turnOn);
    stopped();
    await tryAgain();
    expect(setupTabState().askingToBuild).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(told).toHaveBeenCalledTimes(1);
    // It was not refused, and may still come on.
    expect(told.mock.calls[0]?.[0]).toBe("Code mode is not on yet");
    expect(setupTabState().askingToBuild).toBe(false);
    expect(sent).not.toHaveBeenCalled();
    await tryAgain();
    // A second one would save the same changes again.
    expect(turnOn).toHaveBeenCalledTimes(1);
    act(() => reportChatPhase("code"));
    await act(async () => answer(null));
    expect(sent).toHaveBeenCalledTimes(1);
    told.mockRestore();
  });

  const SESSION = "11111111-1111-4111-8111-111111111111";
  const inItsChat = () =>
    act(() =>
      setConversationThread({
        setup: setup(),
        segments: [{ phase: "code", sessionId: SESSION }],
      }),
    );

  test("another tab has the assistant working on it: nothing to press", () => {
    stopped();
    inItsChat();
    const button = () =>
      screen.getByRole<HTMLButtonElement>("button", { name: "Try again" });
    expect(button().disabled).toBe(false);
    act(() => reportWatched({ sessionId: SESSION, running: true }));
    expect(button().disabled).toBe(true);
    expect(screen.getByTestId("setup-card-failed").textContent).toContain(
      "The assistant is working on it.",
    );
    act(() => reportWatched({ sessionId: SESSION, running: false }));
    expect(button().disabled).toBe(false);
  });

  test("another tab got there first, while this one waited: nothing is sent", async () => {
    registerCodeModeTurnOn(() => Promise.resolve(null));
    stopped();
    inItsChat();
    act(() => reportChatPhase("content"));
    await tryAgain();
    act(() => reportWatched({ sessionId: SESSION, running: true }));
    await act(async () => reportChatPhase("code"));
    expect(sent).not.toHaveBeenCalled();
    expect(setupTabState()).toMatchObject({
      awaitingFirstTurn: false,
      askingToBuild: false,
    });
  });

  test("out of credits since it was pressed: nothing is sent, and the card says what helps", async () => {
    registerCodeModeTurnOn(() => Promise.resolve(null));
    stopped();
    inItsChat();
    act(() => reportChatPhase("content"));
    await tryAgain();
    act(() =>
      reportAssistantUnavailable(
        { kind: "out-of-credits", credits: OUT_OF_CREDITS },
        () => {},
      ),
    );
    await act(async () => reportChatPhase("code"));
    expect(sent).not.toHaveBeenCalled();
    expect(setupTabState()).toMatchObject({
      awaitingFirstTurn: false,
      askingToBuild: false,
      closedHere: false,
    });
    expect(screen.getByTestId("setup-card-failed").dataset.stop).toBe(
      "out-of-credits",
    );
  });

  test("pressed on the pill and in the chat: one message, and both wait for it", async () => {
    registerCodeModeTurnOn(() => Promise.resolve(null));
    stopped(
      <>
        <SetupBuildPill />
        <Chat />
      </>,
    );
    expect(again()).toHaveLength(2);
    await act(async () => {
      for (const button of again()) fireEvent.click(button);
    });
    for (const button of again()) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
    await act(async () => reportChatPhase("code"));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(setupTabState()).toMatchObject({
      awaitingFirstTurn: true,
      askingToBuild: false,
    });
  });

  test("could not be sent: the person is told, and can try again", async () => {
    const told = jest.spyOn(toast, "error").mockReturnValue(1);
    registerCodeModeTurnOn(() => Promise.resolve(null));
    act(() => reportChatPhase("code"));
    sent.mockReturnValueOnce(false);
    stopped();
    await tryAgain();
    expect(told).toHaveBeenCalledWith(
      "The assistant could not be asked",
      expect.objectContaining({
        description: expect.stringContaining("Nothing was sent."),
      }),
    );
    expect(setupTabState()).toMatchObject({
      awaitingFirstTurn: false,
      closedHere: false,
      askingToBuild: false,
    });
    await tryAgain();
    expect(sent).toHaveBeenCalledTimes(2);
    expect(setupTabState().awaitingFirstTurn).toBe(true);
    told.mockRestore();
  });

  test("from another chat: the setup's is opened again, and asked once it is there", async () => {
    stopped(<SetupBuildPill />);
    act(() => {
      reportCodeMode({ name: "p1", displayName: "First version", on: true });
      // New chat, which is in place for itself.
      setConversationThread(null);
      reportChatPhase("code");
    });
    await tryAgain();
    expect(sent).not.toHaveBeenCalled();
    expect(conversationThread()?.setup.id).toBe("setup-1");
    await act(async () => reportChatPhase("code"));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  test("the assistant could not start, and another chat is open: Try again goes back to the setup's", async () => {
    const retry = jest.fn();
    stopped(<SetupBuildPill />);
    act(() => {
      reportAssistantUnavailable({ kind: "no-model" }, retry);
      setConversationThread(null);
      reportChatPhase("code");
    });
    await tryAgain();
    expect(retry).toHaveBeenCalledTimes(1);
    expect(conversationThread()?.setup.id).toBe("setup-1");
    expect(setupTabState().chatPhase).toBe(null);
  });

  test("another chat opened, or the setup dismissed, while code mode turns on: nothing is sent", async () => {
    const told = jest.spyOn(toast, "error").mockReturnValue(1);
    let on: () => void = () => {};
    registerCodeModeTurnOn(
      () => new Promise((resolve) => (on = () => resolve(null))),
    );
    stopped(<SetupBuildPill />);
    await tryAgain();
    await act(async () => {
      setConversationThread(null);
      reportChatPhase("code");
      on();
    });
    expect(sent).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledWith(
      "The assistant could not be asked",
      expect.objectContaining({
        description: "Another chat was opened. Nothing was sent.",
      }),
    );
    expect(setupTabState().askingToBuild).toBe(false);

    told.mockClear();
    await tryAgain();
    act(() => leaveSetup("setup-1"));
    await act(async () => {
      reportChatPhase("code");
      on();
    });
    expect(sent).not.toHaveBeenCalled();
    // Their own doing: nothing to tell.
    expect(told).not.toHaveBeenCalled();
    expect(setupTabState()).toMatchObject({
      askingToBuild: false,
      awaitingFirstTurn: false,
    });
    told.mockRestore();
  });

  test("not turned on: nothing is asked, and it is still stopped", async () => {
    registerCodeModeTurnOn(() => Promise.resolve("You may not turn it on."));
    stopped();
    await tryAgain();
    expect(sent).not.toHaveBeenCalled();
    expect(setupTabState().awaitingFirstTurn).toBe(false);
    expect(screen.getByTestId("setup-card-failed")).toBeTruthy();
  });
});
