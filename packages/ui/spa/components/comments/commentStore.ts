import type { StorageLike } from "../../hooks/redeliveredWrites";
import {
  commentTargetKey,
  MAX_COMMENTS,
  type AssistantComment,
  type CommentTarget,
} from "./assistantComments";

/**
 * The comments a person has written and not yet sent: the tray, and a pin on
 * every target. A plain store rather than React state, because it is read in
 * many places that must not render together (`architecture/stores.md`, "A
 * reader renders when its answer moves"):
 *
 * - the tray and the send button read {@link CommentStore.list};
 * - a pin reads {@link CommentStore.numbersAt} for its own target, and is
 *   woken by {@link CommentStore.subscribeAt} only when that target's
 *   comments change -- so adding comment 7 to one field renders that
 *   field's pin and nothing else.
 *
 * Drafts are private: they are kept in this browser, one entry per chat, and
 * never sent until the person sends them. A chat that has no id yet is this
 * tab's alone, so its drafts are kept in the tab's own storage: another tab
 * starting a chat of its own must not see them, or send them.
 */
export type CommentStore = {
  list(): readonly AssistantComment[];
  subscribe(onChange: () => void): () => void;
  /** The numbers on one target, the same array while they are the same. */
  numbersAt(key: string): readonly number[];
  subscribeAt(key: string, onChange: () => void): () => void;
  /** A new comment's number, or "full" at {@link MAX_COMMENTS}. */
  add(text: string, targets: CommentTarget[]): number | "full";
  edit(n: number, text: string): void;
  remove(n: number): void;
  clear(): void;
  /** Empty the drafts, for sending them. */
  take(): AssistantComment[];
  /** Put drafts back, as they were: a queued message taken back to edit. */
  restore(comments: readonly AssistantComment[]): void;
  /**
   * Show this chat's drafts, and no other's. A chat not yet started is
   * {@link NEW_CHAT}.
   */
  setChat(chat: string): void;
  /**
   * The new chat has just got this id, from its first message: what was
   * written for it before (and the numbers it used) moves to the id. Only
   * the send that started the chat says so -- opening another chat from
   * history is {@link CommentStore.setChat}, and takes nothing with it.
   */
  adopt(chat: string): void;
  /** Numbers already used in this chat (sent ones): the next is above them. */
  noteUsed(n: number): void;
};

/** The key of a chat before its first message, which is when it gets an id. */
export const NEW_CHAT = "new";
const PREFIX = "val:assistant-comments:";

type Stored = { next: number; drafts: AssistantComment[] };

const EMPTY: readonly number[] = [];

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

function read(storage: StorageLike | null, chat: string): Stored | null {
  try {
    const raw = storage?.getItem(PREFIX + chat);
    if (raw === null || raw === undefined) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "next" in parsed &&
      typeof parsed.next === "number" &&
      "drafts" in parsed &&
      Array.isArray(parsed.drafts)
    ) {
      // Written by this store, under its own key.
      return { next: parsed.next, drafts: parsed.drafts };
    }
    return null;
  } catch {
    return null;
  }
}

function write(storage: StorageLike | null, chat: string, state: Stored) {
  try {
    if (state.drafts.length === 0 && state.next === 1) {
      storage?.removeItem(PREFIX + chat);
    } else {
      storage?.setItem(PREFIX + chat, JSON.stringify(state));
    }
  } catch {
    // Storage full or blocked: the drafts live as long as the tab.
  }
}

