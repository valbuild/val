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
  /**
   * The drafts on the tray: the comments not locked to a message yet. The
   * same array while they are the same.
   */
  list(): readonly AssistantComment[];
  subscribe(onChange: () => void): () => void;
  /**
   * The numbers on one target, the same array while they are the same:
   * every comment still in the store, on the tray or locked to a message.
   */
  numbersAt(key: string): readonly number[];
  subscribeAt(key: string, onChange: () => void): () => void;
  /** A new comment's number, or "full" at {@link MAX_COMMENTS}. */
  add(text: string, targets: CommentTarget[]): number | "full";
  edit(n: number, text: string): void;
  remove(n: number): void;
  /** Remove the tray's drafts; comments locked to a message stay. */
  clear(): void;
  /**
   * Lock the tray's drafts to a message, for sending them with it: they
   * leave the tray but stay in the store, under their numbers, until the
   * message has gone ({@link CommentStore.release}) or is taken back
   * ({@link CommentStore.unlock}). What was locked, as it goes in the
   * message.
   */
  lock(batch: string): AssistantComment[];
  /** The message went out: its comments are gone from the store. */
  release(batch: string): void;
  /** The message was taken back or dropped: its comments are drafts again. */
  unlock(batch: string): void;
  /** Every lock undone: the messages that held them are gone (unmount). */
  unlockAll(): void;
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
  /**
   * Numbers already used in this chat (sent ones): the next is above them,
   * and a draft numbered at or below them gets a new number -- one written
   * where those were not known (on another device, or before the chat
   * loaded) would otherwise share a number with a sent comment.
   */
  noteUsed(n: number): void;
  /**
   * Storage changed under this store's feet (another tab, the `storage`
   * event): read the chat on screen again. `key` is the storage key that
   * changed, or null for all of them.
   */
  storageChanged(key: string | null): void;
};

/** The key of a chat before its first message, which is when it gets an id. */
export const NEW_CHAT = "new";
const PREFIX = "val:assistant-comments:";

/** A comment in the store: on the tray, or locked to a message (`batch`). */
type Draft = AssistantComment & { batch?: string };
type Stored = { next: number; drafts: Draft[] };

const EMPTY: readonly number[] = [];
const NO_DRAFTS: readonly AssistantComment[] = [];

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

