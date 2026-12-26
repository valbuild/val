/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useThreadInChat } from "./useThreadInChat";
import {
  conversationThread,
  registerThreadRequester,
  reportProposalFacts,
  returnToThreadOfTab,
  setConversationThread,
  type ConversationThread,
  type SetupForStudio,
  type StudioPhase,
  type ThreadQuery,
} from "./conversationThread";
import {
  leaveSetup,
  replaySetupSession,
  reportStudioLocated,
  resetSetupTab,
  setArrivalSetupId,
  setupModeNow,
  setupTabState,
  setupTurnsSeen,
} from "./setupMode";
import { reportCodeMode, resetCodeMode } from "../proposals/codeMode";
import type { ChatMessage } from "../components/AIChat";

/**
 * The chat in a conversation carried on from the setup on val.build
 * (`docs/plans/onboarding-one-conversation.md`): it finds its thread, sends
 * the brief for the person once, moves between the thread's sessions as
 * code mode goes on and off, and shows what came before -- the brief, the
 * setup's progress lines, the earlier sessions and where the site went
 * live. With content that knows nothing of threads, it is an ordinary chat.
 */

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
/** Its own, since earlier parts are kept for the tab. */
const CODE = "44444444-4444-4444-8444-444444444444";

const BRIEF = "A site for my bakery in Bergen";

function setup(over: Partial<SetupForStudio> = {}): SetupForStudio {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: null,
    summary: "A bakery in Bergen.",
    features: [],
    progress: [
      {
        kind: "preset",
        text: "Starting from Shop",
        change: null,
        preset: { id: "shop", name: "Shop" },
      },
      {
        kind: "name",
        text: "Calling it Bergen Bakery",
        change: { label: "Rename", say: "Call the site " },
        name: "Bergen Bakery",
        applied: true,
        reason: null,
      },
      {
        kind: "building",
        text: "Building your site",
        change: null,
        proposal: "p1",
        status: "building",
        reason: null,
      },
    ],
    proposal: { name: "p1", status: "building", reason: null, removing: [] },
    card: null,
    firstVersion: null,
    ...over,
  };
}

function thread(
  segments: ConversationThread["segments"] = [],
  over: Partial<SetupForStudio> = {},
): ConversationThread {
  return { setup: setup(over), segments };
}

/** The code session as `useAI` reads a chat it opens. */
const CODE_SESSION: ChatMessage[] = [
  { id: "u1", role: "user", content: BRIEF, status: "complete" },
  {
    id: "a1",
    role: "assistant",
    content: "I made it warm, and left out the blog.",
    status: "complete",
  },
];

function at(url: string) {
  window.history.replaceState(null, "", url);
}

function content(answer: (query: ThreadQuery) => ConversationThread | null) {
  const asked: ThreadQuery[] = [];
  registerThreadRequester(async (query) => {
    asked.push(query);
    return answer(query);
  });
  return asked;
}

type Props = {
  phase: StudioPhase | null;
  currentSessionId: string | null;
  busy: boolean;
  canSendBrief?: boolean;
};

function chat(initial: Props) {
  const loadSession = jest.fn<void, [string]>();
  const newSession = jest.fn<void, []>();
  const readChat = jest.fn(async (_sessionId: string) => CODE_SESSION);
  const sendBrief = jest.fn<Promise<boolean>, [SetupForStudio, () => boolean]>(
    async () => true,
  );
  const hook = renderHook(
    ({ canSendBrief = true, ...props }: Props) =>
      useThreadInChat({
        ...props,
        canSendBrief,
        loadSession,
        newSession,
        readChat,
        sendBrief,
      }),
    { initialProps: initial },
  );
  return { ...hook, loadSession, newSession, readChat, sendBrief };
}

const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  Object.defineProperty(window, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
});

afterEach(() => {
  registerThreadRequester(null);
  setConversationThread(null);
  reportProposalFacts(new Map(), { url: null, domainsUrl: null });
  resetCodeMode();
  at("/val");
  resetSetupTab();
  // What was dismissed is remembered there.
  window.localStorage.clear();
});

