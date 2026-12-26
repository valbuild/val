import type { ModuleFilePath, PatchId } from "@valbuild/core";
import type { PatchRecord } from "../stores/types";
import { ChatDirectory, chatIdsOf } from "./assistantChats";

function record(
  patchId: string,
  sessionId: string | null | undefined,
  createdAt: string,
): PatchRecord {
  return {
    patchId: patchId as PatchId,
    moduleFilePath: "/content/home.val.ts" as ModuleFilePath,
    patch: [],
    createdAt,
    ...(sessionId !== undefined ? { sessionId } : {}),
  };
}

describe("chatIdsOf", () => {
  test("names each chat once, the one with the latest edit first", () => {
    expect(
      chatIdsOf([
        record("a", "chat-1", "2026-01-01T10:00:00.000Z"),
        record("b", "chat-2", "2026-01-01T11:00:00.000Z"),
        record("c", "chat-1", "2026-01-01T09:00:00.000Z"),
      ]),
    ).toEqual(["chat-2", "chat-1"]);
  });

  test("an edit by hand, or one whose store does not say, names no chat", () => {
    expect(
      chatIdsOf([
        record("a", null, "2026-01-01T10:00:00.000Z"),
        record("b", undefined, "2026-01-01T11:00:00.000Z"),
      ]),
    ).toEqual([]);
  });
});

describe("ChatDirectory", () => {
  function directoryListing(sessions: { id: string; name: string | null }[]): {
    directory: ChatDirectory;
    reads: () => number;
  } {
    let reads = 0;
    const directory = new ChatDirectory(async () => {
      reads++;
      return sessions;
    });
    return { directory, reads: () => reads };
  }

  function settled(directory: ChatDirectory): Promise<void> {
    return new Promise((resolve) => {
      const off = directory.subscribe(() => {
        off();
        resolve();
      });
    });
  }

  test("every row asking at once is answered by one read", async () => {
    const { directory, reads } = directoryListing([
      { id: "chat-1", name: "Tighten the homepage copy" },
    ]);
    const done = settled(directory);
    directory.want(["chat-1"]);
    directory.want(["chat-1"]);
    directory.want(["chat-1"]);
    await done;
    expect(reads()).toBe(1);
    expect(directory.chatOf("chat-1")).toEqual({
      id: "chat-1",
      name: "Tighten the homepage copy",
      canOpen: true,
    });
  });

  test("a chat not in the list is named nowhere, offered nowhere, and not asked for again", async () => {
    const { directory, reads } = directoryListing([]);
    const done = settled(directory);
    directory.want(["someone-elses"]);
    await done;
    directory.want(["someone-elses"]);
    expect(reads()).toBe(1);
    expect(directory.chatOf("someone-elses")).toEqual({
      id: "someone-elses",
      name: null,
      canOpen: false,
    });
  });

  test("a list that cannot be read leaves the chat said, not offered", async () => {
    const directory = new ChatDirectory(async () => {
      throw new Error("ai/sessions failed: 500");
    });
    const done = settled(directory);
    directory.want(["chat-1"]);
    await done;
    expect(directory.chatOf("chat-1").canOpen).toBe(false);
  });
});
