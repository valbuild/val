/** @jest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { createValClient } from "@valbuild/shared/internal";
import type { AICredits } from "../components/aiCreditsModel";
import { CREDITS_WAIT_MS, useAIWebSocket } from "./useAIWebSocket";

/** The content service's socket, answered by the test. */
class FakeSocket {
  static readonly OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = 0;
  sent: { type: string; id: string }[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeSocket.last = this;
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

/** What jsdom does not have, as far as `createValClient` reads it. */
class JsonResponse {
  readonly status: number;
  readonly headers = new Headers({ "Content-Type": "application/json" });
  constructor(
    private readonly body: string,
    init: { status: number },
  ) {
    this.status = init.status;
  }
  json() {
    return Promise.resolve(JSON.parse(this.body));
  }
}

const SPENT: AICredits = {
  active: true,
  available: false,
  percentLeft: 0,
  level: "out",
  reason: "spent",
  spentByPhase: { setup: 4, code: 96, content: 0 },
  actions: {
    upgrade: null,
    ownKey: { label: "Use your own key", url: "https://admin.val.build/key" },
  },
};

const real = {
  WebSocket: globalThis.WebSocket,
  Response: globalThis.Response,
};
function setGlobals(values: { WebSocket: unknown; Response: unknown }) {
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
}
beforeEach(() => {
  jest.useFakeTimers();
  FakeSocket.last = null;
  setGlobals({ WebSocket: FakeSocket, Response: JsonResponse });
});
afterEach(() => {
  jest.useRealTimers();
  setGlobals(real);
});

/** Connected, with the question about free AI on its way. */
async function connected() {
  const client = createValClient("/api/val", null, {
    fetch: async () =>
      new Response(
        JSON.stringify({ nonce: "n", wsUrl: "wss://content.example/ws" }),
        { status: 200 },
      ),
  });
  const hook = renderHook(() => useAIWebSocket(true, client));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  const socket = FakeSocket.last;
  if (socket === null) throw new Error("No socket was opened");
  act(() => {
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
  });
  /** The latest question about the credits. */
  const asked = () => {
    const id = socket.sent
      .filter((m) => m.type === "ai_get_credits")
      .at(-1)?.id;
    if (id === undefined) throw new Error("The credits were not asked for");
    return id;
  };
  const answer = (message: object) =>
    act(() => socket.onmessage?.({ data: JSON.stringify(message) }));
  return { hook, id: asked(), asked, answer };
}

describe("whether the person's free AI is known", () => {
  test("not from connecting to the answer, and then with it", async () => {
    const { hook, id, answer } = await connected();
    expect(hook.result.current).toMatchObject({
      isConnected: true,
      credits: null,
      creditsKnown: false,
    });
    answer({ type: "ai_credits", id, credits: SPENT });
    expect(hook.result.current).toMatchObject({
      credits: SPENT,
      creditsKnown: true,
    });
  });

  test("a service that does not know the question: its error is the answer", async () => {
    const { hook, id, answer } = await connected();
    answer({ type: "ai_error", id: "another", message: "Overloaded" });
    expect(hook.result.current.creditsKnown).toBe(false);
    answer({ type: "ai_error", id, message: "Unknown message" });
    expect(hook.result.current).toMatchObject({
      credits: null,
      creditsKnown: true,
    });
  });

  test("a late answer to an earlier question is not the answer", async () => {
    const { hook, id, asked, answer } = await connected();
    // Asked again before that one is answered, as when the tab is seen again.
    await act(async () => {
      await hook.result.current.refreshModels();
    });
    expect(asked()).not.toBe(id);
    answer({ type: "ai_credits", id, credits: null });
    answer({ type: "ai_error", id, message: "Unknown message" });
    expect(hook.result.current.creditsKnown).toBe(false);
    answer({ type: "ai_credits", id: asked(), credits: SPENT });
    // Nor does it undo the latest one.
    answer({ type: "ai_credits", id, credits: null });
    expect(hook.result.current).toMatchObject({
      credits: SPENT,
      creditsKnown: true,
    });
  });

  test("what a running turn says of them is kept, and is not the answer", async () => {
    const { hook, answer } = await connected();
    answer({ type: "ai_credits", id: "a-turn", credits: SPENT });
    expect(hook.result.current).toMatchObject({
      credits: SPENT,
      creditsKnown: false,
    });
  });

  test("asked for again: told once it is answered, or that it was not", async () => {
    const { hook, asked, answer } = await connected();
    const again = async () => {
      const told = jest.fn();
      await act(async () => {
        void hook.result.current.refreshModels({ credits: true }).then(told);
      });
      return told;
    };
    const answered = await again();
    expect(answered).not.toHaveBeenCalled();
    answer({ type: "ai_credits", id: asked(), credits: SPENT });
    await act(async () => {});
    expect(answered).toHaveBeenCalledWith(true);

    const late = await again();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(CREDITS_WAIT_MS);
    });
    expect(late).toHaveBeenCalledWith(false);

    if (FakeSocket.last !== null) FakeSocket.last.readyState = 3;
    // Nothing to ask it on.
    expect(await again()).toHaveBeenCalledWith(false);
  });

  test("a service that never answers is not waited for for ever", async () => {
    const { hook } = await connected();
    act(() => {
      jest.advanceTimersByTime(CREDITS_WAIT_MS - 1);
    });
    expect(hook.result.current.creditsKnown).toBe(false);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(hook.result.current.creditsKnown).toBe(true);
  });
});
