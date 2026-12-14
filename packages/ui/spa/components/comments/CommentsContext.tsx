import { createContext, useContext, useMemo, type ReactNode } from "react";
import { browserStorage } from "../../publish/browserStorage";
import {
  createValueStore,
  useStoreValue,
  type ValueStore,
} from "../../stores/react/useStoreValue";
import type { AssistantComment } from "./assistantComments";
import { createCommentStore, type CommentStore } from "./commentStore";

/**
 * Comments for the assistant, for the whole Studio: the drafts and whether
 * comment mode is on. The value never changes (both are stores), so a
 * reader renders only when what it reads moves. See `commentStore.ts`.
 *
 * Absent outside the Studio's shell -- a story, a test -- where there is
 * nothing to comment on, and the composer does not offer it.
 */
export type Comments = {
  store: CommentStore;
  /** Comment mode: on until Esc, Done or the button. */
  mode: ValueStore<boolean>;
  /**
   * Set by the phone's comment bar, whose Send is not beside the composer:
   * the assistant sends the drafts when it sees this, then clears it. The
   * shell brings the assistant to the front for it, which mounts it if it
   * was not open.
   */
  sendRequested: ValueStore<boolean>;
};

/** A fresh `Comments`, over a store. */
export function createComments(store: CommentStore): Comments {
  return {
    store,
    mode: createValueStore(false),
    sendRequested: createValueStore(false),
  };
}

const CommentsContext = createContext<Comments | null>(null);

export function CommentsProvider({
  children,
  value,
}: {
  children: ReactNode;
  /** For tests and stories; the Studio makes its own. */
  value?: Comments;
}) {
  const comments = useMemo<Comments>(
    () => value ?? createComments(createCommentStore(browserStorage())),
    [value],
  );
  return (
    <CommentsContext.Provider value={comments}>
      {children}
    </CommentsContext.Provider>
  );
}

export function useComments(): Comments | null {
  return useContext(CommentsContext);
}

const off = () => false;
const noSubscribe = () => () => {};

/** Whether comment mode is on. Renders only when it turns on or off. */
export function useCommentModeOn(): boolean {
  const comments = useComments();
  return useStoreValue(
    comments?.mode.subscribe ?? noSubscribe,
    comments?.mode.get ?? off,
  );
}

const none: readonly AssistantComment[] = [];
const noList = () => none;

/** The drafts, for the tray and the send button. */
export function useCommentDrafts(): readonly AssistantComment[] {
  const comments = useComments();
  return useStoreValue(
    comments?.store.subscribe ?? noSubscribe,
    comments?.store.list ?? noList,
  );
}
