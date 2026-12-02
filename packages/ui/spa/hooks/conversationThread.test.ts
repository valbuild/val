import type { AITranscriptEntry } from "@valbuild/shared/internal";
import {
  compactMessages,
  compactTranscript,
  conversationThread,
  createThreadRequests,
  type AIGetThreadMessage,
  noteThreadSessionBorn,
  parseConversationThread,
  promptThreadFields,
  studioPhase,
  readThread,
  registerThreadRequester,
  setConversationThread,
  threadPosition,
  threadPromptFields,
  threadWelcome,
  type ConversationThread,
} from "./conversationThread";

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";

function thread(
  segments: ConversationThread["segments"] = [],
): ConversationThread {
  return {
    setup: {
      id: "setup-1",
      summary: "A bakery in Bergen, warm colours, no blog.",
      features: ["menu", "contact"],
      messages: [
        { role: "user", text: "A site for my bakery" },
        { role: "assistant", text: "Here is one to start from." },
      ],
      proposal: { name: "p1", status: "building", reason: null, removing: [] },
    },
    segments,
  };
}

describe("a thread as content sends it", () => {
  test("is read, without the spec, which is the model's", () => {
    const parsed = parseConversationThread({
      setup: {
        id: "setup-1",
        summary: "A bakery",
        spec: { template: "full" },
        features: ["menu"],
        messages: [
          { role: "user", text: "A site for my bakery" },
          { role: "assistant", content: "Here is one." },
          { role: "tool", text: "left out" },
          "left out too",
        ],
        proposal: {
          name: null,
          status: "failed",
          reason: "Code mode is off for this site.",
          removing: ["Blog"],
        },
      },
      segments: [{ phase: "code", sessionId: S1 }, { phase: "setup" }],
    });
    expect(parsed).toEqual({
      setup: {
        id: "setup-1",
        summary: "A bakery",
        features: ["menu"],
        messages: [
          { role: "user", text: "A site for my bakery" },
          { role: "assistant", text: "Here is one." },
        ],
        proposal: {
          name: null,
          status: "failed",
          reason: "Code mode is off for this site.",
          removing: ["Blog"],
        },
      },
      segments: [{ phase: "code", sessionId: S1 }],
    });
  });

  test("a setup that needed no build has no proposal", () => {
    expect(
      parseConversationThread({ setup: { id: "s" }, segments: [] })?.setup,
    ).toEqual({
      id: "s",
      summary: "",
      features: [],
      messages: [],
      proposal: null,
    });
  });

  test("anything else is no thread, never an error", () => {
    expect(parseConversationThread(null)).toBe(null);
    expect(parseConversationThread({ segments: [] })).toBe(null);
    expect(parseConversationThread("thread")).toBe(null);
  });
});

describe("where the chat is in a thread", () => {
  test("before anything is said in the Studio, the first prompt names the setup", () => {
    expect(threadPosition(thread(), "code")).toEqual({
      kind: "first",
      setupId: "setup-1",
    });
    expect(threadPromptFields(thread(), "code")).toEqual({ setup: "setup-1" });
  });

  test("in the same phase, the last session carries on, and its prompts name nothing", () => {
    const t = thread([{ phase: "code", sessionId: S1 }]);
    expect(threadPosition(t, "code")).toEqual({
      kind: "segment",
      sessionId: S1,
    });
    expect(threadPromptFields(t, "code")).toEqual({});
  });

  test("code mode turned off: a new session, which carries the last one on", () => {
    const t = thread([{ phase: "code", sessionId: S1 }]);
    expect(threadPosition(t, "content")).toEqual({
      kind: "continue",
      continues: S1,
    });
    expect(threadPromptFields(t, "content")).toEqual({ continues: S1 });
  });

  test("and on again: a third, after the second", () => {
    const t = thread([
      { phase: "code", sessionId: S1 },
      { phase: "content", sessionId: S2 },
    ]);
    expect(threadPromptFields(t, "code")).toEqual({ continues: S2 });
  });

  test("no thread: an ordinary chat, whose prompt names nothing", () => {
    expect(threadPromptFields(null, "code")).toEqual({});
  });
});