function commentOf({ n, text, targets }: Draft): AssistantComment {
  return { n, text, targets };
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

/**
 * Locks are not written: a lock is a message waiting in this tab, and when
 * the tab is reloaded that message is gone -- its comments are drafts again.
 */
function write(storage: StorageLike | null, chat: string, state: Stored) {
  try {
    if (state.drafts.length === 0 && state.next === 1) {
      storage?.removeItem(PREFIX + chat);
    } else {
      storage?.setItem(
        PREFIX + chat,
        JSON.stringify({
          next: state.next,
          drafts: state.drafts.map(commentOf),
        }),
      );
    }
  } catch {
    // Storage full or blocked: the drafts live as long as the tab.
  }
}

function inMemory(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

export function createCommentStore(
  storage: StorageLike | null,
  chat: string = NEW_CHAT,
  /** For {@link NEW_CHAT}: this tab's own. The same as `storage` if absent. */
  tabStorage: StorageLike | null = storage,
): CommentStore {
  /*
   * With no storage to be had (blocked, or a private window), the drafts
   * live as long as the tab: still per chat, so moving to another chat and
   * back loses nothing.
   */
  const kept = storage ?? inMemory();
  const keptForTab = tabStorage ?? kept;
  /** Where a chat's drafts are kept. */
  const storeOf = (key: string) => (key === NEW_CHAT ? keptForTab : kept);
  /** Which chat each locked batch is in, and its numbers. In memory only. */
  const locks = new Map<string, { chat: string; numbers: number[] }>();
  /** A chat as stored, with this tab's locks on it again. */
  const load = (key: string): Stored => {
    const stored = read(storeOf(key), key) ?? { next: 1, drafts: [] };
    const batchOf = new Map<number, string>();
    for (const [batch, lock] of locks) {
      if (lock.chat !== key) continue;
      for (const n of lock.numbers) batchOf.set(n, batch);
    }
    return {
      next: stored.next,
      drafts: stored.drafts.map((d) => {
        const batch = batchOf.get(d.n);
        return batch === undefined ? commentOf(d) : { ...commentOf(d), batch };
      }),
    };
  };

  let current = chat;
  let state: Stored = load(chat);
  /**
   * What this tab's new chat held when the tray moved off it: what `adopt`
   * hands to the id, if the id came after the move. In memory, never read
   * back from storage, where another tab's new chat could be.
   */
  let leftNew: Stored | null = null;
  let byKey = new Map<string, readonly number[]>();
  let free: readonly AssistantComment[] = NO_DRAFTS;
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

  const freeOf = (drafts: Draft[]): readonly AssistantComment[] => {
    const fresh = drafts.filter((d) => d.batch === undefined).map(commentOf);
    const same =
      fresh.length === free.length &&
      fresh.every((c, i) => JSON.stringify(c) === JSON.stringify(free[i]));
    return same ? free : fresh.length === 0 ? NO_DRAFTS : fresh;
  };

  /** Rebuild the index and the tray, keep what did not move, wake what did. */
  const changed = () => {
    write(storeOf(current), current, state);
    free = freeOf(state.drafts);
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
  free = freeOf(state.drafts);

  const setDrafts = (drafts: Draft[]) => {
    state = { ...state, drafts };
    changed();
  };
  const onTray = (n: number) =>
    state.drafts.some((d) => d.n === n && d.batch === undefined);

  return {
    list: () => free,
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
      if (free.length >= MAX_COMMENTS) return "full";
      const n = state.next;
      state = {
        next: n + 1,
        drafts: [...state.drafts, { n, text, targets }],
      };
      changed();
      return n;
    },
    edit(n, text) {
      if (!onTray(n)) return;
      setDrafts(state.drafts.map((c) => (c.n === n ? { ...c, text } : c)));
    },
    remove(n) {
      if (!onTray(n)) return;
      setDrafts(state.drafts.filter((c) => c.n !== n));
    },
    clear() {
      if (free.length === 0) return;
      setDrafts(state.drafts.filter((d) => d.batch !== undefined));
    },
    lock(batch) {
      const locked = free;
      if (locked.length === 0) return [];
      locks.set(batch, { chat: current, numbers: locked.map((c) => c.n) });
      setDrafts(
        state.drafts.map((d) => (d.batch === undefined ? { ...d, batch } : d)),
      );
      return [...locked];
    },
    release(batch) {
      const lock = locks.get(batch);
      if (lock === undefined) return;
      locks.delete(batch);
      const gone = (d: Draft) => lock.numbers.includes(d.n);
      if (lock.chat === current) {
        setDrafts(state.drafts.filter((d) => !gone(d)));
        return;
      }
      if (lock.chat === NEW_CHAT && leftNew !== null) {
        leftNew = {
          ...leftNew,
          drafts: leftNew.drafts.filter((d) => !gone(d)),
        };
      }
      const there = read(storeOf(lock.chat), lock.chat);
      if (there !== null) {
        write(storeOf(lock.chat), lock.chat, {
          ...there,
          drafts: there.drafts.filter((d) => !gone(d)),
        });
      }
    },
    unlock(batch) {
      const lock = locks.get(batch);
      if (lock === undefined) return;
      locks.delete(batch);
      // Elsewhere there is nothing to do: locks are not stored, so another
      // chat reads them back as drafts.
      if (lock.chat === current) {
        setDrafts(
          state.drafts.map((d) => (d.batch === batch ? commentOf(d) : d)),
        );
      } else if (lock.chat === NEW_CHAT && leftNew !== null) {
        leftNew = {
          ...leftNew,
          drafts: leftNew.drafts.map((d) =>
            d.batch === batch ? commentOf(d) : d,
          ),
        };
      }
    },
    unlockAll() {
      locks.clear();
      if (leftNew !== null) {
        leftNew = { ...leftNew, drafts: leftNew.drafts.map(commentOf) };
      }
      if (state.drafts.some((d) => d.batch !== undefined)) {
        setDrafts(state.drafts.map(commentOf));
      }
    },
    setChat(chat) {
      if (chat === current) return;
      if (current === NEW_CHAT) leftNew = state;
      current = chat;
      state = load(chat);
      changed();
    },
    adopt(chat) {
      if (chat === NEW_CHAT) return;
      const born = current === NEW_CHAT ? state : leftNew;
      leftNew = null;
      for (const lock of locks.values()) {
        if (lock.chat === NEW_CHAT) lock.chat = chat;
      }
      write(keptForTab, NEW_CHAT, { next: 1, drafts: [] });
      if (current === NEW_CHAT) {
        // Still on screen: it simply has a name now.
        current = chat;
        changed();
        return;
      }
      if (born === null) return;
      // The tray moved to another chat meanwhile: what the new chat had
      // goes under the id, for when the tray comes to it.
      const there =
        current === chat
          ? state
          : (read(kept, chat) ?? { next: 1, drafts: [] });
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
        write(kept, chat, merged);
      }
    },
    noteUsed(n) {
      const clashes = state.drafts.some(
        (d) => d.batch === undefined && d.n <= n,
      );
      if (n < state.next && !clashes) return;
      let next = Math.max(state.next, n + 1);
      const drafts = state.drafts.map((d) =>
        d.batch === undefined && d.n <= n ? { ...d, n: next++ } : d,
      );
      state = { next, drafts };
      if (clashes) changed();
      else write(storeOf(current), current, state);
    },
    storageChanged(key) {
      if (key !== null && key !== PREFIX + current) return;
      const fresh = load(current);
      // Never below what this tab has handed out already.
      state = { ...fresh, next: Math.max(fresh.next, state.next) };
      changed();
    },
  };
}
