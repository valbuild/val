import type { SourcePath } from "@valbuild/core";
import { MAX_COMMENTS, type CommentTarget } from "./assistantComments";
import {
  createCommentStore,
  LOCK_EXPIRES_MS,
  LOCK_RENEW_MS,
  NEW_CHAT,
} from "./commentStore";
import type { StorageLike } from "../../hooks/redeliveredWrites";

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const field = (name: string): CommentTarget => ({
  kind: "field",
  path: `/content/home.val.ts?p=${name}` as SourcePath,
  label: name,
  excerpt: null,
});
const keyOf = (name: string) => `field:/content/home.val.ts?p=${name}`;

test("numbers count up and are never reused", () => {
  const store = createCommentStore(null);
  expect(store.add("a", [field("title")])).toBe(1);
  expect(store.add("b", [field("body")])).toBe(2);
  store.remove(2);
  expect(store.add("c", [field("body")])).toBe(3);
  store.lock("m1");
  store.release("m1");
  expect(store.add("d", [field("body")])).toBe(4);
});

test("a target's numbers are the same array while they are the same", () => {
  const store = createCommentStore(null);
  store.add("a", [field("title")]);
  const before = store.numbersAt(keyOf("title"));
  store.add("b", [field("body")]);
  expect(store.numbersAt(keyOf("title"))).toBe(before);
  expect(store.numbersAt(keyOf("title"))).toEqual([1]);
  expect(store.numbersAt(keyOf("none"))).toBe(store.numbersAt(keyOf("other")));
});

test("a change wakes only the targets it touched", () => {
  const store = createCommentStore(null);
  const title = jest.fn();
  const body = jest.fn();
  store.subscribeAt(keyOf("title"), title);
  store.subscribeAt(keyOf("body"), body);
  store.add("a", [field("title")]);
  expect(title).toHaveBeenCalledTimes(1);
  expect(body).not.toHaveBeenCalled();
  store.edit(1, "changed text");
  expect(title).toHaveBeenCalledTimes(1);
  store.remove(1);
  expect(title).toHaveBeenCalledTimes(2);
  expect(body).not.toHaveBeenCalled();
});

test(`it takes at most ${MAX_COMMENTS}`, () => {
  const store = createCommentStore(null);
  for (let i = 0; i < MAX_COMMENTS; i++) store.add(`${i}`, [field("title")]);
  expect(store.add("one too many", [field("title")])).toBe("full");
  expect(store.list()).toHaveLength(MAX_COMMENTS);
});

test("drafts are kept per chat, across a reload", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, "chat-a");
  store.add("for a", [field("title")]);
  store.setChat("chat-b");
  expect(store.list()).toEqual([]);
  expect(store.add("for b", [field("body")])).toBe(1);

  const reloaded = createCommentStore(storage, "chat-a");
  expect(reloaded.list().map((c) => c.text)).toEqual(["for a"]);
  expect(reloaded.add("again", [field("title")])).toBe(2);
});

test("a new chat's drafts and numbers move with it when it gets its id", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, NEW_CHAT);
  store.add("first", [field("title")]);
  store.lock("m1");
  store.add("written while it was sent", [field("body")]);
  store.adopt("minted-id");
  store.release("m1");
  store.setChat("minted-id");
  expect(store.list().map((c) => c.text)).toEqual([
    "written while it was sent",
  ]);
  expect(store.add("third", [field("title")])).toBe(3);
  expect(createCommentStore(storage, NEW_CHAT).list()).toEqual([]);
});

test("the same when the tray moved to another chat before it was adopted", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, NEW_CHAT);
  store.add("first", [field("title")]);
  store.lock("m1");
  store.add("second", [field("body")]);
  store.setChat("older-chat");
  store.adopt("minted-id");
  store.release("m1");
  store.setChat("minted-id");
  expect(store.list().map((c) => c.text)).toEqual(["second"]);
  expect(store.add("third", [field("title")])).toBe(3);
});

test("opening another chat from history takes no drafts with it", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, NEW_CHAT);
  store.add("for the new chat", [field("title")]);
  store.setChat("older-chat");
  expect(store.list()).toEqual([]);
  store.setChat(NEW_CHAT);
  expect(store.list().map((c) => c.text)).toEqual(["for the new chat"]);
});

