import {
  briefSent,
  conversationThread,
  markBriefSent,
  pictureFile,
  setupProposalName,
  createThreadRequests,
  type AIGetThreadMessage,
  noteThreadSessionBorn,
  parseConversationThread,
  promptThreadFields,
  studioPhase,
  readThread,
  registerSetupWriter,
  registerThreadRequester,
  setConversationThread,
  threadPosition,
  threadPromptFields,
  writeSetup,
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
      brief: "A site for my bakery in Bergen",
      picture: null,
      summary: "A bakery in Bergen, warm colours, no blog.",
      features: ["menu", "contact"],
      progress: [],
      proposal: { name: "p1", status: "building", reason: null, removing: [] },
      card: null,
      firstVersion: null,
    },
    segments,
  };
}

const PNG = "data:image/png;base64,iVBORw0KGgo=";

describe("a thread as content sends it", () => {
  test("is read: the brief, its picture, and the setup's progress lines, line by line", () => {
    const parsed = parseConversationThread({
      setup: {
        id: "setup-1",
        brief: "A site for my bakery in Bergen",
        picture: { name: "bakery.png", dataUrl: PNG },
        summary: "A bakery",
        spec: { template: "full" },
        features: ["menu"],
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
            address: "https://abc123.valstart.dev",
            applied: true,
          },
          {
            kind: "removed",
            text: "Leaving out the blog",
            change: null,
            features: [{ id: "blog", label: "Blog" }],
          },
          {
            kind: "look",
            text: "Warm colours, from your picture",
            change: { label: "Change", say: "Change the colours to " },
            picture: "bakery.png",
            swatches: ["#fff8f0", "#b5542c", "url(javascript:x)"],
            mode: "light",
            corners: "rounded",
            borders: "thin",
            applied: false,
            reason: "The site has no theme to set.",
          },
          {
            kind: "building",
            text: "Building your site",
            change: null,
            proposal: "p1",
            status: "building",
          },
          { kind: "sparkles", text: "Something new", change: null },
          { kind: "name", change: null },
          "left out",
        ],
        proposal: {
          name: "p1",
          status: "building",
          removing: ["Blog"],
        },
      },
      segments: [{ phase: "code", sessionId: S1 }, { phase: "setup" }],
    });
    expect(parsed).toEqual({
      setup: {
        id: "setup-1",
        brief: "A site for my bakery in Bergen",
        picture: { name: "bakery.png", dataUrl: PNG },
        summary: "A bakery",
        features: ["menu"],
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
            kind: "removed",
            text: "Leaving out the blog",
            change: null,
            features: [{ id: "blog", label: "Blog" }],
          },
          {
            kind: "look",
            text: "Warm colours, from your picture",
            change: { label: "Change", say: "Change the colours to " },
            swatches: ["#fff8f0", "#b5542c"],
            applied: false,
            reason: "The site has no theme to set.",
          },
          {
            kind: "building",
            text: "Building your site",
            change: null,
            proposal: "p1",
            status: "building",
            reason: null,
          },
          { kind: "other", text: "Something new", change: null },
        ],
        proposal: {
          name: "p1",
          status: "building",
          reason: null,
          removing: ["Blog"],
        },
        card: null,
        firstVersion: null,
      },
      segments: [{ phase: "code", sessionId: S1 }],
    });
    if (parsed === null) throw new Error("no thread");
    expect(setupProposalName(parsed.setup)).toBe("p1");
  });

  test("a picture that is not a picture is not shown, nor sent", () => {
    expect(
      parseConversationThread({
        setup: {
          id: "s",
          picture: { name: "x.html", dataUrl: "data:text/html;base64,PGI+" },
        },
        segments: [],
      })?.setup.picture,
    ).toBe(null);
  });

  test("nothing left to build: no proposal", () => {
    const setup = parseConversationThread({
      setup: { id: "s" },
      segments: [],
    })?.setup;
    expect(setup).toEqual({
      id: "s",
      brief: "",
      picture: null,
      summary: "",
      features: [],
      progress: [],
      proposal: null,
      card: null,
      firstVersion: null,
    });
    if (setup === undefined) throw new Error("no setup");
    expect(setupProposalName(setup)).toBe(null);
  });

  test("anything else is no thread, never an error", () => {
    expect(parseConversationThread(null)).toBe(null);
    expect(parseConversationThread({ segments: [] })).toBe(null);
    expect(parseConversationThread("thread")).toBe(null);
  });
});