test("arriving from the setup: the brief, its progress, and the brief sent once for the person", async () => {
  at("/val?setup=setup-1&panel=ai");
  const asked = content(() => thread());
  const { result, loadSession, newSession, sendBrief, rerender } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  expect(asked).toEqual([{ setupId: "setup-1" }]);
  const view = result.current.view;
  expect(view?.brief).toMatchObject({ role: "user", content: BRIEF });
  expect(view?.progress.map((line) => [line.text, line.state])).toEqual([
    ["Starting from Shop", "done"],
    ["Calling it Bergen Bakery", "done"],
    ["Building your site", "working"],
  ]);
  expect(view?.progress[1].change).toEqual({
    label: "Rename",
    say: "Call the site ",
  });
  // Nothing was talked about: no welcome, and no phase line for the start.
  expect(view?.welcome).toBe(null);
  expect(view?.current.phaseLine).toBe(null);
  expect(view?.liveStartsWithBrief).toBe(true);
  expect(sendBrief).toHaveBeenCalledTimes(1);
  expect(sendBrief.mock.calls[0][0]).toMatchObject({ brief: BRIEF });
  rerender({ phase: "code", currentSessionId: null, busy: false });
  expect(sendBrief).toHaveBeenCalledTimes(1);
  expect(loadSession).not.toHaveBeenCalled();
  expect(newSession).not.toHaveBeenCalled();
});

test("the brief waits for code mode and for the assistant", async () => {
  at("/val?setup=setup-1");
  content(() => thread());
  const { result, sendBrief, rerender } = chat({
    phase: null,
    currentSessionId: null,
    busy: false,
    canSendBrief: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  rerender({
    phase: "content",
    currentSessionId: null,
    busy: false,
    canSendBrief: true,
  });
  rerender({
    phase: "code",
    currentSessionId: null,
    busy: false,
    canSendBrief: false,
  });
  expect(sendBrief).not.toHaveBeenCalled();
  rerender({
    phase: "code",
    currentSessionId: null,
    busy: false,
    canSendBrief: true,
  });
  expect(sendBrief).toHaveBeenCalledTimes(1);
});

test("the connection is lost while the brief's picture uploads: not sent, so it is sent again when it is back", async () => {
  at("/val?setup=setup-1");
  const asked = content((query) => ("setupId" in query ? thread() : null));
  const { result, sendBrief, rerender } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
    canSendBrief: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  let settle: (sent: boolean) => void = () => {};
  sendBrief.mockImplementationOnce(
    () => new Promise((resolve) => (settle = resolve)),
  );
  const props = { phase: "code" as const, busy: false };
  rerender({ ...props, currentSessionId: null, canSendBrief: true });
  expect(sendBrief).toHaveBeenCalledTimes(1);
  // The upload gives the chat its session, which is the setup's.
  rerender({ ...props, currentSessionId: S1, canSendBrief: true });
  rerender({ ...props, currentSessionId: S1, canSendBrief: false });
  await act(async () => settle(false));
  expect(asked).toEqual([{ setupId: "setup-1" }]);
  expect(result.current.view).not.toBe(null);
  expect(setupTabState().awaitingFirstTurn).toBe(false);
  expect(storage.size).toBe(0);

  rerender({ ...props, currentSessionId: S1, canSendBrief: true });
  expect(sendBrief).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(storage.size).toBe(1));
  rerender({ ...props, currentSessionId: S1, canSendBrief: false });
  rerender({ ...props, currentSessionId: S1, canSendBrief: true });
  expect(sendBrief).toHaveBeenCalledTimes(2);
});

test("the brief does not go into another chat opened while its picture uploads", async () => {
  at("/val?setup=setup-1");
  content(() => thread());
  const { result, sendBrief } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(sendBrief).toHaveBeenCalledTimes(1));
  const wanted = sendBrief.mock.calls[0][1];
  sendBrief.mockClear();
  act(() => result.current.onLoadSession(OTHER));
  expect(wanted()).toBe(false);
});