describe("what a prompt carries for the thread", () => {
  test("the first prompt of a session not in the thread, even one an image upload minted", () => {
    expect(promptThreadFields(thread(), S1, "code")).toEqual({
      setup: "setup-1",
    });
    expect(
      promptThreadFields(
        thread([{ phase: "code", sessionId: S1 }]),
        S2,
        "content",
      ),
    ).toEqual({ continues: S1 });
  });

  test("nothing once the session is in the thread, or with no thread", () => {
    expect(
      promptThreadFields(
        thread([{ phase: "code", sessionId: S1 }]),
        S1,
        "code",
      ),
    ).toEqual({});
    expect(promptThreadFields(null, S1, "code")).toEqual({});
  });
});

describe("the thread the chat is in", () => {
  afterEach(() => setConversationThread(null));

  test("takes a session born in it as its next part, once", () => {
    setConversationThread(thread());
    noteThreadSessionBorn(S1, "code");
    noteThreadSessionBorn(S1, "code");
    expect(conversationThread()?.segments).toEqual([
      { phase: "code", sessionId: S1 },
    ]);
  });

  test("a session born outside a thread is nobody's", () => {
    noteThreadSessionBorn(S1, "code");
    expect(conversationThread()).toBe(null);
  });
});

describe("reading a thread", () => {
  afterEach(() => registerThreadRequester(null));

  test("waits for the socket, then asks it", async () => {
    const reading = readThread({ setupId: "setup-1" }, 1_000);
    registerThreadRequester(async (query) =>
      "setupId" in query ? thread() : null,
    );
    await expect(reading).resolves.toEqual(thread());
  });

  test("is no thread when the socket never comes", async () => {
    jest.useFakeTimers();
    try {
      const reading = readThread({ setupId: "setup-1" }, 1_000);
      jest.advanceTimersByTime(1_001);
      await expect(reading).resolves.toBe(null);
    } finally {
      jest.useRealTimers();
    }
  });

  test("is no thread when asking fails", async () => {
    registerThreadRequester(() => Promise.reject(new Error("closed")));
    await expect(readThread({ sessionId: S1 }, 1_000)).resolves.toBe(null);
  });
});

describe("what the assistant says first", () => {
  test("says where the changes are, while they build and once they are built", () => {
    expect(threadWelcome(thread().setup, "code")).toMatch(
      /building the changes .* nothing on your site changes until you publish/,
    );
    expect(
      threadWelcome(
        {
          ...thread().setup,
          proposal: { name: "p1", status: "other", reason: null, removing: [] },
        },
        "code",
      ),
    ).toMatch(/built in a proposal/);
  });

  test("a proposal that could not be opened: the site is made, and why not the changes", () => {
    expect(
      threadWelcome(
        {
          ...thread().setup,
          proposal: {
            name: null,
            status: "failed",
            reason: "Code mode is off for this site.",
            removing: [],
          },
        },
        "code",
      ),
    ).toMatch(
      /ready, made from the closest pre-made site, but I couldn't put the changes .* Code mode is off for this site\./,
    );
  });

  test("content says code mode is off", () => {
    expect(threadWelcome(thread().setup, "content")).toMatch(
      /^Code mode is off/,
    );
  });
});

describe("an earlier part, compact", () => {
  test("keeps what was written and answered, and counts the tools", () => {
    const entries: AITranscriptEntry[] = [
      {
        kind: "user",
        seq: 1,
        turnId: "t1",
        from: "person",
        messageId: null,
        content: [{ type: "text", text: "Make the header blue" }],
        authorId: null,
      },
      { kind: "thinking", seq: 2, turnId: "t1", iteration: 0, text: "hm" },
      {
        kind: "tool_call",
        seq: 3,
        turnId: "t1",
        iteration: 0,
        toolCallId: "c1",
        name: "write_files",
        arguments: {},
      },
      {
        kind: "text",
        seq: 4,
        turnId: "t1",
        iteration: 1,
        text: "Done: the header is blue.",
        partial: false,
      },
    ];
    expect(compactTranscript(entries)).toEqual([
      { id: "user-1", role: "user", text: "Make the header blue", tools: 0 },
      {
        id: "assistant-3",
        role: "assistant",
        text: "Done: the header is blue.",
        tools: 1,
      },
    ]);
  });
});