test("numbers continue above the ones already sent in the chat", () => {
  const store = createCommentStore(null, "chat");
  store.noteUsed(9, "chat");
  expect(store.add("next", [field("title")])).toBe(10);
});

test("a draft numbered like a sent comment gets a new number", () => {
  // Written before this browser knew comments 1-4 were sent (another
  // device, or the chat not loaded yet).
  const store = createCommentStore(null, "chat");
  store.add("a", [field("title")]);
  store.add("b", [field("body")]);
  store.noteUsed(4, "chat");
  expect(store.list().map((c) => [c.n, c.text])).toEqual([
    [5, "a"],
    [6, "b"],
  ]);
  expect(store.numbersAt(keyOf("title"))).toEqual([5]);
  expect(store.add("c", [field("title")])).toBe(7);
});

test("locked comments leave the tray, keep their pins, and go once sent", () => {
  const store = createCommentStore(null);
  store.add("a", [field("title")]);
  expect(store.lock("m1")).toEqual([
    { n: 1, text: "a", targets: [field("title")] },
  ]);
  expect(store.list()).toEqual([]);
  expect(store.numbersAt(keyOf("title"))).toEqual([1]);
  store.add("b", [field("body")]);
  expect(store.lock("m2").map((c) => c.n)).toEqual([2]);
  store.release("m1");
  expect(store.numbersAt(keyOf("title"))).toEqual([]);
  expect(store.numbersAt(keyOf("body"))).toEqual([2]);
});

test("a message taken back gives its comments back to the tray, in order", () => {
  const store = createCommentStore(null);
  store.add("a", [field("title")]);
  store.lock("m1");
  store.add("b", [field("body")]);
  store.unlock("m1");
  expect(store.list().map((c) => c.n)).toEqual([1, 2]);
});

test("the tray's limit counts the tray, not what waits to be sent", () => {
  const store = createCommentStore(null);
  for (let i = 0; i < MAX_COMMENTS; i++) store.add(`${i}`, [field("title")]);
  store.lock("m1");
  expect(store.add("next", [field("title")])).toBe(MAX_COMMENTS + 1);
  // Taking that message back cannot overfill the tray past what it holds:
  // the comments are the same ones, never copies.
  store.unlock("m1");
  expect(store.list()).toHaveLength(MAX_COMMENTS + 1);
  // The next message takes the most one message takes, and leaves the rest.
  expect(store.lock("m2")).toHaveLength(MAX_COMMENTS);
  expect(store.list().map((c) => c.n)).toEqual([MAX_COMMENTS + 1]);
});

test("a message sent after the tray moved to another chat clears its own", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, "chat-a");
  store.add("a", [field("title")]);
  store.lock("m1");
  store.setChat("chat-b");
  store.add("b", [field("body")]);
  store.release("m1");
  expect(store.list().map((c) => c.text)).toEqual(["b"]);
  store.setChat("chat-a");
  expect(store.list()).toEqual([]);
});

test("coming back to a chat, what is still locked stays off the tray", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, "chat-a");
  store.add("a", [field("title")]);
  store.lock("m1");
  store.setChat("chat-b");
  store.setChat("chat-a");
  expect(store.list()).toEqual([]);
  store.unlockAll();
  expect(store.list().map((c) => c.text)).toEqual(["a"]);
});

test("adopting takes this tab's new chat, never another tab's", () => {
  const storage = memoryStorage();
  const otherTab = createCommentStore(storage, NEW_CHAT);
  otherTab.add("the other tab's", [field("title")]);
  const store = createCommentStore(storage, "older-chat");
  store.adopt("minted-id");
  store.setChat("minted-id");
  expect(store.list()).toEqual([]);
});

test("a new chat's drafts are this tab's: another tab neither sees nor wipes them", () => {
  const shared = memoryStorage();
  const tabAStorage = memoryStorage();
  createCommentStore(shared, NEW_CHAT, tabAStorage).add("tab A's", [
    field("title"),
  ]);
  const tabB = createCommentStore(shared, NEW_CHAT, memoryStorage());
  expect(tabB.list()).toEqual([]);
  tabB.add("tab B's", [field("title")]);
  tabB.adopt("b-chat");
  // Tab A, reloaded.
  const tabA = createCommentStore(shared, NEW_CHAT, tabAStorage);
  expect(tabA.list().map((c) => c.text)).toEqual(["tab A's"]);
});

