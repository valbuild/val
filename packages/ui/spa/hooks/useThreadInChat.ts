import { Internal } from "@valbuild/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "../components/AIChat";
import type {
  ChatThreadItem,
  ChatThreadView,
  ProgressLineView,
} from "../components/AIChatThread";
import {
  setupIdOf,
  useCodeModeState,
  withSetupParam,
  withoutSetupParam,
} from "../proposals/codeMode";
import { finishedHere } from "../proposals/finishedProposal";
import { backoffDelayMs, retryWithBackoff } from "../utils/retryWithBackoff";
import {
  CONTENT_WELCOME,
  briefSent,
  markBriefSent,
  phaseLabel,
  readThread,
  setConversationThread,
  setupProposalName,
  takeReturning,
  threadHasSession,
  threadPosition,
  useConversationThread,
  useProposalFacts,
  useSiteLinks,
  type ConversationThread,
  type ProposalFacts,
  type SetupForStudio,
  type SiteLinks,
  type StudioPhase,
  type ThreadQuery,
} from "./conversationThread";
import {
  firstVersionUnfinished,
  noteFirstTurnSent,
  noteSetupAnswered,
  reportChatPhase,
  setupDismissed,
  setupSessionRead,
  setupTabState,
  useSetupMode,
  type SetupMode,
} from "./setupMode";

