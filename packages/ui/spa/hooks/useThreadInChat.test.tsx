/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useThreadInChat } from "./useThreadInChat";
import {
  conversationThread,
  registerThreadRequester,
  setConversationThread,
  type ConversationThread,
  type StudioPhase,
  type ThreadQuery,
} from "./conversationThread";
import type {
  AIMessagesResponse,
  AITranscriptResponse,
} from "../components/ValProvider";

/**
 * The chat in a conversation carried on from the setup on val.build
 * (`docs/plans/onboarding-one-conversation.md`): it finds its thread, moves
 * between the thread's sessions as code mode goes on and off, and shows
 * what came before. With content that knows nothing of threads, it is an
 * ordinary chat.
 */

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
/** Its own, since transcripts are kept for the tab. */
const CODE = "44444444-4444-4444-8444-444444444444";

function thread(
  segments: ConversationThread["segments"] = [],
): ConversationThread {
  return {
    setup: {
      id: "setup-1",
      summary: "A bakery in Bergen.",
      features: [],
      messages: [
        { role: "user", text: "A site for my bakery" },
        { role: "assistant", text: "Here is one to start from." },
      ],
      proposal: { name: "p1", status: "building", reason: null, removing: [] },
    },
    segments,
  };
}

const TRANSCRIPT: AITranscriptResponse = {
  complete: true,
  entries: [
    {
      kind: "user",
      seq: 1,
      turnId: "t1",
      from: "person",
      messageId: null,
      content: "Make the header blue",
      authorId: null,
    },
    {
      kind: "text",
      seq: 2,
      turnId: "t1",
      iteration: 0,
      text: "Done.",
      partial: false,
    },
  ],
};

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
};

const MESSAGES: AIMessagesResponse = {
  messages: [
    { role: "user", content: "Make the footer dark" },
    { role: "assistant", content: "The footer is dark now." },
  ],
};

function chat(
  initial: Props,
  transcript: (
    sessionId: string,
  ) => Promise<AITranscriptResponse | null> = async () => TRANSCRIPT,
) {
  const loadSession = jest.fn<void, [string]>();
  const newSession = jest.fn<void, []>();
  const readTranscript = jest.fn(transcript);
  const readMessages = jest.fn(async (_sessionId: string) => MESSAGES);
  const hook = renderHook(
    (props: Props) =>
      useThreadInChat({
        ...props,
        loadSession,
        newSession,
        readTranscript,
        readMessages,
      }),
    { initialProps: initial },
  );
  return { ...hook, loadSession, newSession, readTranscript, readMessages };
}

afterEach(() => {
  registerThreadRequester(null);
  setConversationThread(null);
  at("/val");
});

test("arriving from the setup: its messages above, a welcome, and nothing moved", async () => {
  at("/val?setup=setup-1&panel=ai");
  const asked = content(() => thread());
  const { result, loadSession, newSession } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  expect(asked).toEqual([{ setupId: "setup-1" }]);
  const view = result.current.view;
  expect(view?.earlier.map((part) => part.label)).toEqual([
    "Set up on val.build",
  ]);
  expect(view?.earlier[0].messages).toEqual({
    kind: "ready",
    list: [
      { id: "setup-0", role: "user", text: "A site for my bakery", tools: 0 },
      {
        id: "setup-1",
        role: "assistant",
        text: "Here is one to start from.",
        tools: 0,
      },
    ],
  });
  expect(view?.current.label).toBe("Code mode");
  expect(view?.welcome).toMatch(/building the changes/);
  expect(loadSession).not.toHaveBeenCalled();
  expect(newSession).not.toHaveBeenCalled();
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
  expect(window.location.search).toBe("");
  expect(loadSession).toHaveBeenCalledTimes(1);
});

test("the setup wins over another chat the tab had open", async () => {
  at(`/val?setup=setup-1&session=${OTHER}`);
  content(() => thread());
  const { newSession } = chat({
    phase: "code",
    currentSessionId: OTHER,
    busy: false,
  });
  await waitFor(() => expect(newSession).toHaveBeenCalledTimes(1));
  expect(conversationThread()?.setup.id).toBe("setup-1");
});