test("dismissed before the brief went: it does not go once the assistant can take it, nor after its picture", async () => {
  at("/val?setup=setup-1");
  content(() => thread());
  const props = { phase: "code" as const, currentSessionId: null, busy: false };
  const { result, sendBrief, rerender } = chat({
    ...props,
    canSendBrief: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  act(() => leaveSetup("setup-1"));
  rerender({ ...props, canSendBrief: true });
  expect(sendBrief).not.toHaveBeenCalled();
});

test("dismissed while the brief's picture uploads: not wanted any more", async () => {
  at("/val?setup=setup-1");
  content(() => thread());
  const props = { phase: "code" as const, currentSessionId: null, busy: false };
  const { result, sendBrief, rerender } = chat({
    ...props,
    canSendBrief: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  sendBrief.mockImplementationOnce(() => new Promise(() => {}));
  rerender({ ...props, canSendBrief: true });
  expect(sendBrief).toHaveBeenCalledTimes(1);
  const wanted = sendBrief.mock.calls[0][1];
  expect(wanted()).toBe(true);
  act(() => leaveSetup("setup-1"));
  expect(wanted()).toBe(false);
});

describe("the chat leaves before the brief has gone", () => {
  const building = {
    firstVersion: { status: "building" as const, proposal: "p1" },
  };
  const status = () => {
    const mode = setupModeNow();
    return mode.kind === "on" ? mode.status : mode.kind;
  };
  /** Arrived in code mode, with the brief's picture on its way. */
  async function uploading() {
    at("/val?setup=setup-1");
    content((query) => ("setupId" in query ? thread([], building) : null));
    reportCodeMode({ name: "p1", displayName: "First version", on: true });
    const hook = chat({ phase: null, currentSessionId: null, busy: false });
    let settle: (sent: boolean) => void = () => {};
    hook.sendBrief.mockImplementationOnce(
      () => new Promise((resolve) => (settle = resolve)),
    );
    await waitFor(() => expect(hook.result.current.view).not.toBe(null));
    hook.rerender({ phase: "code", currentSessionId: null, busy: false });
    // The upload gives the chat its session.
    hook.rerender({ phase: "code", currentSessionId: S1, busy: false });
    expect(hook.sendBrief).toHaveBeenCalledTimes(1);
    act(() => reportStudioLocated(true));
    expect(status()).toBe("building");
    return { ...hook, settle: (sent: boolean) => settle(sent) };
  }

  test("New chat: stopped, and it goes once the chat is back, also while the first try is on its way", async () => {
    const { result, rerender, sendBrief, settle } = await uploading();
    const wanted = sendBrief.mock.calls[0][1];
    act(() => result.current.onNewSession());
    rerender({ phase: "code", currentSessionId: null, busy: false });
    expect(wanted()).toBe(false);
    expect(status()).toBe("failed");

    act(() => void returnToThreadOfTab());
    expect(status()).toBe("building");
    await act(async () => settle(false));
    expect(sendBrief).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(storage.size).toBe(1));
    expect(status()).toBe("building");
    // Sent, so leaving now leaves it building.
    act(() => result.current.onNewSession());
    expect(status()).toBe("building");
  });

  test("code mode off: not sent without it, stopped, and it goes once it is on", async () => {
    const { rerender, sendBrief, settle } = await uploading();
    const wanted = sendBrief.mock.calls[0][1];
    act(() =>
      reportCodeMode({ name: "p1", displayName: "First version", on: false }),
    );
    rerender({ phase: "content", currentSessionId: S1, busy: false });
    expect(wanted()).toBe(false);
    await act(async () => settle(false));
    expect(sendBrief).toHaveBeenCalledTimes(1);
    expect(status()).toBe("failed");

    act(() =>
      reportCodeMode({ name: "p1", displayName: "First version", on: true }),
    );
    rerender({ phase: "code", currentSessionId: S1, busy: false });
    expect(sendBrief).toHaveBeenCalledTimes(2);
    expect(status()).toBe("building");
  });
});

test("a reload does not send the brief again: before content links it, and after", async () => {
  at("/val?setup=setup-1");
  content(() => thread());
  const first = chat({ phase: "code", currentSessionId: null, busy: false });
  await waitFor(() => expect(first.sendBrief).toHaveBeenCalledTimes(1));
  first.unmount();
  setConversationThread(null);

  // Reloaded before content linked the session: the tab remembers.
  const again = chat({ phase: "code", currentSessionId: null, busy: false });
  await waitFor(() => expect(again.result.current.view).not.toBe(null));
  expect(again.sendBrief).not.toHaveBeenCalled();
  again.unmount();
  setConversationThread(null);

  // A new tab, once content has: the thread's segment says so.
  storage.clear();
  content(() => thread([{ phase: "code", sessionId: S1 }]));
  const later = chat({ phase: "code", currentSessionId: null, busy: false });
  await waitFor(() => expect(later.loadSession).toHaveBeenCalledWith(S1));
  expect(later.sendBrief).not.toHaveBeenCalled();
});

test("arriving from a setup whose conversation has begun opens where it is, and the address loses the setup", async () => {
  at("/val?setup=setup-1");
  content(() => thread([{ phase: "code", sessionId: S1 }]));
  const { result, loadSession, rerender } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(loadSession).toHaveBeenCalledWith(S1));
  rerender({ phase: "code", currentSessionId: S1, busy: false });
  expect(result.current.view?.welcome).toBe(null);
  expect(result.current.view?.liveStartsWithBrief).toBe(true);
  expect(window.location.search).toBe("");
  expect(loadSession).toHaveBeenCalledTimes(1);
});

test("a setup answer with another chat open leaves it, once nothing runs in it", async () => {
  at(`/val?setup=setup-1&session=${OTHER}`);
  content(() => thread());
  const { newSession, rerender } = chat({
    phase: "code",
    currentSessionId: OTHER,
    busy: true,
  });
  await waitFor(() => expect(conversationThread()).not.toBe(null));
  expect(newSession).not.toHaveBeenCalled();
  rerender({ phase: "code", currentSessionId: OTHER, busy: false });
  expect(newSession).toHaveBeenCalledTimes(1);
});

test("code mode turned off: a new session, with the code session above it in the chat's own style", async () => {
  setConversationThread(thread([{ phase: "code", sessionId: CODE }]));
  content(() => null);
  const { result, newSession, rerender, readChat } = chat({
    phase: "code",
    currentSessionId: CODE,
    busy: false,
  });
  expect(newSession).not.toHaveBeenCalled();
  rerender({ phase: "content", currentSessionId: CODE, busy: false });
  expect(newSession).toHaveBeenCalledTimes(1);
  rerender({ phase: "content", currentSessionId: null, busy: false });
  await waitFor(() => {
    const part = result.current.view?.earlier[0];
    expect(part?.kind === "part" && part.messages.kind).toBe("ready");
  });
  expect(readChat).toHaveBeenCalledWith(CODE);
  const view = result.current.view;
  expect(view?.earlier).toEqual([
    {
      kind: "part",
      key: CODE,
      phaseLine: null,
      startsWithBrief: true,
      messages: { kind: "ready", list: CODE_SESSION },
    },
  ]);
  expect(view?.current.phaseLine).toBe("Content");
  expect(view?.liveStartsWithBrief).toBe(false);
  expect(view?.welcome).toMatch(/^Code mode is off/);
});

test("not while a turn runs: the move waits for it to end", () => {
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => null);
  const { newSession, rerender } = chat({
    phase: "content",
    currentSessionId: S1,
    busy: true,
  });
  expect(newSession).not.toHaveBeenCalled();
  rerender({ phase: "content", currentSessionId: S1, busy: false });
  expect(newSession).toHaveBeenCalledTimes(1);
});

test("code mode on again before anything was said goes back to the code session", () => {
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => null);
  const { loadSession, rerender } = chat({
    phase: "content",
    currentSessionId: null,
    busy: false,
  });
  rerender({ phase: "code", currentSessionId: null, busy: false });
  expect(loadSession).toHaveBeenCalledWith(S1);
});

