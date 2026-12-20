import type { StorageLike } from "../../hooks/redeliveredWrites";
import { randomUUID } from "../../utils/randomUUID";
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
   * message: the lowest {@link MAX_COMMENTS}, where a batch put back left
   * more on the tray.
   */
  lock(batch: string): AssistantComment[];
  /** The message went out: its comments are gone from the store. */
  release(batch: string): void;
  /** The message was taken back or dropped: its comments are drafts again. */
  unlock(batch: string): void;
  /**
   * Every lock undone: the messages that held them are gone (the chat
   * unmounted, or the page is closing or reloading).
   */
  unlockAll(): void;
  /**
   * Just before a locked message is sent: the comments of `batch` that are
   * still this tab's to send, held afresh. One another tab has since taken
   * (this tab was asleep past {@link LOCK_EXPIRES_MS}, and it locked it to
   * a message of its own, or sent it) is dropped from the lock. `null` if
   * there is no such lock.
   */
  claim(batch: string): AssistantComment[] | null;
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
  noteUsed(n: number, chat: string): void;
  /**
   * Storage changed under this store's feet (another tab, the `storage`
   * event): read the chat on screen again. `key` is the storage key that
   * changed, or null for all of them.
   */
  storageChanged(key: string | null): void;
  /**
   * Once in a while ({@link LOCK_RENEW_MS}), and when the page is shown
   * again: this tab's locks are still held, and another tab's that were not
   * renewed in time are let go.
   */
  tick(): void;
};

/** The key of a chat before its first message, which is when it gets an id. */
export const NEW_CHAT = "new";
const PREFIX = "val:assistant-comments:";

/**
 * How often a tab says its locks are still held, and how long another tab
 * waits before it takes a lock nobody renewed as let go: the tab that held
 * it was closed (or crashed) with its message unsent.
 */
export const LOCK_RENEW_MS = 60_000;
export const LOCK_EXPIRES_MS = 3 * LOCK_RENEW_MS;

/**
 * A comment in the store: on the tray, locked to a message in this tab
 * (`batch`), or held by another tab's (`held`).
 */
type Draft = AssistantComment & {
  batch?: string;
  held?: Held;
};
/** Who holds a comment for a message, and when they last said so. */
type Held = { tab: string; at: number };
type Stored = { next: number; drafts: Draft[] };

const EMPTY: readonly number[] = [];
const NO_DRAFTS: readonly AssistantComment[] = [];

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

function commentOf({ n, text, targets }: Draft): AssistantComment {
  return { n, text, targets };
}

function heldOf(value: unknown): Held | undefined {
  if (
    typeof value === "object" &&
    value !== null &&
    "tab" in value &&
    typeof value.tab === "string" &&
    "at" in value &&
    typeof value.at === "number"
  ) {
    return { tab: value.tab, at: value.at };
  }
  return undefined;
}