test("code mode turned off: a new session, with the code session above it, compact", async () => {
  setConversationThread(thread([{ phase: "code", sessionId: CODE }]));
  content(() => null);
  const { result, newSession, rerender, readTranscript } = chat({
    phase: "code",
    currentSessionId: CODE,
    busy: false,
  });
  expect(newSession).not.toHaveBeenCalled();
  rerender({ phase: "content", currentSessionId: CODE, busy: false });
  expect(newSession).toHaveBeenCalledTimes(1);
  rerender({ phase: "content", currentSessionId: null, busy: false });
  await waitFor(() =>
    expect(result.current.view?.earlier[1]?.messages.kind).toBe("ready"),
  );
  expect(readTranscript).toHaveBeenCalledWith(CODE);
  const view = result.current.view;
  expect(view?.earlier.map((part) => part.label)).toEqual([
    "Set up on val.build",
    "Code mode",
  ]);
  expect(view?.earlier[1].messages).toEqual({
    kind: "ready",
    list: [
      { id: "user-1", role: "user", text: "Make the header blue", tools: 0 },
      { id: "assistant-2", role: "assistant", text: "Done.", tools: 0 },
    ],
  });
  expect(view?.current.label).toBe("Content");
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
  const { result, loadSession, newSession } = chat({
    phase: "content",
    currentSessionId: S2,
    busy: false,
  });
  await waitFor(() =>
    expect(result.current.view?.earlier.map((part) => part.label)).toEqual([
      "Set up on val.build",
      "Code mode",
    ]),
  );
  expect(asked).toEqual([{ sessionId: S2 }]);
  expect(result.current.view?.welcome).toBe(null);
  expect(loadSession).not.toHaveBeenCalled();
  expect(newSession).not.toHaveBeenCalled();
});

test("content without threads: an ordinary chat", async () => {
  at(`/val?setup=setup-1`);
  const asked = content(() => null);
  const { result } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(asked).toHaveLength(1));
  expect(result.current.view).toBe(null);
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

test("New chat after arriving from the setup stays a new chat", async () => {
  at("/val?setup=setup-1");
  const asked = content(() => thread());
  const { result, rerender } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() => expect(result.current.view).not.toBe(null));
  // The first message makes the thread's first session.
  act(() => setConversationThread(thread([{ phase: "code", sessionId: S1 }])));
  rerender({ phase: "code", currentSessionId: S1, busy: false });
  act(() => result.current.onNewSession());
  rerender({ phase: "code", currentSessionId: null, busy: false });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(asked).toEqual([{ setupId: "setup-1" }]);
  expect(conversationThread()).toBe(null);
  expect(result.current.view).toBe(null);
});

// ---------------------------------------------------------------------------
// From review (valbuild/val#1168)
// ---------------------------------------------------------------------------

test("a setup answer with another chat open leaves it only once nothing runs in it", async () => {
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
    expect(
      again.result.current.view?.earlier.map((part) => part.label),
    ).toEqual(["Set up on val.build", "Code mode"]),
  );
  expect(again.loadSession).not.toHaveBeenCalled();
  expect(again.result.current.view?.welcome).toMatch(/^Code mode is off/);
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
  const { result } = chat({
    phase: "code",
    currentSessionId: null,
    busy: false,
  });
  act(() => result.current.onNewSession());
  expect(new URL(window.location.href).searchParams.get("setup")).toBe(null);
  await act(async () => answer(thread()));
  expect(conversationThread()).toBe(null);
  expect(result.current.view).toBe(null);
});

test("a session that was current again is read again once it is earlier", async () => {
  const AGAIN = "55555555-5555-4555-8555-555555555555";
  setConversationThread(thread([{ phase: "code", sessionId: AGAIN }]));
  content(() => null);
  const { result, rerender, readTranscript } = chat({
    phase: "content",
    currentSessionId: null,
    busy: false,
  });
  await waitFor(() =>
    expect(result.current.view?.earlier[1]?.messages.kind).toBe("ready"),
  );
  expect(readTranscript).toHaveBeenCalledTimes(1);
  // Code mode on again: back in that session, which can change now.
  rerender({ phase: "code", currentSessionId: AGAIN, busy: false });
  rerender({ phase: "content", currentSessionId: null, busy: false });
  await waitFor(() => expect(readTranscript).toHaveBeenCalledTimes(2));
});

test("an earlier part whose transcript is not whole is drawn from its messages", async () => {
  const PARTIAL = "66666666-6666-4666-8666-666666666666";
  const NONE = "77777777-7777-4777-8777-777777777777";
  setConversationThread(
    thread([
      { phase: "code", sessionId: PARTIAL },
      { phase: "content", sessionId: NONE },
    ]),
  );
  content(() => null);
  const { result, readMessages } = chat(
    { phase: "code", currentSessionId: null, busy: false },
    async (sessionId) =>
      sessionId === PARTIAL ? { complete: false, entries: [] } : null,
  );
  await waitFor(() => expect(readMessages).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(result.current.view?.earlier[2]?.messages).toEqual({
      kind: "ready",
      list: [
        {
          id: "message-0",
          role: "user",
          text: "Make the footer dark",
          tools: 0,
        },
        {
          id: "message-1",
          role: "assistant",
          text: "The footer is dark now.",
          tools: 0,
        },
      ],
    }),
  );
});
