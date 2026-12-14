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
 * never sent until the person sends them.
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
   * Show this chat's drafts. A chat not yet started is {@link NEW_CHAT};
   * when it gets its id, what was there moves with it.
   */
  setChat(chat: string): void;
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
): CommentStore {
  let current = chat;
  let state: Stored = read(storage, chat) ?? { next: 1, drafts: [] };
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
    write(storage, current, state);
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
      const have = new Set(state.drafts.map((c) => c.n));
      const back = comments.filter((c) => !have.has(c.n));
      if (back.length === 0) return;
      setDrafts([...back, ...state.drafts].sort((a, b) => a.n - b.n));
    },
    setChat(chat) {
      if (chat === current) return;
      const stored = read(storage, chat);
      if (current === NEW_CHAT && stored === null) {
        // The chat just got its id: what was written for it moves along.
        write(storage, NEW_CHAT, { next: 1, drafts: [] });
        current = chat;
        changed();
        return;
      }
      current = chat;
      state = stored ?? { next: 1, drafts: [] };
      changed();
    },
    noteUsed(n) {
      if (n < state.next) return;
      state = { ...state, next: n + 1 };
      write(storage, current, state);
    },
  };
}

/**
 * The comments a message carries: those taken when it was QUEUED, if it
 * waited (`context`), and otherwise the tray's now -- which then go with this
 * message and no other, so the tray is emptied. As `takePointedAt` does for
 * the pick.
 */
export function takeComments(
  context: { comments?: AssistantComment[] } | undefined,
  store: CommentStore | null,
): AssistantComment[] {
  if (context !== undefined) return context.comments ?? [];
  return store?.take() ?? [];
}
