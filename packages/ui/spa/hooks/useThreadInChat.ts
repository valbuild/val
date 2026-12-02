import { Internal } from "@valbuild/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AIMessagesResponse,
  AITranscriptResponse,
} from "../components/ValProvider";
import type {
  ChatThreadPart,
  ChatThreadView,
} from "../components/AIChatThread";
import {
  setupIdOf,
  withSetupParam,
  withoutSetupParam,
} from "../proposals/codeMode";
import {
  compactMessages,
  compactTranscript,
  phaseLabel,
  readThread,
  setConversationThread,
  threadHasSession,
  threadPosition,
  threadWelcome,
  useConversationThread,
  type CompactMessage,
  type ConversationThread,
  type StudioPhase,
} from "./conversationThread";

/**
 * The chat's half of a thread (`conversationThread.ts`): finding it, moving
 * between its sessions as code mode goes on and off, and what to show of it.
 *
 * - **Finding it.** With `?setup=<id>` in the address, by the setup, before
 *   anything else; otherwise by the session the chat opens. Content answers
 *   `null` for a chat that is in no thread, and so does an older content
 *   service, by not answering: a normal chat either way.
 * - **Moving.** The chat is put where `threadPosition` says for the phase
 *   the Studio is in: the last session, when it is of this phase; a new one
 *   otherwise, which carries the last one on. Never while a turn runs.
 * - **Leaving.** New chat, or another chat picked from the list, leaves the
 *   thread: the person chose something else, and nothing pulls them back.
 */