test("nothing moves while the phase is not known: a restored code session stays", () => {
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => null);
  const { newSession, loadSession, rerender } = chat({
    phase: null,
    currentSessionId: S1,
    busy: false,
  });
  rerender({ phase: "code", currentSessionId: S1, busy: false });
  expect(newSession).not.toHaveBeenCalled();
  expect(loadSession).not.toHaveBeenCalled();
});

test("a reload finds the thread by its session", async () => {
  at(`/val?session=${S2}`);
  const asked = content((query) =>
    "sessionId" in query && query.sessionId === S2
      ? thread([
          { phase: "code", sessionId: S1 },
          { phase: "content", sessionId: S2 },
        ])
      : null,
  );
  const { result, loadSession, newSession, sendBrief } = chat({
    phase: "content",
    currentSessionId: S2,
    busy: false,
  });
  await waitFor(() =>
    expect(result.current.view?.earlier.map((item) => item.key)).toEqual([S1]),
  );
  expect(asked).toEqual([{ sessionId: S2 }]);
  expect(result.current.view?.current.phaseLine).toBe("Content");
  expect(result.current.view?.welcome).toBe(null);
  expect(loadSession).not.toHaveBeenCalled();
  expect(newSession).not.toHaveBeenCalled();
  expect(sendBrief).not.toHaveBeenCalled();
});

