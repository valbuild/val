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

type ChatSummary = { id: string; name: string | null };

/**
 * The chats this person can see, by id.
 *
 * Read when a row asks for a chat it does not know, and not again for that
 * chat: every row of a review asks, and one list answers all of them. A chat
 * that is not in the list after reading it is someone else's (or older than
 * the first page), and asking again would only read the same list.
 */
export class ChatDirectory {
  private readonly chats = new Map<string, string | null>();
  private readonly asked = new Set<string>();
  private loading = false;
  private version = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly list: () => Promise<ChatSummary[]>) {}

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
   * Make sure these chats have been looked for. A list already being read
   * answers them when it arrives; the version moves then, and a row that
   * still has an unknown one asks again.
   */
  want(ids: readonly string[]): void {
    if (this.loading) return;
    const unknown = ids.filter(
      (id) => !this.chats.has(id) && !this.asked.has(id),
    );
    if (unknown.length === 0) return;
    for (const id of unknown) this.asked.add(id);
    this.loading = true;
    this.list()
      .then(
        (sessions) => {
          for (const session of sessions) {
            this.chats.set(session.id, session.name);
          }
        },
        (error: unknown) => {
          // Not an error for the person: the line still says the assistant
          // made the change, it just cannot name or open the chat.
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