describe("the brief, sent for the person", () => {
  test("its picture becomes a file to attach", async () => {
    const file = pictureFile({ name: "bakery.png", dataUrl: PNG });
    expect(file.name).toBe("bakery.png");
    expect(file.type).toBe("image/png");
    expect(file.size).toBe(8);
  });

  test("is remembered as sent, so a reload does not send it again", () => {
    const store = new Map<string, string>();
    Object.defineProperty(global, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    });
    expect(briefSent("setup-9")).toBe(false);
    markBriefSent("setup-9");
    expect(briefSent("setup-9")).toBe(true);
    expect(briefSent("setup-10")).toBe(false);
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
        brief: "",
        picture: null,
        summary: "A bakery",
        features: [],
        progress: [],
        proposal: null,
        card: null,
        firstVersion: null,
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

describe("the setup's card and first version", () => {
  test("are read when content keeps them, and are null when it does not", () => {
    const kept = parseConversationThread({
      setup: {
        id: "s",
        card: { closed: true },
        firstVersion: { status: "building", proposal: "p1" },
      },
      segments: [],
    })?.setup;
    expect(kept?.card).toEqual({ closed: true });
    expect(kept?.firstVersion).toEqual({ status: "building", proposal: "p1" });
    const unknown = parseConversationThread({
      setup: {
        id: "s",
        card: "open",
        firstVersion: { status: "someday", proposal: "p1" },
      },
      segments: [],
    })?.setup;
    expect(unknown?.card).toBe(null);
    expect(unknown?.firstVersion).toBe(null);
  });

  test("ai_setup_update is sent, and content's ai_setup is read, which nobody else sees", async () => {
    const sent: unknown[] = [];
    let n = 0;
    const requests = createThreadRequests(() => String((n += 1)));
    const writing = requests.update(
      (message) => {
        sent.push(message);
        return true;
      },
      "setup-1",
      { closed: true },
      1_000,
    );
    expect(sent).toEqual([
      {
        type: "ai_setup_update",
        id: "setup-1",
        setupId: "setup-1",
        closed: true,
      },
    ]);
    expect(
      requests.receive({
        type: "ai_setup",
        id: "setup-1",
        setup: { id: "setup-1", card: { closed: true } },
      }),
    ).toBe(true);
    await expect(writing).resolves.toMatchObject({
      id: "setup-1",
      card: { closed: true },
    });
  });

  test("not the person's setup, or content that does not know the message: null", async () => {
    let n = 0;
    const requests = createThreadRequests(() => String((n += 1)));
    const send = () => true;
    const theirs = requests.update(send, "setup-1", { closed: true }, 1_000);
    requests.receive({ type: "ai_setup", id: "setup-1", setup: null });
    await expect(theirs).resolves.toBe(null);
    const older = requests.update(
      send,
      "setup-1",
      { firstVersion: "ready" },
      1_000,
    );
    requests.receive({ type: "ai_error", id: "setup-2", message: "Unknown" });
    await expect(older).resolves.toBe(null);
  });

  test("what content answers replaces the thread's setup", async () => {
    setConversationThread(thread());
    registerSetupWriter(async (setupId) => ({
      ...thread().setup,
      id: setupId,
      card: { closed: true },
    }));
    try {
      await writeSetup("setup-1", { closed: true }, 1_000);
      expect(conversationThread()?.setup.card).toEqual({ closed: true });
    } finally {
      registerSetupWriter(null);
      setConversationThread(null);
    }
  });

  test("no socket in time: null, and nothing changes", async () => {
    await expect(writeSetup("setup-1", { closed: true }, 10)).resolves.toBe(
      null,
    );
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
