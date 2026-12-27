import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import type { PatchId } from "@valbuild/core";
import {
  type AssistantChat,
  ChatDirectory,
  chatIdsOf,
  listUntilFound,
} from "./assistantChats";
import { useValSystem } from "../stores/react/SystemContext";
import { useAIContext, useCurrentProposal } from "../components/ValProvider";
import { useAIChatActions } from "../components/AIChatActionsContext";

export type { AssistantChat } from "./assistantChats";

/** The most the content service lists in one page of chats. */
const CHATS_PAGE = 100;

type ListChats = ReturnType<typeof useAIContext>["aiGetSessions"];
type ChatsCursor = { updatedAt: string; id: string };
const directories = new WeakMap<ListChats, Map<string, ChatDirectory>>();

/**
 * One directory per way of listing chats (per Studio) and per proposal, so
 * every row of a review shares the one read.
 */
function directoryFor(
  listChats: ListChats,
  proposal: string | null,
): ChatDirectory {
  let byProposal = directories.get(listChats);
  if (byProposal === undefined) {
    byProposal = new Map();
    directories.set(listChats, byProposal);
  }
  const key = proposal ?? "";
  let directory = byProposal.get(key);
  if (directory === undefined) {
    directory = new ChatDirectory((wanted) =>
      listUntilFound(async (cursor: ChatsCursor | null) => {
        const res = await listChats({
          limit: CHATS_PAGE,
          ...(cursor !== null ? { cursor } : {}),
          ...(proposal !== null ? { proposal } : {}),
        });
        return { sessions: res.sessions, nextCursor: res.nextCursor ?? null };
      }, wanted),
    );
    byProposal.set(key, directory);
  }
  return directory;
}

const NO_CHAT_IDS: string[] = [];

/**
 * The assistant chats that made these patches, the latest first.
 *
 * Wakes on the chain, like `usePendingPatches`, but answers with a string so
 * that a chain movement that does not change which chats made these patches
 * renders nothing. Needs only the patch store, so a row can ask it without
 * reading anything over the network.
 */
export function useChatIdsOfPatches(patchIds: readonly PatchId[]): string[] {
  const val = useValSystem();
  const idsKey = patchIds.join("\n");
  // The same ids for as long as they are the same ids: a caller builds the
  // array fresh each render.
  const ids = useMemo(() => patchIds, [idsKey]);
  const subscribe = useCallback(
    (onChange: () => void) =>
      val === null
        ? () => {}
        : val.system.patchStore.events.on("patch:chain", onChange),
    [val],
  );
  const getChatIds = useCallback(
    () =>
      val === null
        ? ""
        : chatIdsOf(val.system.patchStore.recordsOf(ids)).join("\n"),
    [val, ids],
  );
  const key = useSyncExternalStore(subscribe, getChatIds, getChatIds);
  return useMemo(() => (key === "" ? NO_CHAT_IDS : key.split("\n")), [key]);
}

/**
 * These chats, named and openable where this person can see them.
 *
 * Reads the list of chats (once, shared by every caller) when it does not
 * know one of them, so call it where the answer is about to be shown -- an
 * open popover -- rather than on every row.
 */
export function useAssistantChats(chatIds: readonly string[]): AssistantChat[] {
  const { isAIChatEnabled } = useAIChatActions();
  const { aiGetSessions } = useAIContext();
  const proposal = useCurrentProposal()?.name ?? null;
  const directory = isAIChatEnabled
    ? directoryFor(aiGetSessions, proposal)
    : null;
  const noDirectory = useCallback(() => () => {}, []);
  const zero = useCallback(() => 0, []);
  const version = useSyncExternalStore(
    directory?.subscribe ?? noDirectory,
    directory?.getVersion ?? zero,
    directory?.getVersion ?? zero,
  );
  // Read again on opening: a chat renamed, or a read that failed, since.
  useEffect(() => {
    if (directory === null || chatIds.length === 0) return;
    directory.open(chatIds);
  }, [directory, chatIds]);
  // And for whatever a read already under way when it opened did not cover.
  useEffect(() => {
    if (directory === null || chatIds.length === 0) return;
    directory.want(chatIds);
  }, [directory, chatIds, version]);
  return useMemo(
    () =>
      chatIds.map(
        (id): AssistantChat =>
          directory?.chatOf(id) ?? { id, name: null, canOpen: false },
      ),
    // `version` is what says the directory's answers moved.
    [chatIds, directory, version],
  );
}