/**
 * `ai_get_thread` as the socket speaks it (`useAIWebSocket` holds one of
 * these, sends through it, and hands it every message first). A content
 * service that does not know the message answers with an error, or not at
 * all, and the Studio is a normal one.
 */
describe("the socket's side of ai_get_thread", () => {
  function socket() {
    const sent: AIGetThreadMessage[] = [];
    let n = 0;
    const requests = createThreadRequests(() => String((n += 1)));
    const send = (message: AIGetThreadMessage) => {
      sent.push(message);
      return true;
    };
    return { sent, requests, send };
  }

  test("asks, and reads content's answer, which nobody else sees", async () => {
    const { sent, requests, send } = socket();
    const reading = requests.request(send, { setupId: "setup-1" }, 1_000);
    expect(sent).toEqual([
      { type: "ai_get_thread", id: "thread-1", setupId: "setup-1" },
    ]);
    expect(
      requests.receive({
        type: "ai_thread",
        id: "thread-1",
        thread: {
          setup: { id: "setup-1", summary: "A bakery" },
          segments: [{ phase: "code", sessionId: S1 }],
        },
      }),
    ).toBe(true);
    await expect(reading).resolves.toEqual({
      setup: {
        id: "setup-1",
        summary: "A bakery",
        features: [],
        messages: [],
        proposal: null,
      },
      segments: [{ phase: "code", sessionId: S1 }],
    });
  });

  test("an error for the question, from content that does not know it: no thread", async () => {
    const { requests, send } = socket();
    const reading = requests.request(send, { sessionId: S1 }, 1_000);
    expect(
      requests.receive({
        type: "ai_error",
        id: "thread-1",
        error: "Unknown message type",
      }),
    ).toBe(true);
    await expect(reading).resolves.toBe(null);
  });

  test("other messages are the chat's", () => {
    const { requests } = socket();
    expect(requests.receive({ type: "ai_error", id: "prompt-1" })).toBe(false);
    expect(
      requests.receive({ type: "ai_streaming", id: "p", chunk: "x" }),
    ).toBe(false);
  });

  test("no answer in time, a closed socket, or none to send on: no thread", async () => {
    jest.useFakeTimers();
    try {
      const { requests, send } = socket();
      const late = requests.request(send, { sessionId: S1 }, 1_000);
      jest.advanceTimersByTime(1_001);
      await expect(late).resolves.toBe(null);
    } finally {
      jest.useRealTimers();
    }
    const { requests, send } = socket();
    const closing = requests.request(send, { sessionId: S1 }, 5_000);
    requests.settleAll();
    await expect(closing).resolves.toBe(null);
    await expect(
      requests.request(() => false, { sessionId: S1 }, 5_000),
    ).resolves.toBe(null);
  });
});

describe("an earlier part without a whole transcript", () => {
  test("is drawn from its messages, the turn's tools counted on the answer", () => {
    expect(
      compactMessages([
        {
          role: "user",
          content: [{ type: "text", text: "Make the header blue" }],
          toolCalls: [{}, {}],
        },
        { role: "assistant", content: "Done: the header is blue." },
        { role: "tool", content: "left out" },
        { role: "user", content: "Thanks" },
        { role: "assistant", content: "" },
      ]),
    ).toEqual([
      { id: "message-0", role: "user", text: "Make the header blue", tools: 0 },
      {
        id: "message-1",
        role: "assistant",
        text: "Done: the header is blue.",
        tools: 2,
      },
      { id: "message-3", role: "user", text: "Thanks", tools: 0 },
    ]);
  });
});

describe("the phase the Studio is in", () => {
  test("is not known before /stat, nor in a proposal before its code mode is read", () => {
    expect(studioPhase("unknown", null, null)).toBe(null);
    expect(studioPhase("http", { name: "p1" }, null)).toBe(null);
    expect(studioPhase("http", { name: "p1" }, { name: "p0", on: true })).toBe(
      null,
    );
  });

  test("is the proposal's code mode once read, and content on the site", () => {
    expect(studioPhase("http", { name: "p1" }, { name: "p1", on: true })).toBe(
      "code",
    );
    expect(studioPhase("http", { name: "p1" }, { name: "p1", on: false })).toBe(
      "content",
    );
    expect(studioPhase("http", null, null)).toBe("content");
    expect(studioPhase("fs", null, null)).toBe("content");
  });
});