test("two tabs on one chat see each other's drafts and never share a number", () => {
  const shared = memoryStorage();
  const tabA = createCommentStore(shared, "chat");
  const tabB = createCommentStore(shared, "chat");
  tabA.add("from A", [field("title")]);
  tabB.storageChanged("val:assistant-comments:chat");
  expect(tabB.add("from B", [field("body")])).toBe(2);
  tabA.storageChanged("val:assistant-comments:chat");
  expect(tabA.list().map((c) => [c.n, c.text])).toEqual([
    [1, "from A"],
    [2, "from B"],
  ]);
});

test("two tabs writing before either hears of the other keep both drafts", () => {
  const shared = memoryStorage();
  const tabA = createCommentStore(shared, "chat");
  const tabB = createCommentStore(shared, "chat");
  // Their storage events have not come yet.
  tabA.add("from A", [field("title")]);
  expect(tabB.add("from B", [field("body")])).toBe(2);
  tabA.edit(1, "from A, again");
  tabB.storageChanged("val:assistant-comments:chat");
  expect(tabB.list().map((c) => [c.n, c.text])).toEqual([
    [1, "from A, again"],
    [2, "from B"],
  ]);
});

test("a chat's sent numbers apply to that chat, not to the one on screen", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, "chat-a");
  store.setChat(NEW_CHAT);
  store.add("for the new chat", [field("title")]);
  // The chat that was left says what it had sent, after the tray moved.
  store.noteUsed(5, "chat-a");
  expect(store.list().map((c) => c.n)).toEqual([1]);
  store.setChat("chat-a");
  expect(store.add("next", [field("title")])).toBe(6);
});

test("a chat that gets its id takes the numbers it already sent under it", () => {
  const store = createCommentStore(memoryStorage(), NEW_CHAT);
  store.add("a", [field("title")]);
  store.noteUsed(3, "minted-id");
  store.adopt("minted-id");
  expect(store.list().map((c) => c.n)).toEqual([4]);
});