export function useThreadInChat({
  phase,
  currentSessionId,
  busy,
  loadSession,
  newSession,
  readTranscript,
  readMessages,
}: {
  /**
   * The phase a message sent now would be in, from code mode; `null` while
   * that is not known -- before `/stat` says where this Studio is, or before
   * a proposal's code mode is read. Nothing is moved while it is `null`: a
   * code session restored on a reload is not left for content and then
   * opened again.
   */
  phase: StudioPhase | null;
  currentSessionId: string | null;
  /**
   * A turn runs in the open chat (this tab's, from its send, or someone
   * else's in a shared chat), or a chat is loading: the chat is not moved.
   */
  busy: boolean;
  loadSession: (sessionId: string) => unknown;
  newSession: () => void;
  /** An earlier session's transcript; `null` from content without one. */
  readTranscript: (sessionId: string) => Promise<AITranscriptResponse | null>;
  /** An earlier session's messages, for a transcript that is not whole. */
  readMessages: (sessionId: string) => Promise<AIMessagesResponse>;
}): {
  view: ChatThreadView | null;
  /** New chat: leaves the thread. */
  onNewSession: () => void;
  /** Another chat from the list: leaves the thread, unless it is in it. */
  onLoadSession: (sessionId: string) => void;
} {
  const thread = useConversationThread();
  const threadRef = useRef(thread);
  threadRef.current = thread;

  // Read once: a setup in the address is where this chat starts.
  const [setupId] = useState(() =>
    typeof window === "undefined" ? null : setupIdOf(window.location.href),
  );
  const askedRef = useRef<string | null>(null);
  /*
   * The setup is asked about once, at arrival. Asked again later -- after
   * New chat, say -- it would pull the person back into a thread they left.
   */
  const setupAnsweredRef = useRef(false);
  /*
   * Moved on each time the person leaves the thread: an answer to a question
   * asked before then is about a chat they are no longer in.
   */
  const leftRef = useRef(0);
  /*
   * The setup came back with another chat open (a `?session=` from before):
   * that chat is left for the setup's, by the move below, once nothing runs
   * in it or loads into it.
   */
  const leaveOpenChatRef = useRef(false);
  useEffect(() => {
    const now = threadRef.current;
    if (currentSessionId !== null && now !== null) {
      if (threadHasSession(now, currentSessionId)) return;
    }
    /*
     * The setup first: the session the chat opened with may be any chat,
     * and the setup in the address is the one the person came here for.
     */
    const query =
      setupId !== null && !setupAnsweredRef.current
        ? { setupId }
        : currentSessionId !== null
          ? { sessionId: currentSessionId }
          : null;
    if (query === null) return;
    const key = "setupId" in query ? `setup:${query.setupId}` : query.sessionId;
    if (askedRef.current === key) return;
    askedRef.current = key;
    let stale = false;
    let answered = false;
    const left = leftRef.current;
    void readThread(query).then((found) => {
      if (stale || left !== leftRef.current) return;
      answered = true;
      if ("setupId" in query) {
        setupAnsweredRef.current = true;
        leaveOpenChatRef.current = found !== null;
      }
      setConversationThread(found);
    });
    return () => {
      stale = true;
      // Asked again for the same key if this one was dropped unanswered.
      if (!answered && askedRef.current === key) askedRef.current = null;
    };
  }, [setupId, currentSessionId]);

  /*
   * Where the chat should be, for the phase it is in. A ref keeps one move
   * from being asked for twice while the chat gets there.
   */
  const movingRef = useRef<string | null>(null);
  useEffect(() => {
    if (thread === null || busy || phase === null) return;
    const open = currentSessionId;
    const inThread = open !== null && threadHasSession(thread, open);
    if (inThread || open === null) leaveOpenChatRef.current = false;
    const position = threadPosition(thread, phase);
    if (position.kind === "segment") {
      if (open === position.sessionId) {
        movingRef.current = null;
        return;
      }
      if (movingRef.current === position.sessionId) return;
      movingRef.current = position.sessionId;
      leaveOpenChatRef.current = false;
      loadSession(position.sessionId);
      return;
    }
    movingRef.current = null;
    if (inThread || (open !== null && leaveOpenChatRef.current)) {
      leaveOpenChatRef.current = false;
      newSession();
    }
  }, [thread, phase, currentSessionId, busy, loadSession, newSession]);

  /*
   * The address always names where the conversation is, so a reload opens it
   * there: the session (`?session=`) once the chat is in one of the
   * thread's, and the setup (`?setup=`) while it is in a new one that has
   * not been sent anything -- before the first message, and after code mode
   * went on or off. Leaving the thread takes the setup out.
   */
  const locatorSetup =
    thread === null
      ? null
      : currentSessionId === null
        ? thread.setup.id
        : threadHasSession(thread, currentSessionId)
          ? null
          : undefined;
  useEffect(() => {
    if (locatorSetup === undefined || thread === null) return;
    replaceAddress(
      locatorSetup === null
        ? withoutSetupParam(window.location.href)
        : withSetupParam(window.location.href, locatorSetup),
    );
  }, [locatorSetup, thread]);

  const transcripts = useEarlierTranscripts(
    thread,
    currentSessionId,
    readTranscript,
    readMessages,
  );

  const view = useMemo<ChatThreadView | null>(
    () =>
      thread === null
        ? null
        : threadView(
            thread,
            phase ?? thread.segments.at(-1)?.phase ?? "code",
            transcripts.of,
          ),
    [thread, phase, transcripts],
  );

  const leave = useCallback(() => {
    leftRef.current += 1;
    setupAnsweredRef.current = true;
    leaveOpenChatRef.current = false;
    setConversationThread(null);
    replaceAddress(withoutSetupParam(window.location.href));
  }, []);
  const onNewSession = useCallback(() => {
    leave();
    newSession();
  }, [leave, newSession]);
  const onLoadSession = useCallback(
    (sessionId: string) => {
      const now = threadRef.current;
      if (now === null || !threadHasSession(now, sessionId)) leave();
      loadSession(sessionId);
    },
    [leave, loadSession],
  );

  return { view, onNewSession, onLoadSession };
}

function replaceAddress(href: string): void {
  if (typeof window === "undefined" || href === window.location.href) return;
  window.history.replaceState(window.history.state, "", href);
}

/**
 * What the chat shows of `thread` in `phase`: the setup and the sessions
 * before the one shown, each under its phase line, and the welcome while the
 * shown part is a new session. The hook's, and the stories'.
 */