test("code mode off before anything is sent: the address names the setup, and a reload finds the thread by it", async () => {
  at(`/val?session=${S1}`);
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => thread([{ phase: "code", sessionId: S1 }]));
  const first = chat({ phase: "code", currentSessionId: S1, busy: false });
  expect(new URL(window.location.href).searchParams.get("setup")).toBe(null);
  first.rerender({ phase: "content", currentSessionId: S1, busy: false });
  expect(first.newSession).toHaveBeenCalledTimes(1);
  // `newSession` takes `?session=` out (`onSessionCleared`).
  at("/val");
  first.rerender({ phase: "content", currentSessionId: null, busy: false });
  expect(new URL(window.location.href).searchParams.get("setup")).toBe(
    "setup-1",
  );
  first.unmount();

  // The reload.
  setConversationThread(null);
  const again = chat({ phase: "content", currentSessionId: null, busy: false });
  await waitFor(() =>
    expect(again.result.current.view?.earlier.map((item) => item.key)).toEqual([
      S1,
    ]),
  );
  expect(again.loadSession).not.toHaveBeenCalled();
  expect(again.sendBrief).not.toHaveBeenCalled();
  expect(again.result.current.view?.welcome).toMatch(/^Code mode is off/);
});

describe("opened from the list of proposals, with no setup in the address", () => {
  const building = (proposal: string) =>
    thread([], {
      card: { closed: false },
      firstVersion: { status: "building", proposal },
    });
  const nothingOpen = { phase: null, currentSessionId: null, busy: false };

  test("asked for by the proposal, once it is known, and once", async () => {
    const asked = content(() => building("p1"));
    const { rerender } = chat(nothingOpen);
    expect(asked).toEqual([]);
    act(() => reportCodeMode({ name: "p1", displayName: "P", on: false }));
    await waitFor(() => expect(conversationThread()).toEqual(building("p1")));
    // The address says so from here on, so a reload starts in it.
    expect(new URL(window.location.href).searchParams.get("setup")).toBe(
      "setup-1",
    );
    act(() => reportCodeMode({ name: "p1", displayName: "P", on: true }));
    rerender({ ...nothingOpen, phase: "code" });
    expect(asked).toEqual([{ proposal: "p1" }]);
  });

  test("a first version that is ready is an ordinary proposal, with no chat opened", async () => {
    reportCodeMode({ name: "p1", displayName: "P", on: true });
    const asked = content(() =>
      thread([{ phase: "code", sessionId: S1 }], {
        firstVersion: { status: "ready", proposal: "p1" },
      }),
    );
    const { result, loadSession } = chat({ ...nothingOpen, phase: "code" });
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(async () => {});
    expect(conversationThread()).toBe(null);
    expect(result.current.view).toBe(null);
    expect(loadSession).not.toHaveBeenCalled();
  });

  test("content that does not know the question: as before", async () => {
    reportCodeMode({ name: "p1", displayName: "P", on: true });
    const asked = content(() => null);
    const { result, sendBrief } = chat({ ...nothingOpen, phase: "code" });
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(async () => {});
    expect(result.current.view).toBe(null);
    expect(sendBrief).not.toHaveBeenCalled();
  });

  test("not with a chat open, nor after New chat", async () => {
    reportCodeMode({ name: "p1", displayName: "P", on: true });
    const asked = content(() => null);
    const { result, rerender } = chat({
      phase: "code",
      currentSessionId: OTHER,
      busy: false,
    });
    await waitFor(() => expect(asked).toEqual([{ sessionId: OTHER }]));
    act(() => result.current.onNewSession());
    rerender({ ...nothingOpen, phase: "code" });
    await act(async () => {});
    expect(asked).toEqual([{ sessionId: OTHER }]);
  });
});

