import { Internal } from "@valbuild/core";
import type { PatchRecord } from "../stores/types";

/** An assistant conversation that made some of the edits in front of you. */
export type AssistantChat = {
  id: string;
  /**
   * What the chat is called, when this person can see it and it has a name.
   * `null` for a chat that has not been named yet, and for someone else's.
   */
  name: string | null;
  /**
   * Whether this person can open it: it is in their own list of chats (or, in
   * a proposal, the proposal's). Someone else's chat outside a proposal is
   * not, so it is said, and not offered.
   */
  canOpen: boolean;
};

/**
 * The chats these patches were made in, the one with the latest edit first.
 *
 * A patch made by hand has no chat (`sessionId` null), and one whose store
 * does not say is treated the same: a line saying "the assistant did this" is
 * only ever shown for a patch that says so.
 */
export function chatIdsOf(records: readonly PatchRecord[]): string[] {
  const latest = new Map<string, string>();
  for (const record of records) {
    if (!record.sessionId) continue;
    const at = record.createdAt ?? "";
    const before = latest.get(record.sessionId);
    if (before === undefined || at > before) {
      latest.set(record.sessionId, at);
    }
  }
  return [...latest.entries()]
    .sort((a, b) => b[1].localeCompare(a[1]))
    .map(([id]) => id);
}

export type ChatSummary = { id: string; name: string | null };

/** One page of chats, and where the next one starts (`null`: the last). */
export type ChatPage<Cursor> = {
  sessions: ChatSummary[];
  nextCursor: Cursor | null;
};

/** How many pages one lookup reads at most: 10 pages of 100 chats. */
export const MAX_CHAT_PAGES = 10;

/**
 * The chats, read page by page until every wanted one has been seen or the
 * list ends. The chat behind an old pending change can be far down the list,
 * and the first page alone named it nowhere.
 */
export async function listUntilFound<Cursor>(
  page: (cursor: Cursor | null) => Promise<ChatPage<Cursor>>,
  wanted: readonly string[],
  maxPages = MAX_CHAT_PAGES,
): Promise<ChatSummary[]> {
  const missing = new Set(wanted);
  const found: ChatSummary[] = [];
  let cursor: Cursor | null = null;
  for (let read = 0; read < maxPages; read++) {
    const res: ChatPage<Cursor> = await page(cursor);
    for (const session of res.sessions) {
      found.push(session);
      missing.delete(session.id);
    }
    if (missing.size === 0 || res.nextCursor === null) break;
    cursor = res.nextCursor;
  }
  return found;
}

/**
 * The chats this person can see, by id.
 *
 * Every row of a review asks, and one read answers all of them. A chat is
 * read again when a popover naming it opens ({@link ChatDirectory.open}),
 * not otherwise: that is when a rename since the last read would show, and
 * when a read that failed is worth trying again. A chat still not found
 * after a read is someone else's.
 */
export class ChatDirectory {
  private readonly chats = new Map<string, string | null>();
  /** Read for, or being read for, since each was last opened. */
  private readonly asked = new Set<string>();
  private loading = false;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly list: (
      wanted: readonly string[],
    ) => Promise<ChatSummary[]>,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Moves when what {@link chatOf} answers may have. */
  getVersion = (): number => this.version;

  chatOf(id: string): AssistantChat {
    if (this.chats.has(id)) {
      return { id, name: this.chats.get(id) ?? null, canOpen: true };
    }
    return { id, name: null, canOpen: false };
  }

  /**
   * These chats are about to be shown: read them again, showing what is
   * known meanwhile.
   */
  open(ids: readonly string[]): void {
    for (const id of ids) this.asked.delete(id);
    this.want(ids);
  }

  /**
   * Make sure these chats have been read for since they were opened. A read
   * already under way answers them when it arrives; the version moves then,
   * and a row that still has one not read for asks again.
   */
  want(ids: readonly string[]): void {
    if (this.loading) return;
    const unread = ids.filter((id) => !this.asked.has(id));
    if (unread.length === 0) return;
    for (const id of unread) this.asked.add(id);
    this.loading = true;
    this.list(unread)
      .then(
        (sessions) => {
          for (const session of sessions) {
            this.chats.set(session.id, session.name);
          }
        },
        (error: unknown) => {
          // Not an error for the person: the line still says the assistant
          // made the change, it just cannot name or open the chat. The next
          // open reads again.
          Internal.log.debug("Could not list assistant chats", error);
        },
      )
      .finally(() => {
        this.loading = false;
        this.version++;
        for (const listener of this.listeners) listener();
      });
  }
}
