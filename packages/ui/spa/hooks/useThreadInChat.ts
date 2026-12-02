import { Internal } from "@valbuild/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AITranscriptResponse } from "../components/ValProvider";
import type {
  ChatThreadPart,
  ChatThreadView,
} from "../components/AIChatThread";
import { setupIdOf, withoutSetupParam } from "../proposals/codeMode";
import {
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
}: {
  /** The phase a message sent now would be in: from code mode. */
  phase: StudioPhase;
  currentSessionId: string | null;
  /** A turn runs, or a chat is loading: the chat is not moved now. */
  busy: boolean;
  loadSession: (sessionId: string) => unknown;
  newSession: () => void;
  /** An earlier session's transcript; `null` from content without one. */
  readTranscript: (sessionId: string) => Promise<AITranscriptResponse | null>;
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
  const currentSessionIdRef = useRef(currentSessionId);
  currentSessionIdRef.current = currentSessionId;
  const newSessionRef = useRef(newSession);
  newSessionRef.current = newSession;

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
    void readThread(query).then((found) => {
      if (stale) return;
      answered = true;
      if ("setupId" in query) setupAnsweredRef.current = true;
      setConversationThread(found);
      /*
       * Arriving from the setup with another chat open (a `?session=` from
       * before, or kept by the tab): the setup is what the person came for,
       * so that chat is left, and they can pick it from the list again.
       */
      const open = currentSessionIdRef.current;
      if (
        "setupId" in query &&
        found !== null &&
        open !== null &&
        !threadHasSession(found, open)
      ) {
        newSessionRef.current();
      }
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
    if (thread === null || busy) return;
    const position = threadPosition(thread, phase);
    if (position.kind === "segment") {
      if (currentSessionId === position.sessionId) {
        movingRef.current = null;
        return;
      }
      if (movingRef.current === position.sessionId) return;
      movingRef.current = position.sessionId;
      loadSession(position.sessionId);
      return;
    }
    movingRef.current = null;
    if (
      currentSessionId !== null &&
      threadHasSession(thread, currentSessionId)
    ) {
      newSession();
    }
  }, [thread, phase, currentSessionId, busy, loadSession, newSession]);

  /*
   * Once the thread has a session, the address names it (`?session=`) and
   * the session finds its thread: the setup comes out of the address, so a
   * reload, or a link, opens the conversation where it is.
   */
  const hasSegments = (thread?.segments.length ?? 0) > 0;
  useEffect(() => {
    if (!hasSegments || typeof window === "undefined") return;
    const href = window.location.href;
    const without = withoutSetupParam(href);
    if (without !== href) {
      window.history.replaceState(window.history.state, "", without);
    }
  }, [hasSegments]);

  const transcripts = useEarlierTranscripts(
    thread,
    currentSessionId,
    readTranscript,
  );

  const view = useMemo<ChatThreadView | null>(
    () => (thread === null ? null : threadView(thread, phase, transcripts.of)),
    [thread, phase, transcripts],
  );

  const onNewSession = useCallback(() => {
    setConversationThread(null);
    newSession();
  }, [newSession]);
  const onLoadSession = useCallback(
    (sessionId: string) => {
      const now = threadRef.current;
      if (now !== null && !threadHasSession(now, sessionId)) {
        setConversationThread(null);
      }
      loadSession(sessionId);
    },
    [loadSession],
  );

  return { view, onNewSession, onLoadSession };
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
): { of: (sessionId: string) => TranscriptState } {
  const [states, setStates] = useState<
    Record<string, "loading" | "failed" | "ready">
  >({});
  const [attempt, setAttempt] = useState(0);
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
      readTranscript(sessionId)
        .then((transcript) => {
          if (stale) return;
          transcriptCache.set(
            sessionId,
            transcript === null ? [] : compactTranscript(transcript.entries),
          );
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
  }, [wanted, readTranscript, attempt]);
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