test("a first version made ready by a retry, opened again: the retry's steps count, though its chat was read before the thread was known", async () => {
  setArrivalSetupId(null);
  reportCodeMode({ name: "p1", displayName: "P", on: true });
  at(`/val?session=${S2}`);
  content(() =>
    thread(
      [
        { phase: "code", sessionId: S1 },
        { phase: "code", sessionId: S2 },
      ],
      { firstVersion: { status: "ready", proposal: "p1" } },
    ),
  );
  const report = (args: unknown) => ({
    kind: "tool_call" as const,
    seq: 1,
    turnId: "t1",
    iteration: 1,
    toolCallId: "c1",
    name: "report_build_steps",
    arguments: args,
  });
  const step = (id: string) => ({ id, doing: id, done: id });
  const reports: Record<string, unknown[]> = {
    [S1]: [{ steps: [step("hero"), step("menu")] }, { done: "hero" }],
    [S2]: [{ done: "menu" }],
  };
  const { readChat } = chat({
    phase: "code",
    currentSessionId: S2,
    busy: false,
  });
  // As `useAI` reads a chat.
  readChat.mockImplementation(async (sessionId) => {
    replaySetupSession(
      sessionId,
      { complete: true, entries: (reports[sessionId] ?? []).map(report) },
      setupTurnsSeen(),
    );
    return CODE_SESSION;
  });
  await waitFor(() =>
    expect(setupModeNow()).toMatchObject({
      status: "ready",
      steps: [{ id: "hero" }, { id: "menu" }],
    }),
  );
  await waitFor(() => expect(setupTabState().partsRead.size).toBe(2));
  expect(setupTabState().build.finished.size).toBe(2);
});

describe("whether the chat is in the part it goes on in (`chatPhase`)", () => {
  const code = { phase: "code" as const, sessionId: S1 };
  const words = { phase: "content" as const, sessionId: S2 };
  const phaseNow = () => setupTabState().chatPhase;

  test("not while it moves to a new part, then there", () => {
    setConversationThread(thread([code, words]));
    const props = { phase: "content" as const, busy: false };
    const { rerender, newSession, unmount } = chat({
      ...props,
      currentSessionId: S2,
    });
    expect(phaseNow()).toBe("content");
    rerender({ phase: "code", currentSessionId: S2, busy: false });
    expect(newSession).toHaveBeenCalled();
    expect(phaseNow()).toBe(null);
    rerender({ phase: "code", currentSessionId: null, busy: false });
    expect(phaseNow()).toBe("code");
    unmount();
    expect(phaseNow()).toBe(null);
  });

  test("not while its part loads; a part that could not be loaded leaves a new one", () => {
    setConversationThread(thread([code]));
    const { rerender, loadSession } = chat({
      phase: "code",
      currentSessionId: null,
      busy: false,
    });
    expect(loadSession).toHaveBeenCalledWith(S1);
    expect(phaseNow()).toBe(null);
    rerender({ phase: "code", currentSessionId: S1, busy: true });
    expect(phaseNow()).toBe(null);
    rerender({ phase: "code", currentSessionId: null, busy: false });
    expect(phaseNow()).toBe("code");
  });
});

