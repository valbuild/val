import { useCallback, useEffect, useRef } from "react";
import { useComments } from "./comments/CommentsContext";
import { NEW_CHAT } from "./comments/commentStore";
import type { CommentTarget } from "./comments/assistantComments";
import { useGetNavPath } from "./ValFieldProvider";
import { VAL_AI_SESSION_STORAGE_KEY } from "@valbuild/shared/internal";
import { AIChat, type AIChatHandle } from "./AIChat";
import { useAI } from "../hooks/useAI";
import { useAIChatActions } from "./AIChatActionsContext";
import {
  useAIConnectionError,
  useAIModelSelection,
  useAvailableAIModel,
  useValMode,
} from "./ValProvider";
import { useNavigation, useSessionParam } from "./ValRouter";
import { useAssistantAvailability } from "../hooks/useAssistantAvailability";
import { EnableAssistantPrompt } from "./EnableAssistantPrompt";
import { AiSetup } from "./shell/AiSetup";
import { ShareChatLink } from "./proposals/ShareChatLink";
import { useAssistantPage } from "./shell/canvas/AssistantPage";
import { ChecksBar, FIX_IT_MESSAGE } from "./ChecksBar";
import {
  DependencyProgressBar,
  FIX_DEPENDENCIES_MESSAGE,
} from "./proposals/DependencyProgressBar";

/**
 * The assistant, wired.
 *
 * `AIChat` is the presentation — messages, composer, the session list — and
 * `useAI` is everything behind it: the socket, and the implementation of every
 * tool the assistant can call. This is the seam that joins them, plus the one
 * piece of bookkeeping neither owns: which conversation the URL is pointing at.
 *
 * It exists as its own component because it used to be inlined in the studio's
 * old right-hand tools column, which meant the assistant lived inside a layout.
 * That layout is gone and the shell renders this in a panel; the next surface
 * will render it somewhere else again. Only the container ever changes, so only
 * the container should have to be written.
 *
 * Mounted only while its container is on screen, which in the shell means while
 * the panel is open. That costs less than it looks: the SOCKET belongs to
 * `ValProvider` and stays up either way, so what is lost on unmount is the
 * transcript on screen — and that is read back from the service by session id.
 * What is genuinely lost is a turn in flight, whose tool calls have nobody to
 * answer them until the panel is open again.
 */
export function AIChatSurface({ className }: { className?: string }) {
  /**
   * Nobody has said whether this project has an assistant, so ask before there
   * is a conversation at all — see `EnableAssistantPrompt`. Before the hooks
   * below, because a chat that cannot be used should not be opening sockets and
   * loading sessions behind the offer.
   */
  const assistant = useAssistantAvailability();
  if (assistant === "unconfigured") {
    return (
      <div className={className}>
        <EnableAssistantPrompt />
      </div>
    );
  }
  return <ConnectedChat className={className} />;
}

