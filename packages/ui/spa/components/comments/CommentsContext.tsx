import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from "react";
import { useSessionParam } from "../ValRouter";
import { browserStorage } from "../../publish/browserStorage";
import { tabStorage } from "../../hooks/redeliveredWrites";
import {
  createValueStore,
  useStoreValue,
  type ValueStore,
} from "../../stores/react/useStoreValue";
import type { AssistantComment } from "./assistantComments";
import {
  LOCK_RENEW_MS,
  createCommentStore,
  NEW_CHAT,
  type CommentStore,
} from "./commentStore";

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
  /**
   * Whether the assistant is mounted. While it is, the chat it shows decides
   * whose drafts the tray holds (`AIChatSurface`); while it is not, the URL
   * does (`CommentsFollowChat`). One at a time, so they never pull the tray
   * two ways -- the URL can name another chat while the panel stays.
   */
  assistantOpen: ValueStore<boolean>;
};

/** A fresh `Comments`, over a store. */
export function createComments(store: CommentStore): Comments {
  return {
    store,
    mode: createValueStore(false),
    sendRequested: createValueStore(false),
    assistantOpen: createValueStore(false),
  };
}

const CommentsContext = createContext<Comments | null>(null);

export function CommentsProvider({
  children,
  value,
  enabled = true,
}: {
  children: ReactNode;
  /** For tests and stories; the Studio makes its own. */
  value?: Comments;
  /**
   * Whether there is an assistant to send comments to. Without one there
   * are no comments at all: no mode, no long-press, no pins.
   */
  enabled?: boolean;
}) {
  const comments = useMemo<Comments>(
    () =>
      value ??
      createComments(
        createCommentStore(browserStorage(), NEW_CHAT, tabStorage()),
      ),
    [value],
  );
  return (
    <CommentsContext.Provider value={enabled ? comments : null}>
      {children}
    </CommentsContext.Provider>
  );
}

/**
 * The tray shows the drafts of the chat in the URL, whether the assistant
 * is open or not: comments are written with it closed too (a phone's
 * long-press), and must be under the chat they will be sent in. Rendered
 * once, by the shell, inside {@link CommentsProvider}.
 */
export function CommentsFollowChat() {
  const comments = useComments();
  const { sessionParam } = useSessionParam();
  const assistantOpen = useStoreValue(
    comments?.assistantOpen.subscribe ?? noSubscribe,
    comments?.assistantOpen.get ?? off,
  );
  useEffect(() => {
    if (assistantOpen) return;
    comments?.store.setChat(sessionParam ?? NEW_CHAT);
  }, [comments, sessionParam, assistantOpen]);
  /*
   * Another tab on the same chat wrote its drafts: read them, so neither
   * tab writes over the other's or numbers a comment the other already has.
   */
  useEffect(() => {
    if (comments === null || typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) =>
      comments.store.storageChanged(event.key);
    window.addEventListener("storage", onStorage);
    // This tab's locks are still held; another tab's, gone, are let go.
    const tick = () => comments.store.tick();
    const timer = window.setInterval(tick, LOCK_RENEW_MS);
    // Timers sleep in a hidden or frozen page: say so again on waking.
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    // A page closing or reloading takes its waiting messages with it: their
    // comments are drafts again, for the next page and for other tabs. One
    // kept for going back to (`persisted`) keeps them.
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) comments.store.unlockAll();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", tick);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", tick);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [comments]);
  return null;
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
