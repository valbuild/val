import type { ModuleFilePath } from "@valbuild/core";
/**
 * @jest-environment jsdom
 */
import {
  promptContentBlocks,
  withComments,
  routeSteerStatus,
  steerContentBlocks,
  createSteerLedger,
} from "./steerWire";
import {
  AIServerMessage,
  AISteerMessage,
  AIWatchSessionMessage,
} from "./useAIWebSocket";

/**
 * The wire side of steering: what the Studio sends (`ai_steer`), what it
 * reads back (`ai_steer_status`), and who a status is for.
 */

const status = (steerId: string, value: string, reason?: string) => ({
  type: "ai_steer_status",
  id: "prompt-1",
  steerId,
  status: value,
  ...(reason !== undefined ? { reason } : {}),
});

describe("ai_steer_status", () => {
  test("every status parses, and so does one this client does not know", () => {
    for (const value of [
      "accepted",
      "delivered",
      "too_late",
      "rejected",
      "something_new",
    ]) {
      expect(AIServerMessage.safeParse(status("s1", value)).success).toBe(true);
    }
  });

  test("relayed to a watcher inside ai_watched, it parses", () => {
    expect(
      AIServerMessage.safeParse({
        type: "ai_watched",
        sessionId: "chat-1",
        event: status("s1", "delivered"),
      }).success,
    ).toBe(true);
  });
});

describe("routeSteerStatus", () => {
  const parse = (message: unknown) => {
    const parsed = AIServerMessage.parse(message);
    if (parsed.type !== "ai_steer_status") throw new Error(parsed.type);
    return parsed;
  };

  test("this chat's own steer goes to the chat, whatever the prompt has done", () => {
    const own = new Set(["s1"]);
    for (const value of ["accepted", "delivered", "too_late", "rejected"]) {
      expect(routeSteerStatus(parse(status("s1", value)), own, false)).toEqual({
        to: "chat",
        status: value,
      });
    }
  });

  test("an unknown status is ignored", () => {
    expect(
      routeSteerStatus(
        parse(status("s1", "something_new")),
        new Set(["s1"]),
        true,
      ),
    ).toEqual({ to: "nobody" });
  });

  test("someone else's goes to the watched chat, and only while watching", () => {
    const message = parse(status("theirs", "delivered"));
    expect(routeSteerStatus(message, new Set(["s1"]), true)).toEqual({
      to: "watched",
    });
    expect(routeSteerStatus(message, new Set(["s1"]), false)).toEqual({
      to: "nobody",
    });
  });
});

describe("ai_steer", () => {
  test("carries the message as a prompt would: text, image keys, and what was picked", () => {
    const blocks = promptContentBlocks(
      [{ tag: "p", children: ["Use this one"] }],
      [{ key: "img-1", name: "photo.png", mimeType: "image/png" }],
      { tag: "h1", text: "Hello", classes: [], selector: "main > h1" },
    );
    const message = AISteerMessage.parse({
      type: "ai_steer",
      id: "prompt-1",
      sessionId: "chat-1",
      steerId: "s1",
      message: blocks,
    });
    expect(message.message[0]).toMatchObject({ type: "text" });
    const [text, image] = Array.isArray(message.message) ? message.message : [];
    expect(text).toMatchObject({ type: "text" });
    if (text?.type !== "text") throw new Error("no text block");
    expect(text.text).toContain("Use this one");
    expect(text.text).toContain('image_key="img-1"');
    expect(text.text).toContain("Hello");
    expect(image).toEqual({ type: "image_key", key: "img-1" });
  });
});

describe("the final server's details", () => {
  test("a watch asks for steer statuses", () => {
    expect(
      AIWatchSessionMessage.parse({
        type: "ai_watch_session",
        sessionId: "chat-1",
        steering: true,
      }).steering,
    ).toBe(true);
  });

  test("delivered may carry what was sent", () => {
    const parsed = AIServerMessage.parse({
      ...status("s1", "delivered"),
      message: [{ type: "text", text: "Only the blog posts" }],
    });
    expect(parsed).toMatchObject({ message: [{ type: "text" }] });
  });

  test("a steer's text is trimmed, a blank text block is dropped, and nothing left is nothing sent", () => {
    expect(
      steerContentBlocks([{ type: "text", text: "  Only the posts \n" }]),
    ).toEqual([{ type: "text", text: "Only the posts" }]);
    expect(
      steerContentBlocks([
        { type: "text", text: "   " },
        { type: "image_key", key: "img-1" },
      ]),
    ).toEqual([{ type: "image_key", key: "img-1" }]);
    expect(steerContentBlocks([{ type: "text", text: " \n " }])).toBeNull();
  });
});

describe("createSteerLedger", () => {
  const steer = (steerId: string) =>
    AISteerMessage.parse({
      type: "ai_steer",
      id: "prompt-1",
      sessionId: "chat-1",
      steerId,
      message: [{ type: "text", text: steerId }],
    });

  test("after a reconnect, only what was accepted and not settled is sent again, as it was", () => {
    const ledger = createSteerLedger();
    for (const id of ["waiting", "unanswered", "read", "late", "refused"]) {
      ledger.sent(steer(id));
    }
    for (const id of ["waiting", "read", "late", "refused"]) {
      ledger.status(id, "accepted");
    }
    ledger.status("read", "delivered");
    ledger.status("late", "too_late");
    ledger.status("refused", "rejected");
    expect(ledger.toResend()).toEqual([steer("waiting")]);
    // Answered `accepted` again after the re-send: still sent once more only
    // if the socket drops again before it settles.
    ledger.status("waiting", "accepted");
    ledger.status("waiting", "delivered");
    expect(ledger.toResend()).toEqual([]);
  });
});

describe("withComments", () => {
  const comment = {
    n: 1,
    text: "Shorter",
    targets: [
      {
        kind: "module" as const,
        module: "/content/home.val.ts" as ModuleFilePath,
      },
    ],
  };

  test("goes after the person's text, as a block of its own", () => {
    const blocks = withComments(
      promptContentBlocks("Tidy up", undefined, null),
      [comment],
    );
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({ type: "text", text: "Tidy up" });
    expect(blocks[1]).toMatchObject({ type: "text" });
    expect(blocks[1].type === "text" && blocks[1].text).toContain(
      '<comment n="1">',
    );
  });

  test("takes the place of an empty text, which a provider refuses", () => {
    const blocks = withComments(promptContentBlocks("", undefined, null), [
      comment,
    ]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].type === "text" && blocks[0].text).toMatch(/^<comments>/);
  });

  test("no comments, nothing added", () => {
    const blocks = promptContentBlocks("Hi", undefined, null);
    expect(withComments(blocks, [])).toBe(blocks);
  });
});