function ConnectedChat({ className }: { className?: string }) {
  const chatRef = useRef<AIChatHandle | null>(null);
  const mode = useValMode();
  /**
   * Why the assistant cannot be reached, once the studio has given up.
   *
   * Read here rather than passed down from the shell: it belongs with the
   * composer it replaces, and the shell has no business knowing that the socket
   * is the reason its panel looks different.
   */
  const unavailable = useAIConnectionError();
  const { chatEditorRef, flushPendingFieldRefs, setAskAssistantImpl } =
    useAIChatActions();
  const aiModels = useAIModelSelection();
  const availableModel = useAvailableAIModel();
  const { sessionParam, setSessionParam } = useSessionParam();
  /** The page in the Studio's preview, when there is one. */
  const page = useAssistantPage();
  const comments = useComments();
  const navigation = useNavigation();
  const getNavPath = useGetNavPath();
  // Read once, on the first render. Later URL changes — a navigation rewriting
  // the query, a `popstate` — must not reach in and swap the conversation the
  // user is in the middle of.
  const initialSessionIdRef = useRef(sessionParam);
  const {
    sendMessage,
    captureSendContext,
    steerMessage,
    uploadAiImage,
    isConnected,
    authError,
    newSession,
    sessions,
    currentSessionId,
    getSessions,
    setSessionName,
    loadSession,
    isLoadingSession,
    answerToolQuestions,
    cancelToolQuestion,
    enableCodeMode,
    declineCodeMode,
    guideActions,
    cancel,
    shared,
    sessionModel,
    checks,
  } = useAI(chatRef, {
    initialSessionId: initialSessionIdRef.current,
    page,
    comments: comments?.store ?? null,
    onSessionBorn: (id) => {
      setSessionParam(id, { replace: true });
      try {
        sessionStorage.setItem(VAL_AI_SESSION_STORAGE_KEY, id);
      } catch {
        // sessionStorage may be disabled — the URL remains the source of truth.
      }
    },
    onSessionCleared: () => {
      setSessionParam(null, { replace: true });
      try {
        sessionStorage.removeItem(VAL_AI_SESSION_STORAGE_KEY);
      } catch {
        // see above
      }
    },
  });

  /**
   * The tray shows the drafts of the chat on screen, and no other's. Not
   * while the chat the URL names is still loading: until it is, there is
   * no chat on screen, and the tray stays on the one it already shows
   * (the URL's, from `CommentsFollowChat`) rather than a new chat's.
   */
  useEffect(() => {
    if (isLoadingSession) return;
    comments?.store.setChat(currentSessionId ?? NEW_CHAT);
  }, [comments, currentSessionId, isLoadingSession]);
  /** While this is mounted, it decides that, not the URL. */
  useEffect(() => {
    if (comments === null) return;
    comments.assistantOpen.set(true);
    return () => comments.assistantOpen.set(false);
  }, [comments]);

  /** A tray row: go to where its target is shown. */
  const goToCommentTarget = useCallback(
    (target: CommentTarget) => {
      if (target.kind === "module") {
        navigation.navigate(target.module);
        return;
      }
      const navPath = getNavPath(target.path) ?? target.path;
      navigation.navigate(navPath, {
        scrollToPath: navPath !== target.path ? target.path : undefined,
      });
    },
    [navigation, getNavPath],
  );

  /**
   * Deliver any field mentioned while this surface was not on screen.
   *
   * "Mention this field" opens the assistant and inserts a reference, and in the
   * shell the first of those two is what MOUNTS the second — so the insert has
   * nowhere to go until the render after it. The queue lives in
   * `AIChatActionsProvider`, which outlives every surface; this is where it is
   * emptied.
   *
   * On a frame rather than in the effect itself, and that is the whole point:
   * `StrictMode` runs mount effects, cleans up, and runs them again, destroying
   * and rebuilding the ProseMirror view in between. Inserting from the effect
   * body put the field into the first view and the second one came up empty —
   * the panel opened, the mention was gone, and nothing reported it. A frame is
   * scheduled by both passes and cancelled by the cleanup between them, so only
   * the surviving editor is written to.
   */
  useEffect(() => {
    const frame = requestAnimationFrame(() => flushPendingFieldRefs());
    return () => cancelAnimationFrame(frame);
  }, [flushPendingFieldRefs]);

  /**
   * Hand the conversation's `sendMessage` to whoever wants to ask something
   * from elsewhere in the Studio — "Generate from my content" in the settings
   * panel is the first. See `askAssistant`.
   *
   * No frame needed here, unlike the mention above: a queued prompt is
   * delivered by the registration itself, and `sendMessage` does not depend on
   * a ProseMirror view existing.
   */
  useEffect(() => {
    setAskAssistantImpl(sendMessage);
    return () => setAskAssistantImpl(null);
  }, [setAskAssistantImpl, sendMessage]);

  return (
    <AIChat
      ref={chatRef}
      className={className}
      chatEditorRef={chatEditorRef}
      onSendMessage={sendMessage}
      onSteerMessage={steerMessage}
      onCaptureSendContext={captureSendContext}
      aboveComposer={
        checks !== null ? (
          <>
            <DependencyProgressBar
              onFixIt={() =>
                chatRef.current?.sendUserMessage(FIX_DEPENDENCIES_MESSAGE)
              }
            />
            <ChecksBar
              proposalName={checks.proposalName}
              onFixIt={() => chatRef.current?.sendUserMessage(FIX_IT_MESSAGE)}
              retryPageCheck={checks.retryPageCheck}
              pageCheckCanRun={checks.pageCheckCanRun}
              retryChecks={checks.retryChecks}
            />
          </>
        ) : undefined
      }
      onGoToCommentTarget={goToCommentTarget}
      // One way of pointing at a time: comment mode stops the Select.
      onCommentModeOn={() => page?.setSelecting(false)}
      pointedAt={page?.pointedAt ?? null}
      onClearPointedAt={page ? () => page.setPointedAt(null) : undefined}
      onCancel={cancel}
      models={aiModels.models}
      selectedModel={sessionModel ?? aiModels.selected}
      onSelectModel={aiModels.select}
      modelLocked={sessionModel !== null}
      onUploadFile={uploadAiImage}
      onNewSession={newSession}
      isConnected={isConnected}
      authError={authError}
      unavailable={
        unavailable
          ? { message: unavailable.message, onRetry: unavailable.retry }
          : undefined
      }
      mode={mode}
      sessions={sessions}
      currentSessionId={currentSessionId}
      onLoadSession={loadSession}
      onFetchSessions={getSessions}
      onSetSessionName={setSessionName}
      isLoadingSession={isLoadingSession}
      onAnswerToolQuestions={answerToolQuestions}
      onCancelToolQuestion={cancelToolQuestion}
      onEnableCodeMode={enableCodeMode}
      onDeclineCodeMode={declineCodeMode}
      guideActions={guideActions}
      // In a proposal its chats are everyone's on the project (valbuild/home
      // `docs/technical/proposals.md`, "Chats in a proposal"): names on
      // messages, whose question runs, and who is in each chat.
      together={
        shared
          ? {
              viewerId: shared.viewerId,
              people: shared.people,
              turnBy: shared.turnBy,
              header: <ShareChatLink people={shared.people} />,
              sessionList: {
                title: "Chats in this proposal",
                people: shared.sessionPeople,
              },
            }
          : undefined
      }
      emptyStateOverride={
        // Connected and still no model means no key reaches one: offer to add
        // it here rather than let the first message fail with "no key". Not
        // before the socket is up, or the setup would flash while it loads.
        isConnected && availableModel === null ? (
          <AiSetup
            className="block p-1"
            unavailable={
              <p className="py-12 text-center text-sm text-fg-secondary">
                No AI key is set up for this project yet.
              </p>
            }
          />
        ) : undefined
      }
    />
  );
}