test("content without threads: an ordinary chat", async () => {
  at(`/val?setup=setup-1`);
  const asked = content(() => null);
  const { result, sendBrief } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(asked).toHaveLength(1));
  expect(result.current.view).toBe(null);
  expect(sendBrief).not.toHaveBeenCalled();
});

test("New chat, or another chat from the list, leaves the thread", () => {
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => null);
  const { result, newSession, loadSession } = chat({
    phase: "code",
    currentSessionId: S1,
    busy: false,
  });
  act(() => result.current.onLoadSession(S1));
  expect(conversationThread()).not.toBe(null);
  act(() => result.current.onLoadSession(OTHER));
  expect(conversationThread()).toBe(null);
  expect(loadSession).toHaveBeenLastCalledWith(OTHER);
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  act(() => result.current.onNewSession());
  expect(conversationThread()).toBe(null);
  expect(newSession).toHaveBeenCalled();
});

describe("asked back into the thread it left", () => {
  test("another chat is left for the setup's, and only then is it in place", async () => {
    setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
    content(() => null);
    const { result, rerender, loadSession } = chat({
      phase: "code",
      currentSessionId: S1,
      busy: false,
    });
    act(() => result.current.onLoadSession(OTHER));
    const there = { phase: "code" as const, busy: false };
    rerender({ ...there, currentSessionId: OTHER });
    await act(async () => {});
    expect(setupTabState().chatPhase).toBe("code");
    act(() => void returnToThreadOfTab());
    expect(loadSession).toHaveBeenLastCalledWith(S1);
    expect(setupTabState().chatPhase).toBe(null);
    rerender({ ...there, currentSessionId: S1 });
    await act(async () => {});
    expect(setupTabState().chatPhase).toBe("code");
    expect(conversationThread()?.setup.id).toBe("setup-1");
  });

  test("with the last part of the other phase: a new part, not the other chat", () => {
    setConversationThread(thread([{ phase: "content", sessionId: S1 }]));
    content(() => null);
    const { result, rerender, newSession } = chat({
      phase: "content",
      currentSessionId: S1,
      busy: false,
    });
    act(() => result.current.onLoadSession(OTHER));
    rerender({ phase: "code", currentSessionId: OTHER, busy: false });
    act(() => void returnToThreadOfTab());
    expect(newSession).toHaveBeenCalledTimes(1);
    expect(setupTabState().chatPhase).toBe(null);
    rerender({ phase: "code", currentSessionId: null, busy: false });
    expect(setupTabState().chatPhase).toBe("code");
  });
});