describe("two tabs on one chat, while one has a message waiting", () => {
  const CHAT_KEY = "val:assistant-comments:chat";
  function tabs() {
    const shared = memoryStorage();
    let clock = 0;
    const now = () => clock;
    const tabAStorage = memoryStorage();
    const tabA = createCommentStore(shared, "chat", tabAStorage, now);
    const tabB = createCommentStore(shared, "chat", memoryStorage(), now);
    return {
      shared,
      tabA,
      tabB,
      tabAStorage,
      now,
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }

  test("the other tab neither shows nor sends what is locked, but pins it", () => {
    const { tabA, tabB } = tabs();
    tabA.add("a", [field("title")]);
    tabB.storageChanged(CHAT_KEY);
    tabA.lock("m1");
    tabB.storageChanged(CHAT_KEY);
    expect(tabB.list()).toEqual([]);
    expect(tabB.lock("m2")).toEqual([]);
    expect(tabB.numbersAt(keyOf("title"))).toEqual([1]);
  });

  test("once sent, it is gone in the other tab too", () => {
    const { tabA, tabB } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    tabB.storageChanged(CHAT_KEY);
    tabA.release("m1");
    tabB.storageChanged(CHAT_KEY);
    expect(tabB.numbersAt(keyOf("title"))).toEqual([]);
  });

  test("taken back, it is a draft in the other tab again", () => {
    const { tabA, tabB } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    tabB.storageChanged(CHAT_KEY);
    tabA.unlock("m1");
    tabB.storageChanged(CHAT_KEY);
    expect(tabB.list().map((c) => c.text)).toEqual(["a"]);
  });

  test("a lock its tab stopped renewing is let go", () => {
    const { tabA, tabB, advance } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    tabB.storageChanged(CHAT_KEY);
    advance(LOCK_RENEW_MS);
    tabA.tick();
    advance(LOCK_RENEW_MS);
    tabB.tick();
    // Still renewed in time.
    expect(tabB.list()).toEqual([]);
    // Tab A is closed: nobody renews it.
    advance(LOCK_EXPIRES_MS);
    tabB.tick();
    expect(tabB.list().map((c) => c.text)).toEqual(["a"]);
  });

  test("a page that closes or reloads lets go of its locks at once", () => {
    const { shared, tabA, tabAStorage, now } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    // `pagehide`, as `CommentsFollowChat` handles it.
    tabA.unlockAll();
    const reloaded = createCommentStore(shared, "chat", tabAStorage, now);
    expect(reloaded.list().map((c) => c.text)).toEqual(["a"]);
  });

  test("one that crashed is let go of once it stops renewing", () => {
    const { shared, tabA, tabAStorage, now, advance } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    const reloaded = createCommentStore(shared, "chat", tabAStorage, now);
    expect(reloaded.list()).toEqual([]);
    advance(LOCK_EXPIRES_MS);
    reloaded.tick();
    expect(reloaded.list().map((c) => c.text)).toEqual(["a"]);
  });

  test("a duplicated tab does not take the original's locks", () => {
    const { shared, tabA, tabAStorage, now } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    // Duplicating a tab copies its sessionStorage.
    const copy = createCommentStore(shared, "chat", tabAStorage, now);
    expect(copy.list()).toEqual([]);
    expect(copy.numbersAt(keyOf("title"))).toEqual([1]);
  });

  test("a lock in a chat not on screen is released there", () => {
    const { shared, tabA, now } = tabs();
    tabA.add("a", [field("title")]);
    tabA.lock("m1");
    tabA.setChat("other");
    tabA.release("m1");
    const elsewhere = createCommentStore(shared, "chat", memoryStorage(), now);
    expect(elsewhere.numbersAt(keyOf("title"))).toEqual([]);
  });
});

describe("a tab that slept past its lock", () => {
  const CHAT_KEY = "val:assistant-comments:chat";
  function asleep() {
    const shared = memoryStorage();
    let clock = 0;
    const now = () => clock;
    const tabA = createCommentStore(shared, "chat", memoryStorage(), now);
    const tabB = createCommentStore(shared, "chat", memoryStorage(), now);
    tabA.add("a", [field("title")]);
    tabA.add("b", [field("body")]);
    tabA.lock("m1");
    tabB.storageChanged(CHAT_KEY);
    // Tab A is frozen: no tick for longer than a lock lasts.
    clock += LOCK_EXPIRES_MS;
    tabB.tick();
    return { tabA, tabB };
  }

  test("does not send what another tab took meanwhile", () => {
    const { tabA, tabB } = asleep();
    expect(tabB.lock("m2").map((c) => c.n)).toEqual([1, 2]);
    // Tab A wakes.
    tabA.tick();
    expect(tabA.claim("m1")).toEqual([]);
    // And never takes it back from tab B.
    tabB.storageChanged(CHAT_KEY);
    expect(tabB.claim("m2")?.map((c) => c.n)).toEqual([1, 2]);
  });

  test("sends what nobody took, and the other tab stops showing it", () => {
    const { tabA, tabB } = asleep();
    expect(tabB.list()).toHaveLength(2);
    expect(tabA.claim("m1")?.map((c) => c.n)).toEqual([1, 2]);
    tabB.storageChanged(CHAT_KEY);
    expect(tabB.list()).toEqual([]);
  });

  test("does not send what another tab sent meanwhile", () => {
    const { tabA, tabB } = asleep();
    tabB.lock("m2");
    tabB.release("m2");
    expect(tabA.claim("m1")).toEqual([]);
  });
});

test("a lock that is not there claims nothing", () => {
  const store = createCommentStore(null);
  expect(store.claim("m1")).toBeNull();
});

test("with storage refusing writes, the drafts stay on screen", () => {
  const full: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {},
  };
  const store = createCommentStore(full, "chat", memoryStorage());
  store.add("a", [field("title")]);
  store.tick();
  store.storageChanged(null);
  expect(store.list().map((c) => c.text)).toEqual(["a"]);
});

describe("with storage refusing writes", () => {
  const full: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {},
  };

  test("a chat's drafts are still there after another chat", () => {
    const store = createCommentStore(full, "chat", memoryStorage());
    store.add("a", [field("title")]);
    store.setChat("other");
    store.setChat("chat");
    expect(store.list().map((c) => c.text)).toEqual(["a"]);
  });

  test("a message waiting in a chat not on screen keeps its comments", () => {
    const store = createCommentStore(full, "chat", memoryStorage());
    store.add("a", [field("title")]);
    store.lock("m1");
    store.setChat("other");
    expect(store.claim("m1")?.map((c) => c.text)).toEqual(["a"]);
    store.release("m1");
    store.setChat("chat");
    expect(store.list()).toEqual([]);
  });
});