function read(storage: StorageLike, chat: string): Stored | null {
  try {
    const raw = storage.getItem(PREFIX + chat);
    if (raw === null) return null;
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
      const drafts: Draft[] = parsed.drafts;
      return {
        next: parsed.next,
        drafts: drafts.map((d) => {
          const held = heldOf(d.held);
          return held === undefined ? commentOf(d) : { ...commentOf(d), held };
        }),
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * A lock is written as who holds it (`held`), so another tab on the chat
 * neither shows those comments on its tray nor sends them again.
 */
function write(
  storage: StorageLike,
  chat: string,
  state: Stored,
  heldBy: (batch: string) => Held | undefined,
): boolean {
  try {
    if (state.drafts.length === 0 && state.next === 1) {
      storage.removeItem(PREFIX + chat);
    } else {
      storage.setItem(
        PREFIX + chat,
        JSON.stringify({
          next: state.next,
          drafts: state.drafts.map((d) => {
            const held =
              d.batch !== undefined ? heldBy(d.batch) : (d.held ?? undefined);
            return held === undefined
              ? commentOf(d)
              : { ...commentOf(d), held };
          }),
        }),
      );
    }
    return true;
  } catch {
    // Storage full or blocked: the drafts live as long as the tab.
    return false;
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

/** Renumber the free drafts at or below `n`, above it. */
function aboveUsed(state: Stored, n: number): Stored | null {
  const clashes = state.drafts.some(
    (d) => d.batch === undefined && d.held === undefined && d.n <= n,
  );
  if (n < state.next && !clashes) return null;
  let next = Math.max(state.next, n + 1);
  const drafts = state.drafts.map((d) =>
    d.batch === undefined && d.held === undefined && d.n <= n
      ? { ...d, n: next++ }
      : d,
  );
  return { next, drafts };
}

export function createCommentStore(
  storage: StorageLike | null,
  chat: string = NEW_CHAT,
  /** For {@link NEW_CHAT}: this tab's own. The same as `storage` if absent. */
  tabStorage: StorageLike | null = storage,
  now: () => number = Date.now,
): CommentStore {
  /*
   * With no storage to be had (blocked, or a private window), the drafts
   * live as long as the tab: still per chat, so moving to another chat and
   * back loses nothing.
   */
  const kept = storage ?? inMemory();
  const keptForTab = tabStorage ?? kept;
  /*
   * This page's: new on every load. Not kept in the tab's storage, which a
   * duplicated tab is given a copy of -- the copy would take the original's
   * locks for its own. A page that is closing or reloading lets go of its
   * locks (`unlockAll`, on `pagehide`); one that crashed is let go of when
   * it stops renewing them.
   */
  const tab = randomUUID();
  /** Where a chat's drafts are kept. */
  const storeOf = (key: string) => (key === NEW_CHAT ? keptForTab : kept);
  /** Which chat each locked batch is in, its numbers, and when it was said. */
  const locks = new Map<
    string,
    { chat: string; numbers: number[]; at: number }
  >();
  const heldBy = (batch: string): Held | undefined => {
    const lock = locks.get(batch);
    return lock === undefined ? undefined : { tab, at: lock.at };
  };
  /**
   * The chats whose last write failed, as they were: storage is behind
   * them, and reading it back would lose what it would not take. Until a
   * write of the chat works again, this is the chat.
   */
  const unsaved = new Map<string, Stored>();
  let current = chat;
  const save = (key: string, state: Stored) => {
    if (write(storeOf(key), key, state, heldBy)) unsaved.delete(key);
    else unsaved.set(key, state);
  };
  /** The highest number each chat has sent, as far as this tab knows. */
  const usedIn = new Map<string, number>();
  /**
   * A chat as stored, with this tab's locks on it again. A lock this tab
   * wrote and no longer has is its own from before a reload: its message is
   * gone, so its comments are drafts again. Another tab's lock that was not
   * renewed in time is let go the same way.
   */
  const load = (key: string): Stored => {
    const kept = unsaved.get(key);
    if (kept !== undefined) return kept;
    const stored = read(storeOf(key), key) ?? { next: 1, drafts: [] };
    const batchOf = new Map<number, string>();
    for (const [batch, lock] of locks) {
      if (lock.chat !== key) continue;
      for (const n of lock.numbers) batchOf.set(n, batch);
    }
    const loaded: Stored = {
      next: stored.next,
      drafts: stored.drafts.map((d) => {
        const batch = batchOf.get(d.n);
        const foreign =
          d.held !== undefined &&
          d.held.tab !== tab &&
          now() - d.held.at < LOCK_EXPIRES_MS;
        if (batch !== undefined && !foreign) {
          return { ...commentOf(d), batch };
        }
        if (batch !== undefined) {
          // Let go while this tab was asleep, and another has it now.
          const lock = locks.get(batch);
          if (lock !== undefined) {
            lock.numbers = lock.numbers.filter((n) => n !== d.n);
          }
        }
        if (foreign && d.held !== undefined) {
          return { ...commentOf(d), held: d.held };
        }
        return commentOf(d);
      }),
    };
    const used = usedIn.get(key);
    return (used === undefined ? null : aboveUsed(loaded, used)) ?? loaded;
  };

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
    const fresh = drafts
      .filter((d) => d.batch === undefined && d.held === undefined)
      .map(commentOf);
    const same =
      fresh.length === free.length &&
      fresh.every((c, i) => JSON.stringify(c) === JSON.stringify(free[i]));
    return same ? free : fresh.length === 0 ? NO_DRAFTS : fresh;
  };

  /** Rebuild the index and the tray, keep what did not move, wake what did. */
  const changed = () => {
    save(current, state);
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
  /**
   * The chat on screen as stored now, before a change to it: another tab
   * may have written it since this one last heard (its storage event comes
   * later), and writing this tab's copy would undo that.
   */
  const refresh = () => {
    const fresh = load(current);
    state = { ...fresh, next: Math.max(fresh.next, state.next) };
  };
  const onTray = (n: number) =>
    state.drafts.some(
      (d) => d.n === n && d.batch === undefined && d.held === undefined,
    );
  /** Write a chat that is not on screen again, as `edit` says. */
  const rewrite = (key: string, edit: (drafts: Draft[]) => Draft[]) => {
    if (key === NEW_CHAT && leftNew !== null) {
      leftNew = { ...leftNew, drafts: edit(leftNew.drafts) };
    }
    const there = unsaved.get(key) ?? read(storeOf(key), key);
    if (there === null) return;
    // As stored, with this tab's locks marked, so they are written held.
    const withLocks = load(key);
    save(key, { ...withLocks, drafts: edit(withLocks.drafts) });
  };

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
      refresh();
      if (freeOf(state.drafts).length >= MAX_COMMENTS) {
        changed();
        return "full";
      }
      const n = state.next;
      state = {
        next: n + 1,
        drafts: [...state.drafts, { n, text, targets }],
      };
      changed();
      return n;
    },
    edit(n, text) {
      refresh();
      if (!onTray(n)) return changed();
      setDrafts(state.drafts.map((c) => (c.n === n ? { ...c, text } : c)));
    },
    remove(n) {
      refresh();
      if (!onTray(n)) return changed();
      setDrafts(state.drafts.filter((c) => c.n !== n));
    },
    clear() {
      refresh();
      if (
        !state.drafts.some((d) => d.batch === undefined && d.held === undefined)
      ) {
        return changed();
      }
      setDrafts(
        state.drafts.filter(
          (d) => d.batch !== undefined || d.held !== undefined,
        ),
      );
    },
    lock(batch) {
      refresh();
      // The most one message takes: a batch put back can leave more.
      const locked = freeOf(state.drafts).slice(0, MAX_COMMENTS);
      if (locked.length === 0) {
        changed();
        return [];
      }
      const numbers = locked.map((c) => c.n);
      locks.set(batch, { chat: current, numbers, at: now() });
      setDrafts(
        state.drafts.map((d) =>
          numbers.includes(d.n) && d.batch === undefined && d.held === undefined
            ? { ...d, batch }
            : d,
        ),
      );
      return [...locked];
    },
    release(batch) {
      const lock = locks.get(batch);
      if (lock === undefined) return;
      const kept = (drafts: Draft[]) => drafts.filter((d) => d.batch !== batch);
      // Still locked while it is rewritten: that is how its drafts are found.
      if (lock.chat === current) {
        refresh();
        setDrafts(kept(state.drafts));
      } else rewrite(lock.chat, kept);
      locks.delete(batch);
    },
    unlock(batch) {
      const lock = locks.get(batch);
      if (lock === undefined) return;
      locks.delete(batch);
      const freed = (drafts: Draft[]) =>
        drafts.map((d) => (d.batch === batch ? commentOf(d) : d));
      if (lock.chat === current) {
        refresh();
        setDrafts(freed(state.drafts));
      } else rewrite(lock.chat, freed);
    },
    unlockAll() {
      // With the locks still known, so this tab's are found to free.
      refresh();
      const elsewhere = new Set(
        [...locks.values()]
          .map((lock) => lock.chat)
          .filter((key) => key !== current),
      );
      locks.clear();
      const freed = (drafts: Draft[]) =>
        drafts.map((d) => (d.batch !== undefined ? commentOf(d) : d));
      for (const key of elsewhere) rewrite(key, (drafts) => drafts);
      if (leftNew !== null) {
        leftNew = { ...leftNew, drafts: freed(leftNew.drafts) };
      }
      if (state.drafts.some((d) => d.batch !== undefined)) {
        setDrafts(freed(state.drafts));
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
      save(NEW_CHAT, { next: 1, drafts: [] });
      const used = usedIn.get(chat);
      if (current === NEW_CHAT) {
        // Still on screen: it simply has a name now.
        current = chat;
        state = (used === undefined ? null : aboveUsed(state, used)) ?? state;
        changed();
        return;
      }
      if (born === null) return;
      // The tray moved to another chat meanwhile: what the new chat had
      // goes under the id, for when the tray comes to it.
      const there = current === chat ? state : load(chat);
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
        save(chat, merged);
      }
    },
    noteUsed(n, chat) {
      usedIn.set(chat, Math.max(usedIn.get(chat) ?? 0, n));
      if (chat !== current) return;
      const next = aboveUsed(state, n);
      if (next === null) return;
      const renumbered = next.drafts.some((d, i) => d.n !== state.drafts[i].n);
      state = next;
      if (renumbered) changed();
      else save(current, state);
    },
    storageChanged(key) {
      if (key !== null && key !== PREFIX + current) return;
      const fresh = load(current);
      // Never below what this tab has handed out already.
      state = { ...fresh, next: Math.max(fresh.next, state.next) };
      changed();
    },
    claim(batch) {
      const lock = locks.get(batch);
      if (lock === undefined) return null;
      lock.at = now();
      // `load` drops from the lock what another tab has taken meanwhile.
      const fresh = load(lock.chat);
      if (lock.chat === current) {
        state = { ...fresh, next: Math.max(fresh.next, state.next) };
        changed();
      } else {
        rewrite(lock.chat, (drafts) => drafts);
      }
      const theirs = fresh.drafts.filter((d) => d.batch === batch);
      if (theirs.length === 0) locks.delete(batch);
      return theirs.map(commentOf);
    },
    tick() {
      const at = now();
      const chats = new Set<string>();
      for (const lock of locks.values()) {
        lock.at = at;
        chats.add(lock.chat);
      }
      for (const key of chats) {
        if (key !== current) rewrite(key, (drafts) => drafts);
      }
      // The chat on screen: renewed, and what another tab stopped holding
      // is back on the tray.
      const fresh = load(current);
      state = { ...fresh, next: Math.max(fresh.next, state.next) };
      changed();
    },
  };
}