export function threadView(
  thread: ConversationThread,
  phase: StudioPhase,
  transcriptOf: (sessionId: string) => ChatThreadPart["messages"],
): ChatThreadView {
  const position = threadPosition(thread, phase);
  const shownIndex =
    position.kind === "segment"
      ? thread.segments.findIndex(
          (segment) => segment.sessionId === position.sessionId,
        )
      : thread.segments.length;
  const earlier: ChatThreadPart[] = [
    {
      key: `setup:${thread.setup.id}`,
      phase: "setup",
      label: phaseLabel("setup"),
      messages: {
        kind: "ready",
        list: thread.setup.messages.map((message, index) => ({
          id: `setup-${index}`,
          role: message.role,
          text: message.text,
          tools: 0,
        })),
      },
    },
    ...thread.segments.slice(0, shownIndex).map(
      (segment): ChatThreadPart => ({
        key: segment.sessionId,
        phase: segment.phase,
        label: phaseLabel(segment.phase),
        messages: transcriptOf(segment.sessionId),
      }),
    ),
  ];
  return {
    earlier,
    current: { phase, label: phaseLabel(phase) },
    // The first part in the Studio is code mode: the setup sends the
    // person there, and code mode may come on a moment after they arrive.
    welcome:
      position.kind === "first"
        ? threadWelcome(thread.setup, "code")
        : position.kind === "continue"
          ? threadWelcome(thread.setup, phase)
          : null,
  };
}

type TranscriptState = ChatThreadPart["messages"];

/**
 * The earlier sessions' transcripts, compact, read once per session and kept
 * for the tab: an earlier part of a thread does not change.
 */
const transcriptCache = new Map<string, CompactMessage[]>();

function useEarlierTranscripts(
  thread: ConversationThread | null,
  currentSessionId: string | null,
  readTranscript: (sessionId: string) => Promise<AITranscriptResponse | null>,
  readMessages: (sessionId: string) => Promise<AIMessagesResponse>,
): { of: (sessionId: string) => TranscriptState } {
  const [states, setStates] = useState<
    Record<string, "loading" | "failed" | "ready">
  >({});
  const [attempt, setAttempt] = useState(0);
  /*
   * The session the chat is in can still change -- code mode turned on
   * again goes back to it -- so what was kept of it is read again the next
   * time it is an earlier part.
   */
  useEffect(() => {
    if (currentSessionId === null) return;
    transcriptCache.delete(currentSessionId);
    setStates((before) => {
      if (before[currentSessionId] === undefined) return before;
      const { [currentSessionId]: _dropped, ...rest } = before;
      return rest;
    });
  }, [currentSessionId]);
  const wanted = useMemo(
    () =>
      (thread?.segments ?? [])
        .map((segment) => segment.sessionId)
        .filter((sessionId) => sessionId !== currentSessionId),
    [thread, currentSessionId],
  );
  useEffect(() => {
    let stale = false;
    for (const sessionId of wanted) {
      if (transcriptCache.has(sessionId)) continue;
      setStates((before) =>
        before[sessionId] === "loading"
          ? before
          : { ...before, [sessionId]: "loading" },
      );
      readEarlierPart(sessionId, readTranscript, readMessages)
        .then((compact) => {
          if (stale) return;
          transcriptCache.set(sessionId, compact);
          setStates((before) => ({ ...before, [sessionId]: "ready" }));
        })
        .catch((error) => {
          if (stale) return;
          Internal.log.debug("Could not read an earlier part", error);
          setStates((before) => ({ ...before, [sessionId]: "failed" }));
        });
    }
    return () => {
      stale = true;
    };
  }, [wanted, readTranscript, readMessages, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return useMemo(
    () => ({
      of: (sessionId: string): TranscriptState => {
        const cached = transcriptCache.get(sessionId);
        if (cached !== undefined) return { kind: "ready", list: cached };
        return states[sessionId] === "failed"
          ? { kind: "failed", onRetry: retry }
          : { kind: "loading" };
      },
    }),
    [states, retry],
  );
}

/**
 * An earlier part, compact: its transcript when content has the whole of
 * it, and otherwise its messages, as the chat itself falls back
 * (`chatMessagesOf`). A transcript that cannot be read is not a part that
 * cannot be: the messages are read instead.
 */
export async function readEarlierPart(
  sessionId: string,
  readTranscript: (sessionId: string) => Promise<AITranscriptResponse | null>,
  readMessages: (sessionId: string) => Promise<AIMessagesResponse>,
): Promise<CompactMessage[]> {
  const transcript = await readTranscript(sessionId).catch((error: unknown) => {
    Internal.log.debug("Could not read an earlier part's transcript", error);
    return null;
  });
  if (transcript !== null && transcript.complete) {
    return compactTranscript(transcript.entries);
  }
  return compactMessages((await readMessages(sessionId)).messages);
}