export function createCommentStore(
  storage: StorageLike | null,
  chat: string = NEW_CHAT,
  /** For {@link NEW_CHAT}: this tab's own. The same as `storage` if absent. */
  tabStorage: StorageLike | null = storage,
): CommentStore {
  /** Where a chat's drafts are kept. */
  const storeOf = (key: string) => (key === NEW_CHAT ? tabStorage : storage);
  let current = chat;
  let state: Stored = read(storeOf(chat), chat) ?? { next: 1, drafts: [] };
  /**
   * What this tab's new chat held when the tray moved off it: what `adopt`
   * hands to the id, if the id came after the move. In memory, never read
   * back from storage, where another tab's new chat is under the same key.
   */
  let leftNew: Stored | null = null;
  let byKey = new Map<string, readonly number[]>();
  const listeners = new Set<() => void>();
  const keyListeners = new Map<string, Set<() => void>>();

  const index = () => {
    const next = new Map<string, number[]>();
    for (const comment of state.drafts) {
      for (const target of comment.targets) {
        const key = commentTargetKey(target);
        const numbers = next.get(key) ?? [];
        if (!numbers.includes(comment.n)) numbers.push(comment.n);
        next.set(key, numbers);
      }
    }
    return next;
  };

  /** Rebuild the index, keep what did not move, and wake what did. */
  const changed = () => {
    write(storeOf(current), current, state);
    const fresh = index();
    const woken = new Set<string>();
    const kept = new Map<string, readonly number[]>();
    for (const [key, numbers] of fresh) {
      const before = byKey.get(key);
      if (before !== undefined && sameNumbers(before, numbers)) {
        kept.set(key, before);
      } else {
        kept.set(key, numbers);
        woken.add(key);
      }
    }
    for (const key of byKey.keys()) {
      if (!fresh.has(key)) woken.add(key);
    }
    byKey = kept;
    for (const listener of [...listeners]) listener();
    for (const key of woken) {
      for (const listener of [...(keyListeners.get(key) ?? [])]) listener();
    }
  };
  byKey = index();

  const setDrafts = (drafts: AssistantComment[]) => {
    state = { ...state, drafts };
    changed();
  };

  return {
    list: () => state.drafts,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    numbersAt: (key) => byKey.get(key) ?? EMPTY,
    subscribeAt(key, onChange) {
      const set = keyListeners.get(key) ?? new Set();
      set.add(onChange);
      keyListeners.set(key, set);
      return () => {
        set.delete(onChange);
        if (set.size === 0) keyListeners.delete(key);
      };
    },
    add(text, targets) {
      if (state.drafts.length >= MAX_COMMENTS) return "full";
      const n = state.next;
      state = {
        next: n + 1,
        drafts: [...state.drafts, { n, text, targets }],
      };
      changed();
      return n;
    },
    edit(n, text) {
      setDrafts(state.drafts.map((c) => (c.n === n ? { ...c, text } : c)));
    },
    remove(n) {
      setDrafts(state.drafts.filter((c) => c.n !== n));
    },
    clear() {
      setDrafts([]);
    },
    take() {
      const taken = state.drafts;
      if (taken.length > 0) setDrafts([]);
      return [...taken];
    },
    restore(comments) {
      if (comments.length === 0) return;
      /*
       * Back under their own numbers where they can be -- and where the chat
       * on screen has used one already (the message waited, and another
       * chat was opened meanwhile), under a new one: two comments with one
       * number would answer to each other's edits, and to the assistant.
       */
      const same = new Set(state.drafts.map((c) => JSON.stringify(c)));
      const have = new Set(state.drafts.map((c) => c.n));
      let next = state.next;
      const back = comments.flatMap((comment) => {
        // Already there, as it is: nothing to put back.
        if (same.has(JSON.stringify(comment))) return [];
        if (have.has(comment.n) || comment.n < 1) {
          const renumbered = { ...comment, n: next++ };
          have.add(renumbered.n);
          return [renumbered];
        }
        have.add(comment.n);
        next = Math.max(next, comment.n + 1);
        return [comment];
      });
      if (back.length === 0) return;
      state = {
        next,
        drafts: [...state.drafts, ...back].sort((a, b) => a.n - b.n),
      };
      changed();
    },
    setChat(chat) {
      if (chat === current) return;
      if (current === NEW_CHAT) leftNew = state;
      current = chat;
      state = read(storeOf(chat), chat) ?? { next: 1, drafts: [] };
      changed();
    },
    adopt(chat) {
      if (chat === NEW_CHAT) return;
      const born = current === NEW_CHAT ? state : leftNew;
      leftNew = null;
      write(tabStorage, NEW_CHAT, { next: 1, drafts: [] });
      if (current === NEW_CHAT) {
        // Still on screen: it simply has a name now.
        current = chat;
        changed();
        return;
      }
      if (born === null) return;
      // The chat on screen already moved to the id (or to another chat):
      // add what the new chat had to what the id holds.
      const there =
        current === chat
          ? state
          : (read(storage, chat) ?? { next: 1, drafts: [] });
      const have = new Set(there.drafts.map((c) => c.n));
      const merged: Stored = {
        next: Math.max(there.next, born.next),
        drafts: [
          ...there.drafts,
          ...born.drafts.filter((c) => !have.has(c.n)),
        ].sort((a, b) => a.n - b.n),
      };
      if (current === chat) {
        state = merged;
        changed();
      } else {
        write(storage, chat, merged);
      }
    },
    noteUsed(n) {
      if (n < state.next) return;
      state = { ...state, next: n + 1 };
      write(storeOf(current), current, state);
    },
  };
}
