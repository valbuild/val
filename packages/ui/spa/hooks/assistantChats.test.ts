import type { ModuleFilePath, PatchId } from "@valbuild/core";
import type { PatchRecord } from "../stores/types";
import { ChatDirectory, chatIdsOf, listUntilFound } from "./assistantChats";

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

  test("opening a chat again reads it again, so a rename shows", async () => {
    let name = "Untitled";
    let reads = 0;
    const directory = new ChatDirectory(async () => {
      reads++;
      return [{ id: "chat-1", name }];
    });
    let done = settled(directory);
    directory.open(["chat-1"]);
    await done;
    expect(directory.chatOf("chat-1").name).toBe("Untitled");
    name = "Tighten the homepage copy";
    // Rows asking again without opening read nothing.
    directory.want(["chat-1"]);
    expect(reads).toBe(1);
    done = settled(directory);
    directory.open(["chat-1"]);
    // Shown as known while it is read again.
    expect(directory.chatOf("chat-1").name).toBe("Untitled");
    await done;
    expect(reads).toBe(2);
    expect(directory.chatOf("chat-1").name).toBe("Tighten the homepage copy");
  });

  test("a read that failed is tried again on the next open, not before", async () => {
    let fail = true;
    let reads = 0;
    const directory = new ChatDirectory(async () => {
      reads++;
      if (fail) throw new Error("ai/sessions failed: 500");
      return [{ id: "chat-1", name: "Tighten the homepage copy" }];
    });
    let done = settled(directory);
    directory.open(["chat-1"]);
    await done;
    directory.want(["chat-1"]);
    expect(reads).toBe(1);
    fail = false;
    done = settled(directory);
    directory.open(["chat-1"]);
    await done;
    expect(reads).toBe(2);
    expect(directory.chatOf("chat-1").canOpen).toBe(true);
  });
});

describe("listUntilFound", () => {
  type Cursor = number;
  const pages = [
    { sessions: [{ id: "a", name: "A" }], nextCursor: 1 },
    { sessions: [{ id: "b", name: "B" }], nextCursor: 2 },
    { sessions: [{ id: "c", name: "C" }], nextCursor: null },
  ];
  function lister(): {
    page: (cursor: Cursor | null) => Promise<(typeof pages)[number]>;
    reads: Cursor[];
  } {
    const reads: Cursor[] = [];
    return {
      reads,
      page: async (cursor) => {
        const at = cursor ?? 0;
        reads.push(at);
        return pages[at];
      },
    };
  }

  test("reads on past the first page until the wanted chat is found", async () => {
    const { page, reads } = lister();
    const found = await listUntilFound(page, ["b"]);
    expect(found.map((s) => s.id)).toEqual(["a", "b"]);
    expect(reads).toEqual([0, 1]);
  });

  test("stops at the end of the list when a chat is not there", async () => {
    const { page, reads } = lister();
    await listUntilFound(page, ["someone-elses"]);
    expect(reads).toEqual([0, 1, 2]);
  });

  test("stops after the most pages it may read", async () => {
    const { page, reads } = lister();
    await listUntilFound(page, ["someone-elses"], 2);
    expect(reads).toEqual([0, 1]);
  });
});