test("New chat before the first message takes the setup out, and a late answer does not bring the thread back", async () => {
  at("/val?setup=setup-1");
  let answer: (found: ConversationThread | null) => void = () => {};
  registerThreadRequester(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const { result, sendBrief } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  act(() => result.current.onNewSession());
  expect(new URL(window.location.href).searchParams.get("setup")).toBe(null);
  await act(async () => answer(thread()));
  expect(conversationThread()).toBe(null);
  expect(result.current.view).toBe(null);
  expect(sendBrief).not.toHaveBeenCalled();
});

test("a session that was current again is read again once it is earlier", async () => {
  const AGAIN = "55555555-5555-4555-8555-555555555555";
  setConversationThread(thread([{ phase: "code", sessionId: AGAIN }]));
  content(() => null);
  const { result, rerender, readChat } = chat({
    phase: "content",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => {
    const part = result.current.view?.earlier[0];
    expect(part?.kind === "part" && part.messages.kind).toBe("ready");
  });
  expect(readChat).toHaveBeenCalledTimes(1);
  // Code mode on again: back in that session, which can change now.
  rerender({ phase: "code", currentSessionId: AGAIN, busy: false });
  rerender({ phase: "content", currentSessionId: null, busy: false });
  await waitFor(() => expect(readChat).toHaveBeenCalledTimes(2));
});

test("the building line turns to a tick when the proposal's first version is built", () => {
  setConversationThread(thread([{ phase: "code", sessionId: S1 }]));
  content(() => null);
  const { result } = chat({ phase: "code", currentSessionId: S1, busy: false });
  act(() =>
    reportProposalFacts(new Map([["p1", { built: false, published: false }]]), {
      url: null,
      domainsUrl: null,
    }),
  );
  expect(result.current.view?.progress[2].state).toBe("working");
  act(() =>
    reportProposalFacts(new Map([["p1", { built: true, published: false }]]), {
      url: null,
      domainsUrl: null,
    }),
  );
  expect(result.current.view?.progress[2].state).toBe("done");
});

test("published: a line with the site's address and the way to a domain of its own, after the code session that published it", async () => {
  setConversationThread(
    thread([
      { phase: "code", sessionId: CODE },
      { phase: "content", sessionId: S2 },
    ]),
  );
  content(() => null);
  const { result, rerender } = chat({
    phase: "code",
    currentSessionId: CODE,
    busy: false,
  });
  // Still in the code session: after its messages.
  setConversationThread(thread([{ phase: "code", sessionId: CODE }]));
  act(() =>
    reportProposalFacts(new Map([["p1", { built: true, published: true }]]), {
      url: "https://f3a9c21.valstart.dev",
      domainsUrl: "https://admin.val.build/~/acme/bakery/domains",
    }),
  );
  expect(result.current.view?.after).toEqual([
    {
      kind: "published",
      key: "published",
      address: "https://f3a9c21.valstart.dev",
      domainsUrl: "https://admin.val.build/~/acme/bakery/domains",
    },
  ]);
  // Then in content: between the code session and the content line.
  act(() =>
    setConversationThread(
      thread([
        { phase: "code", sessionId: CODE },
        { phase: "content", sessionId: S2 },
      ]),
    ),
  );
  rerender({ phase: "content", currentSessionId: S2, busy: false });
  await waitFor(() =>
    expect(result.current.view?.earlier.map((item) => item.kind)).toEqual([
      "part",
      "published",
    ]),
  );
  expect(result.current.view?.after).toEqual([]);
  expect(result.current.view?.current.phaseLine).toBe("Content");
});

test("a choice that could not be made says why; a build that could not start says so", () => {
  setConversationThread(
    thread([], {
      progress: [
        {
          kind: "look",
          text: "Warm colours",
          change: { label: "Change", say: "Change the colours to " },
          swatches: ["#fff8f0", "#b5542c", "#2c6cb5"],
          applied: false,
          reason: "The site has no theme to set.",
        },
        {
          kind: "building",
          text: "Building your site",
          change: null,
          proposal: null,
          status: "failed",
          reason: "Code mode is off for this site.",
        },
      ],
    }),
  );
  content(() => null);
  const { result } = chat({
    phase: "content",
    currentSessionId: null,
    busy: false,
  });
  expect(result.current.view?.progress).toEqual([
    {
      key: "look-0",
      text: "Warm colours",
      state: "skipped",
      detail: "The site has no theme to set.",
      swatches: ["#fff8f0", "#b5542c", "#2c6cb5"],
      change: { label: "Change", say: "Change the colours to " },
    },
    {
      key: "building-1",
      text: "Building your site",
      state: "failed",
      detail: "Code mode is off for this site.",
      swatches: [],
      change: null,
    },
  ]);
});