/**
 * The chat's half of a thread (`conversationThread.ts`): finding it, moving
 * between its sessions as code mode goes on and off, and what to show of it.
 *
 * - **Finding it.** With `?setup=<id>` in the address, by the setup, before
 *   anything else; otherwise by the session the chat opens; and with
 *   neither, by the proposal the Studio is in, for a person who opened it
 *   from the list while its first version is being built. Content answers
 *   `null` for a chat that is in no thread, and an older one that does not
 *   know the question answers `null` or not at all: a normal chat either way.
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
  readChat,
  canSendBrief,
  sendBrief,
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
  /**
   * An earlier session, as the chat shows a chat it opens: `useAI`'s own
   * reader, so an earlier part is drawn exactly as it was when it was live.
   */
  readChat: (sessionId: string) => Promise<ChatMessage[]>;
  /** The assistant can take a message now: connected, with a model. */
  canSendBrief: boolean;
  /**
   * Send the brief, with the setup's picture, as the person's first message:
   * content cannot start the conversation, so the Studio does, once.
   *
   * Resolves to whether it was sent: when it was not, it is asked to again.
   * The picture is uploaded first, so `wanted` says, right before it is sent,
   * whether it still goes in this chat.
   */
  sendBrief: (setup: SetupForStudio, wanted: () => boolean) => Promise<boolean>;
}): {
  view: ChatThreadView | null;
  /** New chat: leaves the thread. */
  onNewSession: () => void;
  /** Another chat from the list: leaves the thread, unless it is in it. */
  onLoadSession: (sessionId: string) => void;
} {
  const thread = useConversationThread();
  const build = useSetupMode();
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
  /** The proposal this Studio is in, once it has been read. */
  const here = useCodeModeState().proposal?.name ?? null;
  /** The proposals asked about by name: once each, at arrival. */
  const proposalsAskedRef = useRef(new Set<string>());
  /**
   * The setup whose brief is on its way, until it is sent: the open chat is
   * the setup's, also when the brief's picture gave it a session that the
   * thread does not have yet.
   */
  const briefFor = useRef<string | null>(null);
  const movingRef = useRef<string | null>(null);
  /*
   * Asked back into the thread it left (Try again, from another chat): that
   * chat is left for the setup's, as when the setup came back with another
   * open. First of the effects, so the ones below know.
   */
  useEffect(() => {
    if (thread === null || !takeReturning()) return;
    leftRef.current += 1;
    leaveOpenChatRef.current = true;
    movingRef.current = null;
  }, [thread]);
  useEffect(() => {
    const now = threadRef.current;
    // The open chat is about to be left: whose it is does not matter.
    if (now !== null && leaveOpenChatRef.current) return;
    if (currentSessionId !== null && now !== null) {
      if (threadHasSession(now, currentSessionId)) return;
      if (briefFor.current === now.setup.id) return;
    }
    /*
     * The setup first: the session the chat opened with may be any chat,
     * and the setup in the address is the one the person came here for.
     */
    const query: ThreadQuery | null =
      setupId !== null && !setupAnsweredRef.current
        ? { setupId }
        : currentSessionId !== null
          ? { sessionId: currentSessionId }
          : setupId === null &&
              now === null &&
              leftRef.current === 0 &&
              here !== null &&
              !proposalsAskedRef.current.has(here) &&
              finishedHere(here) === null
            ? { proposal: here }
            : null;
    if (query === null) return;
    const key =
      "setupId" in query
        ? `setup:${query.setupId}`
        : "proposal" in query
          ? `proposal:${query.proposal}`
          : query.sessionId;
    if (askedRef.current === key) return;
    askedRef.current = key;
    let stale = false;
    let answered = false;
    const left = leftRef.current;
    void readThread(query).then((found) => {
      if (stale || left !== leftRef.current) return;
      answered = true;
      if ("proposal" in query) {
        proposalsAskedRef.current.add(query.proposal);
        // Only a first version still to be built: once it is there, the
        // proposal is any other, and opens with no chat.
        if (found?.setup.firstVersion?.status !== "building") return;
      }
      if ("setupId" in query) {
        setupAnsweredRef.current = true;
        leaveOpenChatRef.current = found !== null;
      }
      setConversationThread(found);
      // After the thread, so setup mode never sees "answered" without it.
      if ("setupId" in query) noteSetupAnswered();
    });
    return () => {
      stale = true;
      // Asked again for the same key if this one was dropped unanswered.
      if (!answered && askedRef.current === key) askedRef.current = null;
    };
  }, [setupId, currentSessionId, here]);

  /*
   * Where the chat should be, for the phase it is in. A ref keeps one move
   * (`movingRef`) from being asked for twice while the chat gets there.
   *
   * Whether the chat got there: what Try again waits for, so its message goes
   * to the part it belongs in and not the one being left. A part that could
   * not be loaded leaves an empty chat, where a message starts a new part of
   * the same phase. Before the move below, so `movingRef` is still what the
   * last one asked for.
   */
  useEffect(() => {
    const position =
      thread === null || phase === null ? null : threadPosition(thread, phase);
    const inPlace =
      !busy &&
      (position === null ||
        (position.kind === "segment"
          ? currentSessionId === position.sessionId ||
            (currentSessionId === null &&
              movingRef.current === position.sessionId)
          : currentSessionId === null));
    reportChatPhase(inPlace ? phase : null);
  }, [thread, phase, currentSessionId, busy]);
  useEffect(() => () => reportChatPhase(null), []);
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
   *
   * And the setup for as long as its first version is being built, whatever
   * the session: a reload then knows from its first frame that it may be in
   * setup mode (`arriving`), rather than drawing the Studio as an ordinary
   * one, nothing locked, until the session has been traced back to it.
   */
  const building =
    thread?.setup.firstVersion?.status === "building" &&
    (build.kind === "arriving" || firstVersionUnfinished(build));
  const locatorSetup =
    thread === null
      ? null
      : currentSessionId === null || building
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

  /*
   * The brief, sent for the person: once, when the Studio arrives from the
   * setup in code mode with nothing said yet. A reload does not send it
   * again -- by then content has linked the session (the thread has a
   * segment), and until it has, this tab remembers it sent it.
   *
   * Sent, not asked to be: its picture is uploaded first, and the connection
   * can go, or the free AI run out, meanwhile. It is then sent again once the
   * assistant can take it, or it would be lost and the first version with it.
   */
  const briefSentRef = useRef<string | null>(null);
  const briefSendingRef = useRef(false);
  const [briefTries, setBriefTries] = useState(0);
  const sendBriefRef = useRef(sendBrief);
  sendBriefRef.current = sendBrief;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    if (thread === null || busy || phase !== "code" || !canSendBrief) return;
    const { setup } = thread;
    const { id } = setup;
    if (thread.segments.length > 0) return;
    if (currentSessionId !== null && briefFor.current !== id) return;
    if (briefSendingRef.current) return;
    if (briefSentRef.current === id || briefSent(id)) return;
    if (setup.brief.trim() === "") return;
    // Dismissed before it went: building it now would be against their word.
    if (setupDismissed(id)) return;
    briefFor.current = id;
    briefSendingRef.current = true;
    // Without code mode the assistant has no tools to build it with.
    const wanted = () =>
      briefFor.current === id &&
      phaseRef.current === "code" &&
      !setupDismissed(id);
    void sendBriefRef
      .current(setup, wanted)
      .catch((error: unknown) => {
        Internal.log.warn("The setup's prompt could not be sent", error);
        return false;
      })
      .then((sent) => {
        briefSendingRef.current = false;
        if (sent) {
          briefFor.current = null;
          briefSentRef.current = id;
          markBriefSent(id);
          // Its turn builds the first version, and how it ends decides when
          // that is done (`setupMode.ts`).
          if (setup.firstVersion !== null) noteFirstTurnSent();
        } else if (wanted()) {
          setTimeout(
            () => setBriefTries((tries) => tries + 1),
            backoffDelayMs(Math.min(briefTries, 4) + 2),
          );
        } else {
          // The chat may have come back for it while this one was on its way.
          setBriefTries((tries) => tries + 1);
        }
      });
  }, [thread, busy, phase, canSendBrief, currentSessionId, briefTries]);

  /*
   * The first version's steps and how its turn went, after a reload: from
   * every part of the conversation, since Try again runs in the one the chat
   * is in -- also once it is ready, for the steps that were done. `useAI` takes
   * them from any part it reads; this is for the ones it read before the
   * thread was known, or has not read. Asked again when it
   * cannot be read: the site is not ready before all of it is.
   */
  const setupSessions =
    thread === null || thread.setup.firstVersion === null
      ? ""
      : thread.segments.map((segment) => segment.sessionId).join(" ");
  const partsReadRef = useRef(new Set<string>());
  useEffect(() => {
    if (setupSessions === "" || setupTabState().awaitingFirstTurn) return;
    for (const sessionId of setupSessions.split(" ")) {
      if (setupSessionRead(sessionId) || partsReadRef.current.has(sessionId)) {
        continue;
      }
      partsReadRef.current.add(sessionId);
      retryWithBackoff(
        async () => {
          if (setupSessionRead(sessionId)) return;
          await readChat(sessionId);
          if (!setupSessionRead(sessionId)) {
            throw new Error("The transcript could not be read");
          }
        },
        { isTransient: () => true },
      ).catch((error) => {
        Internal.log.debug("Could not read the first version's steps", error);
      });
    }
  }, [setupSessions, readChat]);

  const parts = useEarlierParts(thread, currentSessionId, readChat);
  const proposalFacts = useProposalFacts(
    thread === null ? null : setupProposalName(thread.setup),
  );
  const site = useSiteLinks();

  const view = useMemo<ChatThreadView | null>(
    () =>
      thread === null
        ? null
        : threadView(
            thread,
            phase ?? thread.segments.at(-1)?.phase ?? "code",
            parts.of,
            proposalFacts,
            site,
            build,
          ),
    [thread, phase, parts, proposalFacts, site, build],
  );

  const leave = useCallback(() => {
    leftRef.current += 1;
    setupAnsweredRef.current = true;
    leaveOpenChatRef.current = false;
    briefFor.current = null;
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
 * What the chat shows of `thread` in `phase` (see `ChatThreadView`): the
 * brief and the setup's progress lines first; then the sessions before the
 * one shown, a phase line wherever the phase changed, and "Published" after
 * the code session that published the site -- with its address and the way
 * to a domain of its own, shown there once; and what the assistant says
 * when code mode was just turned off. The hook's, and the stories'.
 */
export function threadView(
  thread: ConversationThread,
  phase: StudioPhase,
  partOf: (
    sessionId: string,
  ) => Extract<ChatThreadItem, { kind: "part" }>["messages"],
  proposal: ProposalFacts | null,
  site: SiteLinks,
  /** Setup mode, for a setup whose first version the Studio builds. */
  build: SetupMode = { kind: "off" },
): ChatThreadView {
  const { setup, segments } = thread;
  const position = threadPosition(thread, phase);
  const shownIndex =
    position.kind === "segment"
      ? segments.findIndex(
          (segment) => segment.sessionId === position.sessionId,
        )
      : segments.length;
  const published: ChatThreadItem | null =
    proposal?.published === true
      ? {
          kind: "published",
          key: "published",
          address: site.url,
          domainsUrl: site.domainsUrl,
        }
      : null;
  /** The last code session before the shown one: where the site went live. */
  const lastCode = segments
    .slice(0, shownIndex + 1)
    .map((segment) => segment.phase)
    .lastIndexOf("code");
  const phaseLineAt = (index: number, at: StudioPhase): string | null =>
    index === 0 ? null : phaseLabel(at);
  const earlier: ChatThreadItem[] = [];
  segments.slice(0, shownIndex).forEach((segment, index) => {
    earlier.push({
      kind: "part",
      key: segment.sessionId,
      phaseLine: phaseLineAt(index, segment.phase),
      startsWithBrief: index === 0,
      messages: partOf(segment.sessionId),
    });
    if (published !== null && index === lastCode) earlier.push(published);
  });
  return {
    brief: {
      id: `setup-brief-${setup.id}`,
      role: "user",
      content: setup.brief,
      status: "complete",
      ...(setup.picture !== null
        ? {
            attachments: [
              {
                key: `setup-picture-${setup.id}`,
                name: setup.picture.name,
                mimeType: /^data:([^;,]+)/.exec(setup.picture.dataUrl)?.[1],
                previewUrl: setup.picture.dataUrl,
              },
            ],
          }
        : {}),
    },
    prompt:
      setup.firstVersion === null
        ? null
        : { brief: setup.brief, picture: setup.picture, build },
    progress:
      setup.firstVersion === null
        ? progressLines(setup, proposal, segments.length > 0)
        : [],
    earlier,
    current: { phase, phaseLine: phaseLineAt(shownIndex, phase) },
    liveStartsWithBrief: shownIndex === 0,
    after: published !== null && shownIndex === lastCode ? [published] : [],
    welcome: position.kind === "continue" ? CONTENT_WELCOME : null,
  };
}

/**
 * The setup's progress lines as rows. The building line spins until the
 * proposal's first version is built, which the Studio reads from the
 * proposal itself; a choice that was not applied says why.
 */
export function progressLines(
  setup: SetupForStudio,
  proposal: ProposalFacts | null,
  started: boolean,
): ProgressLineView[] {
  return setup.progress.map((line, index): ProgressLineView => {
    const base = {
      key: `${line.kind}-${index}`,
      text: line.text,
      change: line.change,
      swatches: line.kind === "look" ? line.swatches : [],
    };
    switch (line.kind) {
      case "name":
      case "look":
        return line.applied
          ? { ...base, state: "done", detail: null }
          : { ...base, state: "skipped", detail: line.reason };
      case "building": {
        if (line.status === "failed") {
          return { ...base, state: "failed", detail: line.reason };
        }
        const built =
          proposal === null ? started : proposal.built || proposal.published;
        return { ...base, state: built ? "done" : "working", detail: null };
      }
      default:
        return { ...base, state: "done", detail: null };
    }
  });
}

type PartState = Extract<ChatThreadItem, { kind: "part" }>["messages"];

/**
 * The earlier sessions, read once per session and kept for the tab -- until
 * one is the chat's session again (code mode turned on again goes back to
 * it), when it can change, so it is read again the next time it is earlier.
 */
const partCache = new Map<string, ChatMessage[]>();

function useEarlierParts(
  thread: ConversationThread | null,
  currentSessionId: string | null,
  readChat: (sessionId: string) => Promise<ChatMessage[]>,
): { of: (sessionId: string) => PartState } {
  const [states, setStates] = useState<
    Record<string, "loading" | "failed" | "ready">
  >({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (currentSessionId === null) return;
    partCache.delete(currentSessionId);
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
      if (partCache.has(sessionId)) continue;
      setStates((before) =>
        before[sessionId] === "loading"
          ? before
          : { ...before, [sessionId]: "loading" },
      );
      readChat(sessionId)
        .then((messages) => {
          if (stale) return;
          partCache.set(sessionId, messages);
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
  }, [wanted, readChat, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return useMemo(
    () => ({
      of: (sessionId: string): PartState => {
        const cached = partCache.get(sessionId);
        if (cached !== undefined) return { kind: "ready", list: cached };
        return states[sessionId] === "failed"
          ? { kind: "failed", onRetry: retry }
          : { kind: "loading" };
      },
    }),
    [states, retry],
  );
}
