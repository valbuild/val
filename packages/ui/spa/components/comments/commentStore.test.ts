import type { SourcePath } from "@valbuild/core";
import { MAX_COMMENTS, type CommentTarget } from "./assistantComments";
import { createCommentStore, NEW_CHAT } from "./commentStore";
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
  store.noteUsed(9);
  expect(store.add("next", [field("title")])).toBe(10);
});

test("a draft numbered like a sent comment gets a new number", () => {
  // Written before this browser knew comments 1-4 were sent (another
  // device, or the chat not loaded yet).
  const store = createCommentStore(null, "chat");
  store.add("a", [field("title")]);
  store.add("b", [field("body")]);
  store.noteUsed(4);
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
});

test("a lock is not stored: after a reload, its comments are drafts again", () => {
  const storage = memoryStorage();
  const store = createCommentStore(storage, "chat");
  store.add("a", [field("title")]);
  store.lock("m1");
  const reloaded = createCommentStore(storage, "chat");
  expect(reloaded.list().map((c) => c.text)).toEqual(["a"]);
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
