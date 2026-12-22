import type {
  AssistantComment,
  CommentTarget,
} from "./comments/assistantComments";
import type { OfferRequest } from "./OfferCard";
import {
  CommentModeButton,
  CommentTray,
  SentComments,
} from "./comments/CommentTray";
import { useCommentDrafts, useComments } from "./comments/CommentsContext";
import { NEW_CHAT } from "./comments/commentStore";
import { COMMENT_VIOLET } from "./comments/CommentPin";
import { Internal } from "@valbuild/core";
import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useImperativeHandle,
  forwardRef,
  type RefObject,
  type ReactNode,
} from "react";
import ReactMarkdown from "react-markdown";
import {
  assistantMarkdownComponents,
  assistantRemarkPlugins,
} from "./assistantMarkdown";
import { ScrollArea } from "./designSystem/scroll-area";
import { Button } from "./designSystem/button";
import { cn } from "./designSystem/cn";
import { SketchpadMessageCard } from "./sketchpad/SketchpadMessageCard";
import {
  Send,
  Square,
  RotateCcw,
  Sparkles,
  LogIn,
  FileText,
  Pencil,
  XCircle,
  Plus,
  History,
  ChevronLeft,
  Paperclip,
  X,
  MousePointerSquareDashed,
  AlertTriangle,
  ArrowUp,
  Clock,
  ChevronDown,
  ShieldAlert,
} from "lucide-react";
import type { AISession, AISteerStatus } from "../hooks/useAIWebSocket";
import {
  applySteerStatus,
  emptyOutbox,
  isWaitingSteer,
  nextSteerDeadline,
  steerSent,
  steerTimedOut,
  steersTurnEnded,
  leftChat,
  type Outbox,
  type Steer,
} from "./aiSteer";
import { stripChecksMessage } from "../proposals/checksMessage";
import type { AIContentBlock, AIMessageContent } from "./ValProvider";
import { safeHref } from "../utils/safeHref";
import { randomUUID } from "../utils/randomUUID";
import { useComposerFocusRestore } from "./useComposerFocusRestore";
import type { AIModel, AIModelInfo } from "../hooks/useAIWebSocket";
import { useValPortal } from "./ValPortalProvider";
import { urlOf, type PickedElement } from "@valbuild/shared/internal";
import { CopyableCodeBlock } from "./designSystem/CopyableCodeBlock";
import { AIChatEditor } from "./AIChatEditor";
import { AIChatModelPicker } from "./AIChatModelPicker";
import {
  EarlierPartPending,
  PhaseLine,
  ProgressLines,
  PublishedLine,
  ThreadWelcome,
  type ChatThreadItem,
  type ChatThreadView,
} from "./AIChatThread";
import { PromptCard, SetupBuildInChat } from "./setup/SetupMode";
import {
  AICreditsLowNotice,
  AICreditsOutNotice,
  AICreditsPill,
} from "./AICredits";
import { aiCreditsState, type AICredits } from "./aiCreditsModel";
import type {
  ChatBlockNode,
  ChatDocument,
  ChatEditorRef,
  ChatInlineNode,
} from "./AIChatEditor";
import {
  chatDocumentToPlainText,
  collectImageKeysFromDoc,
} from "./AIChatEditor";
import {
  ToolActivities,
  isPendingQuestion,
  isWaitingOnPerson,
} from "./AIChatToolActivities";
import { decideBubble } from "./aiChatBubble";
import { TurnStatsLine } from "./AIChatTurnStats";
import {
  addStreamedText,
  endTurn,
  reportOutputTokens,
  startTurn,
  syncPause,
  turnPhaseOf,
  type TurnStats,
} from "./aiTurnStats";
import type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  GuideCardActions,
  ToolActivity,
} from "./AIChatToolActivities";
import type { CodeModeRequest } from "./CodeModeRequestCard";
import {
  type MessagePart,
  withText,
  withThinking,
  withToolCall,
  withoutToolCall,
} from "./aiMessageParts";
import type { GuideRequest } from "./shell/assistantGuide";
import { Spinner } from "./designSystem/spinner";
import { Avatar } from "./Avatar";
import { PeopleStack } from "./proposals/PeopleStack";
import type { ProposalParticipant } from "./proposals/types";

export type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  ToolActivity,
  ToolActivityStatus,
} from "./AIChatToolActivities";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ChatMessageStatus = "complete" | "streaming" | "error";

export type ChatMessageAttachment = {
  key: string;
  name: string;
  mimeType?: string;
  previewUrl?: string;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: AIMessageContent;
  status: ChatMessageStatus;
  error?: string;
  errorCode?: string;
  /**
   * Something to offer the user about this error, decided by the server.
   *
   * Here rather than derived from `errorCode` because only the server knows
   * where to send them: the admin URL depends on the org and project, which the
   * Studio does not assemble. It replaced a hardcoded "add a data pack" link
   * keyed off a code the server no longer sends.
   */
  errorAction?: { label: string; url: string };
  /**
   * What the provider said, verbatim. Behind a disclosure because it is for
   * whoever is going to do something about it, and reads as noise to everyone
   * else — but findable without a server log, which is the whole point.
   */
  errorDetails?: string;
  toolActivities?: ToolActivity[];
  /**
   * An assistant message's text, thinking and tool calls in the order they
   * happened (`aiMessageParts.ts`), which is the order they are drawn in.
   * Absent on a message built without it -- a chat read from the server's
   * older `GET .../messages` -- which is drawn as before: its tools above
   * its text.
   */
  parts?: MessagePart[];
  attachments?: ChatMessageAttachment[];
  /**
   * For user messages composed in the rich editor, the original document so
   * the bubble can render inline images / field refs without re-parsing HTML
   * (which would lose `previewUrl`s for image nodes).
   */
  userDoc?: ChatDocument;
  /** A user message's comments for the assistant, shown under it. */
  comments?: AssistantComment[];
  /**
   * The store's lock on them, while the message has not reached the server
   * (a failed send): see `QueuedMessage.commentBatch`.
   */
  commentBatch?: string;
  /**
   * The timer and output tokens shown under an assistant reply. Only on turns
   * this chat watched happen: a restored session's messages have none, and
   * show none.
   */
  turnStats?: TurnStats;
  /**
   * The model's thinking, summarised, since it last said or did something:
   * shown open, as it streams, while the reply is on its way (`LiveThinking`).
   * Never on a message that is over.
   */
  thinking?: string;
  /**
   * Who wrote a user message, in a chat several people write in. See
   * `AIChatTogether`.
   */
  author?: ProposalParticipant;
  /**
   * The assistant message this is the earlier part of: a message the person
   * steered into the turn was delivered after it, so the answer goes on in a
   * message of its own below. Its tool rows still belong to that turn.
   */
  segmentOf?: string;
  /**
   * A user message sent into a running turn and read there, rather than one
   * that asked a question of its own: a retry of that turn asks the question
   * again with it.
   */
  steered?: boolean;
  /**
   * A message the Studio sent for its background checks, not the person:
   * shown as a notice rather than as their words (`checksFollowUp.ts`).
   */
  fromChecks?: true;
};

/**
 * A chat that belongs to a proposal, which everyone on the project can read and
 * continue. valbuild/home `docs/technical/proposals.md`, "Chats in a proposal".
 *
 * Optional, and nothing changes without it: a chat on the site is the
 * editor's own, and only gets `header` (Work together).
 */
export type AIChatTogether = {
  /** The person looking: their messages say "You". */
  viewerId: string;
  /**
   * The people in this chat. With more than one, user messages are named.
   */
  people: ProposalParticipant[];
  /**
   * Beside "New chat": `ProposalPeopleButton` in a proposal,
   * `WorkTogetherButton` on the site.
   */
  header?: ReactNode;
  /**
   * Who asked the turn that is running, while one is. Someone else's turn
   * cannot be stopped from here, and a message written meanwhile waits in
   * this tab until it is done: a chat has one model conversation, so one
   * question runs at a time.
   */
  turnBy?: ProposalParticipant | null;
  /**
   * In place of the composer, when the chat can be read and not continued: a
   * merged or closed proposal's chats stay with it.
   */
  readOnly?: { message: string; action?: ReactNode };
  /** The chat list, in a proposal: its chats, everyone's. */
  sessionList?: {
    title: string;
    /** By session id. */
    people: Record<string, ProposalParticipant[]>;
    /** Session ids with a turn running now. */
    live?: string[];
    /** Under the list: the way to the editor's own chats on the site. */
    footer?: ReactNode;
  };
};

type AttachedFile = {
  id: string;
  file: File;
  status: "uploading" | "done" | "error";
  key?: string;
  previewUrl?: string;
};

/**
 * A message on its way: sent now, or held in this tab until someone else's
 * turn ends. `files` are the composer's own attachments, kept as they were so
 * "Don't send" can put everything back; a retry has none to put back.
 */
type QueuedMessage = {
  /** Stable across edits of the queue, for its rows' keys. */
  id: string;
  /** When it was written, among every message: see `enqueueInOrder`. */
  seq: number;
  /**
   * Set once it was steered into a running turn: a late `ai_steer_status`
   * still finds it, and it is never sent into another chat. See `aiSteer.ts`.
   */
  steered?: { steerId: string; sessionId: string | null };
  outgoing: string | ChatDocument;
  displayText: string;
  doc?: ChatDocument;
  attachments?: ChatMessageAttachment[];
  files: (AttachedFile & { key: string })[];
  /**
   * What was taken with it when it was written (`onCaptureSendContext`): the
   * element picked then, not whatever is picked when it is sent.
   */
  context?: SendContext;
  /**
   * The comments written for it: locked to it on the tray when it is
   * written (`commentBatch`), so they go with this message and no other,
   * wherever it waits. They leave the tray for good once the server has it,
   * and go back on it if it is taken back to edit or removed.
   */
  comments?: AssistantComment[];
  /** The store's lock on `comments`; see `CommentStore.lock`. */
  commentBatch?: string;
  /** The Studio's, for its background checks: see `sendChecksMessage`. */
  fromChecks?: true;
};

/**
 * What a message carries besides its text, taken when it is written: an
 * element picked on the page. `pointedAt: null` sends none, even if
 * something is picked by the time it goes.
 */
export type SendContext = {
  pointedAt: PickedElement | null;
  /**
   * Sent by the Studio for its background checks, not written by the person
   * (`checksFollowUp.ts`): it does not count as the person writing.
   */
  fromChecks?: true;
};

type CurrentMessage = {
  message: ChatMessage;
  /**
   * The last time anything happened on this turn — a chunk, a tool call or
   * result, a usage report. The timeout counts from here, so it fires on a
   * turn that has gone quiet, not on one that is merely long.
   */
  lastActivityAt: number;
};

export type AIChatHandle = {
  /** Create a new empty assistant message in streaming state */
  startAssistantMessage: (id: string) => void;
  /**
   * Append a token/chunk to the assistant message with the given id.
   * `fromModel: false` is text the Studio writes itself ("Stopped."), which
   * must not be counted as output tokens.
   */
  appendAssistantChunk: (
    id: string,
    chunk: string,
    options?: { fromModel?: boolean },
  ) => void;
  /**
   * Mark the assistant message as complete. `outputTokens` is the server's
   * exact count for the turn; `stopped` says the user ended it.
   */
  completeAssistantMessage: (
    id: string,
    outcome?: { outputTokens?: number; stopped?: boolean },
  ) => void;
  /**
   * The server's output-token count for the turn so far — exact after each
   * model step, or its own running estimate in between.
   */
  reportOutputTokens: (
    id: string,
    outputTokens: number,
    exact: boolean,
  ) => void;
  /** Mark the assistant message as errored */
  errorAssistantMessage: (
    id: string,
    error: string,
    code?: string,
    action?: { label: string; url: string },
    details?: string,
  ) => void;
  /**
   * A tool call the model is still writing (`ai_tool_call_progress`): a row
   * for it, and what it is about once that is known. `addToolCall` with the
   * same id turns it into the call.
   */
  noteToolCallWriting: (
    messageId: string,
    toolCallId: string,
    toolName: string,
    detail?: string,
  ) => void;
  /** The call being written will not come: its row goes. */
  dropToolCallWriting: (messageId: string, toolCallId: string) => void;
  /** More of the model's thinking (`ai_thinking`). */
  appendThinking: (id: string, chunk: string) => void;
  /**
   * Add a tool call indicator to the current assistant message. `detail` is
   * what it is about, from its arguments (`toolCallDetailOfArguments`), as
   * the chat opened again says it too.
   */
  addToolCall: (
    messageId: string,
    toolCallId: string,
    toolName: string,
    questions?: AskUserQuestionItem[],
    detail?: string,
  ) => void;
  /**
   * Show a tool call as the assistant asking for code mode, or move the card
   * on: asking, turning on, on, declined. See `CodeModeRequestCard`.
   */
  setCodeModeRequest: (
    messageId: string,
    toolCallId: string,
    request: CodeModeRequest,
  ) => void;
  /**
   * Show a tool call as the assistant offering to show how something is done,
   * or move the card on: offered, showing, declined, ended. See
   * `GuideRequestCard`.
   */
  setGuideRequest: (
    messageId: string,
    toolCallId: string,
    request: GuideRequest,
  ) => void;
  /**
   * Show a tool call as an offer with two answers, or move it on. `null`
   * closes it unanswered -- its turn ended first -- which leaves the call's
   * plain row, as the chat shows it when opened again. Before the message is
   * settled, or it is lost: see `retireCurrentMessage`. See `OfferCard`.
   */
  setOffer: (
    messageId: string,
    toolCallId: string,
    offer: OfferRequest | null,
  ) => void;
  /**
   * Turn a tool call's row, already shown, into a question for the person:
   * a call the Studio found it has to ask about only once it ran
   * (`interact_page`'s form submit, `pageSubmitGate.ts`).
   */
  askToolQuestions: (
    messageId: string,
    toolCallId: string,
    questions: AskUserQuestionItem[],
  ) => void;
  /** Mark a tool call as complete */
  completeToolCall: (messageId: string, toolCallId: string) => void;
  /**
   * Mark a tool call as errored. `error` is the tool's own message, shown
   * quietly under its row (`ToolCallGroup`).
   */
  errorToolCall: (
    messageId: string,
    toolCallId: string,
    error?: string,
  ) => void;
  /**
   * The message a tool call failed with, as its answer went out
   * (`useAI`'s `sendToolResult`), for the row `errorToolCall` marks.
   */
  noteToolError: (toolCallId: string, error: string) => void;
  /** Clear all messages (used when starting a new session) */
  clearMessages: () => void;
  /**
   * Bulk-load historical messages (e.g. when restoring a session).
   * `running` names the one of them still being written: a turn this Studio
   * re-attached to after a reload (`ai_watch_session.resume`). It goes on
   * as the message being written, so the turn's live events land on it.
   */
  loadMessages: (messages: ChatMessage[], running?: string) => void;
  /**
   * The same, for a chat whose own turn ended unseen, while the connection
   * was down: nothing is waited for any more.
   */
  loadEndedTurn: (messages: ChatMessage[]) => void;
  /**
   * Sends `text` as the person's own message, the way a suggestion chip
   * does: shown in the chat, then sent. Ignored while a turn is running.
   * What the Sketchpad's "Send to AI" goes through, so the message it sends
   * is on screen like anything typed.
   *
   * As a chat's FIRST message, with more than one model to choose from, it is
   * held instead: a chat keeps the model it starts with, and a message the
   * person did not type -- the Sketchpad's Build -- would otherwise start it
   * on whichever model was picked last, without ever showing the choice. It
   * waits above the composer with the model picker until they send it.
   *
   * Answers whether the chat took it: sent, or waiting its turn. With
   * `attachments`, one that could not be sent is not left in the chat as a
   * failure, since the Studio sends it again.
   */
  sendUserMessage: (
    text: string,
    attachments?: ChatMessageAttachment[],
  ) => boolean;
  /**
   * Add a finished message to the end of the transcript: someone else's
   * question in a shared chat, as it is asked (see `AIChatTogether`).
   */
  appendMessage: (message: ChatMessage) => void;
  /**
   * What the server says about a message steered into the running turn
   * (`onSteerMessage`). See `aiSteer.ts`.
   */
  steerStatus: (
    steerId: string,
    status: AISteerStatus,
    reason?: string,
  ) => void;
  /**
   * Someone's steered message, delivered in a turn shown here: a watched
   * one. Shown where the turn has got to, once however often it is reported.
   */
  showSteer: (steerId: string, message: ChatMessage) => void;
  /**
   * Hand the assistant what the background checks found, in a turn of its
   * own, shown as the Studio's rather than the person's
   * (`checksFollowUp.ts`). Only while the chat is idle: a turn running, a
   * message waiting in the queue, or a queue paused by the person answers
   * `false`, and nothing is sent -- the findings go with the next message
   * instead.
   */
  sendChecksMessage: (text: string) => boolean;
};

export type AIChatProps = {
  /**
   * Stop the running turn. When given, the send button becomes a stop button
   * while the assistant is streaming — the same control, because the two are
   * never both available and one of them is always the thing you want.
   */
  onCancel?: () => void;
  /**
   * The models this project's keys can actually reach, as the providers report
   * them. Empty hides the picker: with nothing to choose between, a control
   * that shows one option is noise.
   */
  models?: AIModelInfo[];
  selectedModel?: AIModel | null;
  onSelectModel?: (model: AIModel) => void;
  /**
   * The open chat has started, so `selectedModel` is the model it keeps: shown,
   * not offered. A new chat is where another model is picked.
   */
  modelLocked?: boolean;
  /** Called when the user submits a message (via input or suggestion chip). Returns true if sent successfully. */
  onSendMessage?: (
    content: string | ChatDocument,
    attachments?: ChatMessageAttachment[],
    context?: SendContext,
    /** The comments written for it. See `QueuedMessage.comments`. */
    comments?: readonly AssistantComment[],
  ) => boolean;
  /**
   * Send a message into this person's own running turn, for the assistant to
   * read at its next step, rather than queueing it for after the turn.
   * `steerId` is what the server's `ai_steer_status` names it by, which comes
   * back through `AIChatHandle.steerStatus`. False when it could not be sent:
   * it is queued instead. Without it, everything written during a turn is
   * queued, as before.
   */
  onSteerMessage?: (
    content: string | ChatDocument,
    attachments: ChatMessageAttachment[] | undefined,
    context: SendContext | undefined,
    steerId: string,
    /** The comments written for it. See `QueuedMessage.comments`. */
    comments?: readonly AssistantComment[],
  ) => boolean;
  /**
   * Take what goes with a message that is QUEUED rather than sent -- an
   * element picked on the page -- so it goes with that message when it is
   * sent, not with whichever message is sent next.
   */
  onCaptureSendContext?: () => SendContext;
  /**
   * Go to what a comment in the tray is on, before it is flashed: a module
   * or a field may need navigating to.
   */
  onGoToCommentTarget?: (target: CommentTarget) => void;
  /** Comment mode was turned on from the composer. */
  onCommentModeOn?: () => void;
  /**
   * What the next message is about: picked on the page with the Assistant's
   * Select. Shown above the composer, and goes with the next message.
   */
  pointedAt?: PickedElement | null;
  /** Take the pick off the next message. */
  onClearPointedAt?: () => void;
  /** Called to upload a file to the current AI session. Returns the server key. */
  onUploadFile?: (file: File) => Promise<{ key: string }>;
  /** Shared ref to the inner rich text editor (used by Field.tsx to insert field references). */
  chatEditorRef?: RefObject<ChatEditorRef | null>;
  /** Called when the user clicks "New Chat" to start a fresh session */
  onNewSession?: () => void;
  /** Prompt suggestion chips shown on the empty state */
  suggestions?: string[];
  /**
   * Shown instead of the empty state, when there is something to do before
   * a conversation can start — no AI key, and the AI setup to add one.
   */
  emptyStateOverride?: ReactNode;
  /** Shown above the composer: the background checks (`ChecksBar`). */
  aboveComposer?: ReactNode;
  /**
   * A conversation carried on from the setup on val.build
   * (`hooks/conversationThread.ts`): its earlier parts, read-only above the
   * messages, a phase line for this one, and what the assistant says first
   * in place of the empty state. Absent for an ordinary chat.
   */
  thread?: ChatThreadView | null;
  /**
   * Under the composer: what becomes of a message sent now, when it is not
   * the usual -- while the first version of a site is built, it waits.
   */
  composerHint?: string | null;
  /** Extra class names on the root container */
  className?: string;
  /** Whether the underlying WebSocket connection is ready */
  isConnected: boolean;
  /** Set when /ai/initialize returned 401 — the user needs to authenticate */
  authError: boolean;
  /**
   * Why the assistant cannot be reached, once the studio has stopped retrying.
   *
   * Replaces the composer — and the "Connecting…" strip with it — and nothing
   * else. A composer with nothing listening is an invitation to type a question
   * that goes nowhere, with silence as the only feedback; but the conversation
   * above it is still worth reading, and blanking it is not an improvement on a
   * dead input. `authError` is NOT this: being signed out has its own prompt,
   * which is the only thing that can say how to sign in.
   */
  unavailable?: { message: string; onRetry: () => void };
  /**
   * Free AI from Val, when the person runs on it: the picker becomes "Auto"
   * with what is left, a notice warns when little is, and when none is the
   * composer is replaced by what they can do. Null or absent: none of that.
   */
  credits?: AICredits | null;
  /** Val server mode — controls which auth instructions to show on authError */
  mode: "http" | "fs" | "unknown";
  /** List of past sessions (fetched on demand) */
  sessions?: AISession[];
  /** The currently active session ID; null when the session is unborn (no message sent yet). */
  currentSessionId?: string | null;
  /** Called to load a previous session */
  onLoadSession?: (sessionId: string) => void;
  /** Called to trigger a sessions fetch */
  onFetchSessions?: () => void;
  /** Called to rename a session */
  onSetSessionName?: (sessionId: string, name: string) => void;
  /** True while a previous session's messages are being fetched from the server. */
  isLoadingSession?: boolean;
  /** Called when the user submits answers to an ask_user_question tool call */
  onAnswerToolQuestions?: (
    toolCallId: string,
    answers: AskUserQuestionAnswer[],
  ) => void;
  /** Called when the user cancels an ask_user_question tool call */
  onCancelToolQuestion?: (toolCallId: string) => void;
  /**
   * A `request_code_mode` card's button was pressed: turn code mode on (or,
   * on the site, choose a proposal for it). The app answers the tool call and
   * updates the activity's `codeModeRequest`. See `CodeModeRequestCard`.
   */
  onEnableCodeMode?: (toolCallId: string) => void;
  /** Its "Not now". */
  onDeclineCodeMode?: (toolCallId: string) => void;
  /**
   * A `show_guide` card's buttons: start the tour, say no, or stop it. The
   * app answers the tool call and updates the activity's `guideRequest`.
   * See `GuideRequestCard`.
   */
  guideActions?: GuideCardActions;
  /** A chat several people work in: see `AIChatTogether`. */
  together?: AIChatTogether;
  /**
   * @internal – seed messages for Storybook / testing only.
   * Not part of the public API.
   */
  initialMessages?: ChatMessage[];
  /**
   * @internal – open on the chat list, for Storybook / testing only.
   */
  initialShowSessions?: boolean;
};

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

/** How long a turn may go without any activity before it is given up on. */
const TURN_TIMEOUT_MS = 2 * 60 * 1000;

const DEFAULT_SUGGESTIONS = [
  "Summarize recent changes",
  "What am I looking at?",
  "Fix typos",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The next message the queue may send into the chat on screen. A message
 * steered into another chat never goes into this one (`leftChat` takes those
 * out; this makes sure).
 */
function sendableHead(
  queue: QueuedMessage[],
  shownSession: string | null,
): QueuedMessage | undefined {
  const next = queue[0];
  if (next?.steered !== undefined && next.steered.sessionId !== shownSession) {
    return undefined;
  }
  return next;
}

/** A steer's message in the transcript: one id per steer, so it shows once. */
function steerIdMessageId(steerId: string): string {
  return `steer-${steerId}`;
}

let _msgId = 0;
function nextId(): string {
  return `chat-${++_msgId}-${Date.now()}`;
}

export function getTextContent(content: AIMessageContent): string {
  if (typeof content === "string") {
    return content;
  }
  return content
    .filter(
      (block): block is Extract<AIContentBlock, { type: "text" }> =>
        block.type === "text",
    )
    .map((block) => block.text)
    .join("\n\n");
}

// HTML-esque tag set that the rich chat editor produces (see
// chatDocumentToHtmlText). Restored sessions arrive as strings containing
// these tags, so we re-render them as formatted React instead of literal text.
//
// Must stay in sync with the cases renderHtmlNode handles - including the
// b/i/s aliases it accepts for strong/em/del. A tag the renderer supports but
// this gate omits makes the whole message fall through and render its markup
// as literal text.
const USER_HTML_TAG_RE =
  /<\/?(?:p|h[1-3]|blockquote|ul|ol|li|strong|b|em|i|del|s|code|br|img|field|sketchpad)\b/i;

function renderHtmlChildren(nodes: ArrayLike<ChildNode>): React.ReactNode[] {
  return Array.from(nodes).map((n, i) => renderHtmlNode(n, i));
}

function renderHtmlNode(node: ChildNode, key: number): React.ReactNode {
  if (node.nodeType === 3 /* TEXT_NODE */) return node.nodeValue ?? "";
  if (node.nodeType !== 1 /* ELEMENT_NODE */) return null;
  const el = node as Element;
  const children = renderHtmlChildren(el.childNodes);
  switch (el.tagName.toLowerCase()) {
    case "p":
      return (
        <p key={key} className="whitespace-pre-wrap">
          {children}
        </p>
      );
    case "h1":
      return (
        <h1 key={key} className="text-base font-semibold">
          {children}
        </h1>
      );
    case "h2":
      return (
        <h2 key={key} className="text-base font-semibold">
          {children}
        </h2>
      );
    case "h3":
      return (
        <h3 key={key} className="text-sm font-semibold">
          {children}
        </h3>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="border-l-2 border-border-primary pl-2 italic"
        >
          {children}
        </blockquote>
      );
    case "ul":
      return (
        <ul key={key} className="list-disc pl-5">
          {children}
        </ul>
      );
    case "ol":
      return (
        <ol key={key} className="list-decimal pl-5">
          {children}
        </ol>
      );
    case "li":
      return <li key={key}>{children}</li>;
    case "strong":
    case "b":
      return <strong key={key}>{children}</strong>;
    case "em":
    case "i":
      return <em key={key}>{children}</em>;
    case "del":
    case "s":
      return <del key={key}>{children}</del>;
    case "code":
      return (
        <code
          key={key}
          className="rounded bg-bg-tertiary px-1 py-0.5 font-mono text-[0.85em]"
        >
          {children}
        </code>
      );
    case "br":
      return <br key={key} />;
    case "img": {
      const alt = el.getAttribute("alt");
      return (
        <span key={key} className="italic text-fg-secondary">
          [{alt ? `image: ${alt}` : "image"}]
        </span>
      );
    }
    case "sketchpad": {
      // "Build" from a Sketchpad: the sketchpad as a card to open it by.
      const routes = (el.getAttribute("routes") ?? "")
        .split(" ")
        .filter((route) => route !== "");
      return (
        <SketchpadMessageCard
          key={key}
          id={el.getAttribute("id") ?? ""}
          title={el.getAttribute("title") ?? "Sketchpad"}
          routes={routes}
        />
      );
    }
    case "field": {
      const path = el.getAttribute("path") ?? "";
      return (
        <span
          key={key}
          className="rounded bg-bg-tertiary px-1 py-0.5 text-fg-brand-primary"
        >
          @{path}
        </span>
      );
    }
    default:
      // Rendered from renderHtmlChildren's map, so this needs a key like every
      // other branch - a shorthand fragment cannot carry one.
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

function renderUserMessageText(text: string): React.ReactNode {
  if (!USER_HTML_TAG_RE.test(text)) {
    return <p className="whitespace-pre-wrap">{text}</p>;
  }
  const doc = new DOMParser().parseFromString(
    `<body>${text}</body>`,
    "text/html",
  );
  return <>{renderHtmlChildren(doc.body.childNodes)}</>;
}

// Render a ChatDocument from the rich editor directly to React. Used for
// freshly-sent user messages so inline images keep their preview blob URLs
// (re-parsing HTML would strip the previewUrl off image nodes).
function ChatDocumentRenderer({
  doc,
}: {
  doc: ChatDocument;
}): React.ReactElement {
  return <>{doc.map((block, i) => renderChatBlock(block, i))}</>;
}

function renderChatBlock(block: ChatBlockNode, key: number): React.ReactNode {
  switch (block.tag) {
    case "p":
      return (
        <p key={key} className="whitespace-pre-wrap">
          {block.children.map((c, i) => renderChatInline(c, i))}
        </p>
      );
    case "h1":
      return (
        <h1 key={key} className="text-base font-semibold">
          {block.children.map((c, i) => renderChatInline(c, i))}
        </h1>
      );
    case "h2":
      return (
        <h2 key={key} className="text-base font-semibold">
          {block.children.map((c, i) => renderChatInline(c, i))}
        </h2>
      );
    case "h3":
      return (
        <h3 key={key} className="text-sm font-semibold">
          {block.children.map((c, i) => renderChatInline(c, i))}
        </h3>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="border-l-2 border-border-primary pl-2 italic"
        >
          {block.children.map((c, i) => renderChatBlock(c, i))}
        </blockquote>
      );
    case "ul":
      return (
        <ul key={key} className="list-disc pl-5">
          {block.children.map((item, i) => (
            <li key={i}>
              {item.children.map((c, j) => renderChatBlock(c, j))}
            </li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol key={key} className="list-decimal pl-5">
          {block.children.map((item, i) => (
            <li key={i}>
              {item.children.map((c, j) => renderChatBlock(c, j))}
            </li>
          ))}
        </ol>
      );
  }
}

function renderChatInline(node: ChatInlineNode, key: number): React.ReactNode {
  if (typeof node === "string") return node;
  if (node.tag === "br") return <br key={key} />;
  if (node.tag === "span") {
    let el: React.ReactNode = node.children[0];
    for (const style of node.styles) {
      if (style === "bold") el = <strong key={key}>{el}</strong>;
      else if (style === "italic") el = <em key={key}>{el}</em>;
      else if (style === "line-through") el = <del key={key}>{el}</del>;
      else if (style === "code")
        el = (
          <code
            key={key}
            className="rounded bg-bg-tertiary px-1 py-0.5 font-mono text-[0.85em]"
          >
            {el}
          </code>
        );
    }
    return <React.Fragment key={key}>{el}</React.Fragment>;
  }
  if (node.tag === "img") {
    if (node.previewUrl) {
      return (
        <img
          key={key}
          src={node.previewUrl}
          alt={node.alt ?? ""}
          className="inline-block max-h-16 rounded border border-border-primary align-baseline mx-0.5"
        />
      );
    }
    return (
      <span key={key} className="italic text-fg-secondary">
        [{node.alt ? `image: ${node.alt}` : "image"}]
      </span>
    );
  }
  if (node.tag === "field_ref") {
    return (
      <span
        key={key}
        className="rounded bg-bg-tertiary px-1 py-0.5 text-fg-brand-primary"
      >
        @{node.path}
      </span>
    );
  }
  return null;
}

/**
 * The question a turn answered, and the messages steered into it, in order:
 * looking up from the turn's answer at `answerIndex`, past the parts of the
 * answer above each steer.
 */
function questionOfTurn(
  messages: ChatMessage[],
  answerIndex: number,
): { question: ChatMessage; steers: ChatMessage[] } | null {
  const steers: ChatMessage[] = [];
  for (let i = answerIndex - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    if (m.steered) {
      steers.unshift(m);
      continue;
    }
    return { question: m, steers };
  }
  return null;
}

/**
 * One message that asks a turn again: its question and what was steered into
 * it, one after the other, with all their attachments.
 */
function retrySourceOf(
  question: ChatMessage,
  steers: ChatMessage[],
): ChatMessage {
  if (steers.length === 0) return question;
  const parts = [question, ...steers];
  const docs = parts.map((m) => m.userDoc);
  const userDoc = docs.every((doc): doc is ChatDocument => doc !== undefined)
    ? docs.flat()
    : undefined;
  const attachments = parts.flatMap((m) => m.attachments ?? []);
  const comments = parts.flatMap((m) => m.comments ?? []);
  return {
    ...question,
    content: parts.map((m) => getTextContent(m.content)).join("\n\n"),
    ...(userDoc ? { userDoc } : { userDoc: undefined }),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(comments.length > 0 ? { comments } : {}),
  };
}

function getImageUrls(content: AIMessageContent): string[] {
  if (typeof content === "string") {
    return [];
  }
  return content
    .filter(
      (block): block is Extract<AIContentBlock, { type: "image_url" }> =>
        block.type === "image_url",
    )
    .map((block) => block.url);
}

/**
 * What the next message is about, above the composer: the element picked on
 * the page with the Assistant's Select. Named as the page shows it -- its
 * words, or its tag where it has none -- with the field it shows when it shows
 * one, and removable, since a pick nobody meant should not go with the
 * message.
 */
function PointedAtChip({
  pointedAt,
  onRemove,
}: {
  pointedAt: PickedElement;
  onRemove?: () => void;
}) {
  const name = pointedAt.text !== "" ? pointedAt.text : `<${pointedAt.tag}>`;
  return (
    <div className="mb-2 flex">
      <div
        data-val-pointed-at=""
        title={pointedAt.valPath ?? pointedAt.selector}
        className="flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-dashed border-border-brand-secondary bg-bg-secondary px-2 py-1 text-xs touch:text-sm text-fg-primary"
      >
        <MousePointerSquareDashed className="h-3.5 w-3.5 shrink-0 text-fg-secondary" />
        <span className="shrink-0 font-mono text-[10px] text-fg-tertiary">
          &lt;{pointedAt.tag}&gt;
        </span>
        <span className="min-w-0 truncate">{name}</span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="ml-0.5 shrink-0 text-fg-secondary hover:text-fg-primary"
            aria-label="Do not send what you pointed at"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const AIChat = forwardRef<AIChatHandle, AIChatProps>(function AIChat(
  {
    onCancel,
    models,
    selectedModel,
    onSelectModel,
    modelLocked,
    onSendMessage,
    onSteerMessage,
    onCaptureSendContext,
    onGoToCommentTarget,
    onCommentModeOn,
    pointedAt,
    onClearPointedAt,
    onUploadFile,
    onNewSession,
    suggestions = DEFAULT_SUGGESTIONS,
    emptyStateOverride,
    aboveComposer,
    thread = null,
    composerHint = null,
    className,
    isConnected,
    authError,
    unavailable,
    credits = null,
    mode,
    sessions,
    currentSessionId,
    onLoadSession,
    onFetchSessions,
    onSetSessionName,
    isLoadingSession,
    onAnswerToolQuestions,
    onCancelToolQuestion,
    onEnableCodeMode,
    onDeclineCodeMode,
    guideActions,
    initialMessages,
    initialShowSessions = false,
    together,
    chatEditorRef: chatEditorRefProp,
  },
  ref,
) {
  const [completedMessages, setCompletedMessages] = useState<ChatMessage[]>(
    initialMessages ?? [],
  );
  const completedMessagesRef = useRef(completedMessages);
  completedMessagesRef.current = completedMessages;
  const [currentMessage, setCurrentMessage] = useState<CurrentMessage | null>(
    null,
  );
  const [isEditorEmpty, setIsEditorEmpty] = useState(true);
  /** Who is writing, for messages made outside a render. */
  const viewerRef = useRef<ProposalParticipant | null>(null);
  const [hasPendingInlineImage, setHasPendingInlineImage] = useState(false);
  /**
   * When the prompt now waiting for its first reply was sent, or `null`.
   *
   * A time rather than a flag because the turn's clock starts here, at send,
   * not when the server's first message arrives — the wait for that first
   * message is exactly the "Thinking…" time worth showing. The ref is for the
   * imperative handle, which must not read it from a stale render.
   */
  const [awaitingSince, setAwaitingSinceState] = useState<number | null>(null);
  const awaitingSinceRef = useRef<number | null>(null);
  const setAwaitingSince = useCallback((since: number | null) => {
    awaitingSinceRef.current = since;
    setAwaitingSinceState(since);
  }, []);
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const internalEditorRef = useRef<ChatEditorRef | null>(null);
  const editorRef = chatEditorRefProp ?? internalEditorRef;
  /** Comments for the assistant, where the shell provides them. */
  const comments = useComments();
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const commentDrafts = useCommentDrafts();
  const commentDraftsRef = useRef(commentDrafts);
  commentDraftsRef.current = commentDrafts;
  const bottomRef = useRef<HTMLDivElement>(null);
  const [showSessions, setShowSessions] = useState(initialShowSessions);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(
    null,
  );
  const [renameValue, setRenameValue] = useState("");
  const portalContainer = useValPortal();

  // Derive combined list for rendering
  const messages: ChatMessage[] = currentMessage
    ? [...completedMessages, currentMessage.message]
    : completedMessages;

  // Auto-scroll to bottom whenever messages change
  useEffect(() => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ block: "end" });
    });
  }, [messages]);

  // Once the assistant message exists, its own status line takes over from
  // the placeholder one, carrying the same start time.
  useEffect(() => {
    if (currentMessage) setAwaitingSince(null);
  }, [currentMessage, setAwaitingSince]);

  // 2-minute INACTIVITY timeout for in-progress assistant messages: it counts
  // from the turn's last activity, so a long turn that keeps streaming, calling
  // tools or reporting usage is never cut off — only one that has gone silent.
  // It used to count from the start of the turn, which ended every turn longer
  // than two minutes with "Response timed out" and dropped the reply that
  // arrived after. Suspended while an ask_user_question card is open: that tool
  // sets timeoutMs: null server-side precisely because it blocks on the user,
  // so the client must not time out either.
  const awaitingUserAnswer = (
    currentMessage?.message.toolActivities ?? []
  ).some(isWaitingOnPerson);

  /**
   * Move the in-progress message into the finished list. Exactly once.
   *
   * The append has to happen from INSIDE the `setCurrentMessage` updater: the
   * message being retired lives in `currentMessage`, and reading it from the
   * render closure instead would drop a chunk that streamed in the same tick.
   * But React may call an updater more than once — twice under `StrictMode`,
   * which the Studio mounts in — so an unconditional append ran twice and every
   * assistant reply appeared TWICE in dev, tool activity and all. Appending by
   * id is what makes it idempotent.
   *
   * `id` of `null` means "whatever is in progress", which is what the timeout
   * wants: it fires for the message it was scheduled for, not for one named by
   * the server.
   */
  const retireCurrentMessage = useCallback(
    (id: string | null, finish: (message: ChatMessage) => ChatMessage) => {
      setCurrentMessage((prev) => {
        if (!prev) return null;
        if (id !== null && prev.message.id !== id) return prev;
        const now = Date.now();
        const settled = withoutUnfinished(finish(prev.message));
        // Every way out stops the clock — the timeout and an error as much as
        // a reply. `finish` may already have ended it with a count, and
        // `endTurn` leaves an ended turn alone.
        const finished: ChatMessage = settled.turnStats
          ? { ...settled, turnStats: endTurn(settled.turnStats, now) }
          : settled;
        setCompletedMessages((msgs) =>
          msgs.some((msg) => msg.id === finished.id)
            ? msgs
            : [...msgs, finished],
        );
        return null;
      });
    },
    [],
  );
  const timedOut = useCallback(
    (message: ChatMessage): ChatMessage => ({
      ...message,
      status: "error",
      error: "Response timed out",
    }),
    [],
  );
  useEffect(() => {
    if (!currentMessage || awaitingUserAnswer) return;
    const remaining =
      TURN_TIMEOUT_MS - (Date.now() - currentMessage.lastActivityAt);
    if (remaining <= 0) {
      retireCurrentMessage(currentMessage.message.id, timedOut);
      return;
    }
    const timer = setTimeout(() => {
      retireCurrentMessage(null, timedOut);
    }, remaining);
    return () => clearTimeout(timer);
  }, [currentMessage, awaitingUserAnswer, retireCurrentMessage, timedOut]);

  // The same timeout for a turn the server has not answered at all. Until its
  // first message there is no current message for the effect above to watch,
  // so a prompt met with silence used to wait forever — with the status line
  // counting "Thinking…" up the whole time. It settles as a failed turn of its
  // own; a reply that does turn up later still starts a message, as one
  // arriving after the timeout above does.
  useEffect(() => {
    if (awaitingSince === null || currentMessage) return;
    const timer = setTimeout(
      () => {
        const now = Date.now();
        setAwaitingSince(null);
        setCompletedMessages((msgs) => [
          ...msgs,
          {
            id: randomUUID(),
            role: "assistant",
            content: "",
            status: "error",
            error: "Response timed out",
            turnStats: endTurn(startTurn(awaitingSince), now),
          },
        ]);
      },
      Math.max(0, TURN_TIMEOUT_MS - (Date.now() - awaitingSince)),
    );
    return () => clearTimeout(timer);
  }, [awaitingSince, currentMessage, setAwaitingSince]);

  // ---- Local state mutators (shared by imperative handle and inline UI) ----

  const updateToolActivity = useCallback(
    (
      messageId: string,
      toolCallId: string,
      update: (activity: ToolActivity) => ToolActivity,
    ) => {
      const mapMessage = (msg: ChatMessage): ChatMessage => ({
        ...msg,
        toolActivities: (msg.toolActivities ?? []).map((t) =>
          t.toolCallId === toolCallId ? update(t) : t,
        ),
      });
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        // Restart the in-progress timeout window from the moment the user
        // acted — see the timeout effect above.
        const now = Date.now();
        return {
          message: withPauseSynced(mapMessage(prev.message), now),
          lastActivityAt: now,
        };
      });
      // The message may already have been moved to completedMessages (e.g. by
      // an ai_error) while the question card was still open, in which case the
      // card renders from there and needs the same update.
      // Or into the part of the turn above a steered message.
      const ofTurn = (m: ChatMessage) =>
        m.id === messageId || m.segmentOf === messageId;
      setCompletedMessages((prev) =>
        prev.some(ofTurn)
          ? prev.map((m) => (ofTurn(m) ? mapMessage(m) : m))
          : prev,
      );
    },
    [],
  );

  const recordAnswersInState = useCallback(
    (
      messageId: string,
      toolCallId: string,
      answers: AskUserQuestionAnswer[],
    ) => {
      updateToolActivity(messageId, toolCallId, (t) => ({
        ...t,
        status: "complete",
        answers,
      }));
    },
    [updateToolActivity],
  );

  const recordCancelInState = useCallback(
    (messageId: string, toolCallId: string) => {
      updateToolActivity(messageId, toolCallId, (t) => ({
        ...t,
        status: "error",
        cancelled: true,
      }));
    },
    [updateToolActivity],
  );

  // ---- What is on its way: the queue, and messages steered into a turn ----

  /**
   * What was written while a turn ran: sent one per turn, in order, once the
   * turn before has ended (`queue`); and what was sent into this person's own
   * running turn, for the assistant to read at its next step (`steers`, see
   * `aiSteer.ts`). One state, because a steer moves into the queue and back.
   *
   * Written through `updateOutbox` only, which keeps `outboxRef` current at
   * once: statuses from the socket can arrive several to a render, and each
   * must see what the one before it did.
   */
  const [outbox, setOutbox] = useState<Outbox<QueuedMessage>>(emptyOutbox);
  const outboxRef = useRef(outbox);
  const updateOutbox = useCallback(
    (update: (prev: Outbox<QueuedMessage>) => Outbox<QueuedMessage>) => {
      const next = update(outboxRef.current);
      outboxRef.current = next;
      setOutbox(next);
    },
    [],
  );
  const setQueue = useCallback(
    (update: (prev: QueuedMessage[]) => QueuedMessage[]) =>
      updateOutbox((prev) => ({ ...prev, queue: update(prev.queue) })),
    [updateOutbox],
  );
  const queue = outbox.queue;
  /** Numbers messages as they are written, for `QueuedMessage.seq`. */
  const seqRef = useRef(0);
  /** Why a steered message was queued instead, until the next send. */
  const [steerNotice, setSteerNotice] = useState<string | null>(null);
  /** The chat on screen, for what arrives between renders. */
  const shownSessionRef = useRef<string | null>(currentSessionId ?? null);
  shownSessionRef.current = currentSessionId ?? null;

  /**
   * The transcript is replaced (another chat, a new one): a send that failed
   * in it goes with it, so its comments go back on the tray of their chat.
   */
  const unlockDropped = useCallback((dropped: readonly ChatMessage[]) => {
    for (const message of dropped) {
      if (message.commentBatch !== undefined) {
        commentsRef.current?.store.unlock(message.commentBatch);
      }
    }
  }, []);

  /**
   * The comments to send with a message, as it goes: those of its lock that
   * are still this tab's (`CommentStore.claim`) -- another tab may have
   * taken some while this one slept. Without a lock, what it carries.
   */
  const commentsToSend = useCallback(
    (message: {
      comments?: AssistantComment[];
      commentBatch?: string;
    }): AssistantComment[] => {
      const claimed =
        message.commentBatch === undefined
          ? null
          : (commentsRef.current?.store.claim(message.commentBatch) ?? null);
      return claimed ?? message.comments ?? [];
    },
    [],
  );

  /** A message as it is shown in the transcript, once it is sent. */
  const userMessageOf = useCallback(
    (message: QueuedMessage, id: string, steered?: boolean): ChatMessage => ({
      id,
      role: "user",
      ...(steered ? { steered: true } : {}),
      content: message.displayText,
      status: "complete",
      attachments: message.attachments,
      userDoc: message.doc,
      ...(message.comments !== undefined && message.comments.length > 0
        ? { comments: message.comments }
        : {}),
      ...(message.commentBatch !== undefined
        ? { commentBatch: message.commentBatch }
        : {}),
      ...(message.fromChecks
        ? { fromChecks: true }
        : viewerRef.current
          ? { author: viewerRef.current }
          : {}),
    }),
    [],
  );

  /**
   * "Edit": a message goes back into the composer, files and all. Only into
   * an empty composer, so nothing being written is overwritten.
   */
  const putBackInComposer = useCallback(
    (message: QueuedMessage) => {
      editorRef.current?.setDocument(
        message.doc ?? [{ tag: "p", children: [message.displayText] }],
      );
      setIsEditorEmpty(false);
      setAttachedFiles((prev) => [...message.files, ...prev]);
      if (message.commentBatch !== undefined) {
        commentsRef.current?.store.unlock(message.commentBatch);
      }
      requestAnimationFrame(() => editorRef.current?.focus());
    },
    [editorRef],
  );

  /**
   * A steered message reached the assistant: it goes where the turn has got
   * to, between its steps. What the assistant said before it stays above it,
   * and the answer goes on below it, in the same turn.
   */
  const placeDelivered = useCallback((userMsg: ChatMessage) => {
    const steerId = userMsg.id;
    const append = (added: ChatMessage[]) =>
      setCompletedMessages((msgs) => {
        const fresh = added.filter(
          (msg) => !msgs.some((existing) => existing.id === msg.id),
        );
        return fresh.length === 0 ? msgs : [...msgs, ...fresh];
      });
    setCurrentMessage((prev) => {
      if (!prev) {
        append([userMsg]);
        return prev;
      }
      // Shown already: the same `delivered`, by another route.
      if (completedMessagesRef.current.some((m) => m.id === userMsg.id)) {
        return prev;
      }
      const before = prev.message;
      const said =
        getTextContent(before.content).length > 0 ||
        (before.toolActivities?.length ?? 0) > 0;
      // From inside the updater, as `retireCurrentMessage` does and for
      // the same reason; appending by id keeps a second call harmless.
      append(
        said
          ? [
              {
                ...before,
                id: `${before.id}~before~${steerId}`,
                segmentOf: before.id,
                status: "complete",
                // The turn's clock goes on in the part below.
                turnStats: undefined,
              },
              userMsg,
            ]
          : [userMsg],
      );
      if (!said) return prev;
      const { toolActivities: _shown, ...rest } = before;
      return {
        lastActivityAt: Date.now(),
        message: { ...rest, content: "", parts: [] },
      };
    });
  }, []);

  // ---- Imperative handle for WebSocket layer ----

  // `handleSend` is declared below the handle, which reaches it through this.
  const handleSendRef = useRef<
    | ((suggestion?: string, attachments?: ChatMessageAttachment[]) => boolean)
    | null
  >(null);
  /** A first message waiting for the model to be chosen: see `sendUserMessage`. */
  const [staged, setStaged] = useState<string | null>(null);
  /** Whether the next message sent from outside waits for a model. */
  const chooseModelFirstRef = useRef(false);
  useImperativeHandle(ref, () => ({
    sendChecksMessage(text: string) {
      return sendChecksRef.current(text);
    },
    sendUserMessage(text: string, attachments?: ChatMessageAttachment[]) {
      if (chooseModelFirstRef.current && attachments === undefined) {
        setStaged(text);
        return true;
      }
      return handleSendRef.current?.(text, attachments) ?? false;
    },
    startAssistantMessage(id: string) {
      const now = Date.now();
      setCurrentMessage({
        message: {
          id,
          role: "assistant",
          content: "",
          parts: [],
          status: "streaming",
          turnStats: startTurn(awaitingSinceRef.current ?? now),
        },
        lastActivityAt: now,
      });
    },
    appendAssistantChunk(
      id: string,
      chunk: string,
      options?: { fromModel?: boolean },
    ) {
      const fromModel = options?.fromModel ?? true;
      setCurrentMessage((prev) =>
        prev?.message.id === id
          ? {
              lastActivityAt: Date.now(),
              message: {
                ...prev.message,
                // It is answering: what it thought on the way is over.
                thinking: undefined,
                content: getTextContent(prev.message.content) + chunk,
                parts: withText(prev.message.parts ?? [], chunk),
                turnStats:
                  prev.message.turnStats && fromModel
                    ? addStreamedText(prev.message.turnStats, chunk)
                    : prev.message.turnStats,
              },
            }
          : prev,
      );
    },
    completeAssistantMessage(
      id: string,
      outcome?: { outputTokens?: number; stopped?: boolean },
    ) {
      retireCurrentMessage(id, (message) => ({
        ...message,
        status: "complete",
        turnStats:
          message.turnStats && endTurn(message.turnStats, Date.now(), outcome),
      }));
    },
    reportOutputTokens(id: string, outputTokens: number, exact: boolean) {
      setCurrentMessage((prev) =>
        prev?.message.id === id && prev.message.turnStats
          ? {
              lastActivityAt: Date.now(),
              message: {
                ...prev.message,
                turnStats: reportOutputTokens(
                  prev.message.turnStats,
                  outputTokens,
                  exact,
                ),
              },
            }
          : prev,
      );
    },
    errorAssistantMessage(
      id: string,
      error: string,
      code?: string,
      action?: { label: string; url: string },
      details?: string,
    ) {
      // One that failed before its first word opens and ends at once.
      setAwaitingSince(null);
      retireCurrentMessage(id, (message) => ({
        ...message,
        status: "error",
        error,
        errorAction: action,
        errorCode: code,
        errorDetails: details,
      }));
    },
    addToolCall(
      messageId: string,
      toolCallId: string,
      toolName: string,
      questions?: AskUserQuestionItem[],
      detail?: string,
    ) {
      const activity: ToolActivity = {
        toolCallId,
        name: toolName,
        status: "pending",
        ...(questions ? { questions } : {}),
        ...(detail !== undefined ? { detail } : {}),
      };
      setCurrentMessage((prev) => {
        if (prev && prev.message.id === messageId) {
          const shown = prev.message.toolActivities ?? [];
          // A row is there already when the call was seen being written
          // (`noteToolCallWriting`): it becomes the call, where it stands.
          const written = shown.find((t) => t.toolCallId === toolCallId);
          return {
            lastActivityAt: Date.now(),
            message: withPauseSynced(
              {
                ...prev.message,
                thinking: undefined,
                parts: withToolCall(prev.message.parts ?? [], toolCallId),
                toolActivities: written
                  ? shown.map((t) =>
                      t.toolCallId === toolCallId
                        ? {
                            ...activity,
                            // What it was seen to be about while written,
                            // unless the call itself says.
                            ...((activity.detail ?? t.detail)
                              ? { detail: activity.detail ?? t.detail }
                              : {}),
                          }
                        : t,
                    )
                  : [...shown, activity],
              },
              Date.now(),
            ),
          };
        }
        return prev;
      });
    },
    noteToolCallWriting(
      messageId: string,
      toolCallId: string,
      toolName: string,
      detail?: string,
    ) {
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        const shown = prev.message.toolActivities ?? [];
        const row = shown.find((t) => t.toolCallId === toolCallId);
        // The call itself is here already: nothing more to say of writing it.
        if (row && !row.writing) return prev;
        const writing: ToolActivity = {
          toolCallId,
          name: toolName,
          status: "pending",
          writing: true,
          ...((detail ?? row?.detail) ? { detail: detail ?? row?.detail } : {}),
        };
        return {
          lastActivityAt: Date.now(),
          message: {
            ...prev.message,
            thinking: undefined,
            parts: withToolCall(prev.message.parts ?? [], toolCallId),
            toolActivities: row
              ? shown.map((t) => (t.toolCallId === toolCallId ? writing : t))
              : [...shown, writing],
          },
        };
      });
    },
    dropToolCallWriting(messageId: string, toolCallId: string) {
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        return {
          lastActivityAt: Date.now(),
          message: {
            ...prev.message,
            toolActivities: (prev.message.toolActivities ?? []).filter(
              (t) => !(t.toolCallId === toolCallId && t.writing),
            ),
            parts: prev.message.toolActivities?.some(
              (t) => t.toolCallId === toolCallId && t.writing,
            )
              ? withoutToolCall(prev.message.parts ?? [], toolCallId)
              : prev.message.parts,
          },
        };
      });
    },
    appendThinking(id: string, chunk: string) {
      setCurrentMessage((prev) =>
        prev?.message.id === id
          ? {
              lastActivityAt: Date.now(),
              message: {
                ...prev.message,
                thinking: (prev.message.thinking ?? "") + chunk,
                parts: withThinking(prev.message.parts ?? [], chunk),
              },
            }
          : prev,
      );
    },
    setCodeModeRequest(
      messageId: string,
      toolCallId: string,
      request: CodeModeRequest,
    ) {
      updateToolActivity(messageId, toolCallId, (t) => ({
        ...t,
        codeModeRequest: request,
      }));
    },
    setGuideRequest(
      messageId: string,
      toolCallId: string,
      request: GuideRequest,
    ) {
      updateToolActivity(messageId, toolCallId, (t) => ({
        ...t,
        guideRequest: request,
      }));
    },
    setOffer(
      messageId: string,
      toolCallId: string,
      offer: OfferRequest | null,
    ) {
      updateToolActivity(messageId, toolCallId, ({ offer: _shown, ...t }) =>
        offer === null ? { ...t, status: "error" } : { ...t, offer },
      );
    },
    askToolQuestions(
      messageId: string,
      toolCallId: string,
      questions: AskUserQuestionItem[],
    ) {
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        return {
          lastActivityAt: Date.now(),
          message: withPauseSynced(
            {
              ...prev.message,
              // A new question, unanswered: the answers to one asked
              // before on this row (the page asked again) are not its.
              toolActivities: (prev.message.toolActivities ?? []).map(
                (t): ToolActivity => {
                  if (t.toolCallId !== toolCallId) return t;
                  const { answers: _answered, ...rest } = t;
                  return { ...rest, status: "pending", questions };
                },
              ),
            },
            Date.now(),
          ),
        };
      });
    },
    completeToolCall(messageId: string, toolCallId: string) {
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        return {
          lastActivityAt: Date.now(),
          message: {
            ...prev.message,
            // A call answered as failed stays failed: a handler that
            // completes whatever it ran must not turn a refusal into a tick
            // beside the model's "Done!".
            toolActivities: (prev.message.toolActivities ?? []).map((t) =>
              t.toolCallId === toolCallId && t.status !== "error"
                ? { ...t, status: "complete" as const }
                : t,
            ),
          },
        };
      });
    },
    errorToolCall(messageId: string, toolCallId: string, error?: string) {
      setCurrentMessage((prev) => {
        if (!prev || prev.message.id !== messageId) return prev;
        return {
          lastActivityAt: Date.now(),
          message: {
            ...prev.message,
            toolActivities: (prev.message.toolActivities ?? []).map(
              (t): ToolActivity =>
                t.toolCallId === toolCallId
                  ? { ...t, status: "error", ...(error ? { error } : {}) }
                  : t,
            ),
          },
        };
      });
    },
    noteToolError(toolCallId: string, error: string) {
      setCurrentMessage((prev) => {
        if (
          !prev ||
          !prev.message.toolActivities?.some((t) => t.toolCallId === toolCallId)
        ) {
          return prev;
        }
        return {
          ...prev,
          message: {
            ...prev.message,
            toolActivities: prev.message.toolActivities.map(
              (t): ToolActivity =>
                t.toolCallId === toolCallId ? { ...t, error } : t,
            ),
          },
        };
      });
    },
    clearMessages() {
      unlockDropped(completedMessagesRef.current);
      setCompletedMessages([]);
      setCurrentMessage(null);
    },
    loadMessages(messages: ChatMessage[], running?: string) {
      const live =
        running === undefined
          ? undefined
          : messages.find((m) => m.id === running && m.role === "assistant");
      setCurrentMessage(
        live === undefined
          ? null
          : {
              message: {
                ...live,
                status: "streaming",
                parts: live.parts ?? [],
              },
              lastActivityAt: Date.now(),
            },
      );
      unlockDropped(completedMessagesRef.current);
      setCompletedMessages(
        live === undefined ? messages : messages.filter((m) => m !== live),
      );
    },
    loadEndedTurn(messages: ChatMessage[]) {
      setAwaitingSince(null);
      setCurrentMessage(null);
      unlockDropped(completedMessagesRef.current);
      setCompletedMessages(messages);
    },
    appendMessage(message: ChatMessage) {
      setCompletedMessages((prev) => [...prev, message]);
    },
    showSteer(steerId: string, message: ChatMessage) {
      placeDelivered({
        ...message,
        id: steerIdMessageId(steerId),
        steered: true,
      });
    },
    steerStatus(steerId: string, status: AISteerStatus, reason?: string) {
      // Read in its turn: its comments are sent, off the tray. Not when it
      // is only accepted: it can still come back to the queue, to be
      // removed or edited.
      const steer = outboxRef.current.steers.find((s) => s.steerId === steerId);
      const message =
        steer?.message ??
        outboxRef.current.queue.find((m) => m.steered?.steerId === steerId);
      if (message?.commentBatch !== undefined && status === "delivered") {
        commentsRef.current?.store.release(message.commentBatch);
      }
      const { outbox: next, effect } = applySteerStatus(
        outboxRef.current,
        steerId,
        status,
        reason,
        shownSessionRef.current,
      );
      if (next !== outboxRef.current) updateOutbox(() => next);
      if (effect.type === "delivered") {
        placeDelivered(
          userMessageOf(effect.message, steerIdMessageId(steerId), true),
        );
      } else if (effect.type === "rejected") {
        // Queued instead, in order: sending it into this turn again would
        // only be refused again. It can be edited or removed there.
        setSteerNotice(effect.reason);
      }
    },
  }));

  // ---- Derived state ----

  const isStreaming = currentMessage !== null;
  const isUploading = attachedFiles.some((f) => f.status === "uploading");
  const isEmpty = messages.length === 0;
  /*
   * A thread's first session starts with the brief the Studio sent for the
   * person, which is drawn above, with the setup's progress under it: shown
   * once, not twice.
   */
  const shownMessages =
    thread?.liveStartsWithBrief === true
      ? withoutBrief(messages, thread.brief)
      : messages;
  /** An earlier session of a thread, or the line where the site went live. */
  const renderThreadItem = (item: ChatThreadItem) => {
    if (item.kind === "published") {
      return (
        <PublishedLine
          key={item.key}
          address={item.address}
          domainsUrl={item.domainsUrl}
        />
      );
    }
    return (
      <section
        key={item.key}
        aria-label={item.phaseLine ?? "Earlier in this conversation"}
        className="flex flex-col gap-4"
      >
        {item.phaseLine !== null && <PhaseLine label={item.phaseLine} />}
        {item.messages.kind === "ready" ? (
          (item.startsWithBrief
            ? withoutBrief(item.messages.list, thread?.brief ?? null)
            : item.messages.list
          ).map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              onRetry={() => {}}
              onSubmitToolAnswers={() => {}}
              onCancelToolQuestion={() => {}}
            />
          ))
        ) : (
          <EarlierPartPending state={item.messages} />
        )}
      </section>
    );
  };
  chooseModelFirstRef.current =
    isEmpty &&
    !modelLocked &&
    onSelectModel !== undefined &&
    (models?.length ?? 0) > 1;
  const viewerId = together?.viewerId ?? null;
  const viewer = together?.people.find((p) => p.id === viewerId) ?? null;
  viewerRef.current = viewer;
  const turnBy = together?.turnBy ?? null;
  /**
   * Someone else asked the turn that is running. It streams here as it does
   * for them, but it is not this tab's to stop, and writing is not blocked by
   * it: what is sent waits for it (`queued`).
   */
  const othersTurn = turnBy !== null && turnBy.id !== viewerId;
  /** Names on messages only once there is more than one person to tell apart. */
  const showAuthors = (together?.people.length ?? 0) > 1;
  /** This tab's own turn is the one running. */
  const ownTurnRunning = isStreaming && !othersTurn;
  /**
   * The queue waits for the person: they pressed Stop, or the turn before
   * failed. Sending the next one into whatever went wrong would only repeat
   * it, so they choose (`Send next`, `Clear`).
   */
  const [queueStopped, setQueueStopped] = useState(false);
  const composerDisabled = authError || !isConnected;
  /** Free AI is spent: the composer stays, but nothing can be sent. */
  const creditsOut = credits !== null && aiCreditsState(credits) === "out";
  const creditsOutRef = useRef(creditsOut);
  creditsOutRef.current = creditsOut;

  const focusComposer = useCallback(() => {
    editorRef.current?.focus();
  }, [editorRef]);
  /**
   * A progress line's change: its words in the composer, for the person to
   * finish ("Call the site "), with the caret after them.
   */
  const draftInComposer = useCallback(
    (say: string) => {
      editorRef.current?.setDocument([{ tag: "p", children: [say] }]);
      setIsEditorEmpty(say.length === 0);
      requestAnimationFrame(() => editorRef.current?.focus());
    },
    [editorRef],
  );
  // The caret goes back into the composer when the answer lands - see
  // `useComposerFocusRestore` for why it is armed at send time.
  const { armForSend } = useComposerFocusRestore(
    composerDisabled,
    focusComposer,
  );

  // ---- Handlers ----

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      if (files.length === 0) return;
      // Reset input so the same file can be re-selected
      e.target.value = "";

      const newEntries: AttachedFile[] = files.map((file) => ({
        id: randomUUID(),
        file,
        status: "uploading" as const,
        previewUrl: file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : undefined,
      }));

      setAttachedFiles((prev) => [...prev, ...newEntries]);

      if (onUploadFile) {
        newEntries.forEach((entry) => {
          onUploadFile(entry.file)
            .then(({ key }) => {
              setAttachedFiles((prev) =>
                prev.map((f) =>
                  f.id === entry.id ? { ...f, status: "done", key } : f,
                ),
              );
            })
            .catch((err) => {
              Internal.log.error("Failed to upload file", {
                fileName: entry.file.name,
                error: err,
              });
              setAttachedFiles((prev) =>
                prev.map((f) =>
                  f.id === entry.id ? { ...f, status: "error" } : f,
                ),
              );
            });
        });
      }
    },
    [onUploadFile],
  );

  const removeAttachedFile = useCallback((id: string) => {
    setAttachedFiles((prev) => {
      const file = prev.find((f) => f.id === id);
      if (file?.previewUrl) URL.revokeObjectURL(file.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  /**
   * Put a message in the transcript and send it. From `handleSend`, or from
   * the queue once someone else's turn has ended.
   */
  const deliver = useCallback(
    (
      message: QueuedMessage,
      /** Whoever sends it sends it again when it could not be. */
      sentAgain = false,
    ): boolean => {
      const { attachments } = message;
      const comments = commentsToSend(message);
      if (
        message.commentBatch !== undefined &&
        comments.length === 0 &&
        message.displayText.trim() === "" &&
        (attachments?.length ?? 0) === 0 &&
        (message.doc === undefined ||
          collectImageKeysFromDoc(message.doc).length === 0)
      ) {
        // Comments alone, and another tab has sent them all meanwhile:
        // nothing is left to send.
        return true;
      }
      const msgId = nextId();
      const userMsg = userMessageOf({ ...message, comments }, msgId);
      setCompletedMessages((prev) => [...prev, userMsg]);

      const sent = onSendMessage
        ? comments.length > 0
          ? onSendMessage(
              message.outgoing,
              attachments,
              message.context,
              comments,
            )
          : message.context !== undefined
            ? onSendMessage(message.outgoing, attachments, message.context)
            : onSendMessage(message.outgoing, attachments)
        : true;
      if (!sent && (message.fromChecks || sentAgain)) {
        // The Studio's own message is not left behind as a failure: its
        // findings were not handed over, and go with the next message, and
        // the brief is sent again.
        setCompletedMessages((prev) => prev.filter((m) => m.id !== msgId));
      } else if (!sent) {
        setCompletedMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? { ...m, status: "error", error: "Failed to send" }
              : m,
          ),
        );
      } else {
        if (message.commentBatch !== undefined) {
          commentsRef.current?.store.release(message.commentBatch);
        }
        setAwaitingSince(Date.now());
        // Streaming is about to disable the composer, which blurs it. Ask for
        // the caret back once the answer lands.
        armForSend();
      }
      return sent;
    },
    [
      userMessageOf,
      onSendMessage,
      setAwaitingSince,
      armForSend,
      commentsToSend,
    ],
  );

  /**
   * A turn is running, or a sent message has had no reply yet: what is
   * written now waits in the queue.
   */
  const busy = isStreaming || othersTurn || awaitingSince !== null;

  /**
   * Comment numbers never come back in a chat: after a reload, the next
   * draft is numbered above every comment the chat has sent. Said for the
   * chat these messages are in, so the store applies it to that chat and no
   * other -- the tray can move before this renders (a new chat).
   */
  const commentChat = currentSessionId ?? NEW_CHAT;
  useEffect(() => {
    const store = comments?.store;
    if (store === undefined) return;
    let used = 0;
    for (const message of messages) {
      for (const comment of message.comments ?? []) {
        used = Math.max(used, comment.n);
      }
    }
    if (used > 0) store.noteUsed(used, commentChat);
  }, [messages, comments, commentChat]);

  /** The turn before ended in an error: the queue waits for the person. */
  const lastMessage = messages[messages.length - 1];
  const lastFailed =
    lastMessage !== undefined && lastMessage.status === "error" && !busy;
  const queuePaused = queueStopped || lastFailed;

  /**
   * This person's own turn is running (or their prompt is on its way to it):
   * what they write now can be steered into it.
   */
  const ownTurnBusy = !othersTurn && (isStreaming || awaitingSince !== null);
  /**
   * What is written now goes into the running turn rather than the queue.
   * Not while anything is queued: it would overtake what was written first.
   */
  const willSteer =
    onSteerMessage !== undefined && ownTurnBusy && queue.length === 0;

  const handleSend = useCallback(
    (
      suggestion?: string,
      /**
       * What goes with a message the Studio sends for the person (the
       * brief's picture), instead of what is attached in the composer.
       */
      given?: ChatMessageAttachment[],
    ): boolean => {
      // Enter, a suggestion or the queue: none of them sends on spent credits.
      if (creditsOutRef.current) return false;
      let outgoing: string | ChatDocument;
      let displayText: string;
      let outgoingDoc: ChatDocument | undefined;
      if (suggestion !== undefined) {
        const trimmed = suggestion.trim();
        if (!trimmed) return false;
        outgoing = trimmed;
        displayText = trimmed;
      } else {
        const editor = editorRef.current;
        if (!editor) return false;
        if (editor.isEmpty() && commentDraftsRef.current.length === 0)
          return false;
        const doc = editor.isEmpty() ? [] : editor.getDocument();
        if (
          collectImageKeysFromDoc(doc).some((k) => k.startsWith("pending:"))
        ) {
          // Image still uploading — Send button should already be disabled,
          // but bail out defensively so a stale pending key never reaches the
          // server (it would 404 when the AI tries to use it).
          return false;
        }
        outgoing = doc;
        outgoingDoc = doc;
        displayText = chatDocumentToPlainText(doc);
      }

      const doneFiles =
        given !== undefined
          ? []
          : attachedFiles.filter(
              (f): f is AttachedFile & { key: string } =>
                f.status === "done" && f.key !== undefined,
            );

      // Only spaces: nothing to send, and the composer keeps it. The
      // tray's comments go with what the person wrote, never with a
      // suggestion: that is not where they wrote them.
      const comments =
        suggestion === undefined ? [...commentDraftsRef.current] : [];
      if (
        displayText.trim() === "" &&
        comments.length === 0 &&
        doneFiles.length === 0 &&
        (outgoingDoc === undefined ||
          collectImageKeysFromDoc(outgoingDoc).length === 0)
      ) {
        return false;
      }

      if (given === undefined) {
        attachedFiles.forEach((f) => {
          if (f.previewUrl && f.status !== "done")
            URL.revokeObjectURL(f.previewUrl);
        });
        setAttachedFiles([]);
      }

      if (suggestion === undefined) {
        editorRef.current?.clear();
        setIsEditorEmpty(true);
      }
      // Locked to this message now: they go with it, sent or waiting.
      const id = randomUUID();
      const store = commentsRef.current?.store;
      const taken =
        suggestion === undefined ? (store?.lock(id) ?? comments) : [];

      setSteerNotice(null);
      const message: QueuedMessage = {
        id,
        seq: ++seqRef.current,
        outgoing,
        displayText,
        doc: outgoingDoc,
        attachments:
          given !== undefined && given.length > 0
            ? given
            : doneFiles.length > 0
              ? doneFiles.map(
                  (f): ChatMessageAttachment => ({
                    key: f.key,
                    name: f.file.name,
                    mimeType: f.file.type || undefined,
                    previewUrl: f.previewUrl,
                  }),
                )
              : undefined,
        files: doneFiles,
        ...(taken.length > 0 ? { comments: taken } : {}),
        ...(taken.length > 0 && store !== undefined
          ? { commentBatch: id }
          : {}),
      };
      // Behind what is already waiting, in the order it was written -- unless
      // the queue is paused: then what is written now is what the person
      // wants sent, and it goes straight away.
      if (busy || (queue.length > 0 && !queuePaused)) {
        // Taken here, at the press, not in the updater: taking it clears
        // the pick, which is another component's state. A steer takes it
        // too: if it comes back to the queue, it carries what it was about.
        const queued: QueuedMessage = onCaptureSendContext
          ? { ...message, context: onCaptureSendContext() }
          : message;
        if (willSteer) {
          const steerId = randomUUID();
          if (
            onSteerMessage(
              queued.outgoing,
              queued.attachments,
              queued.context,
              steerId,
              commentsToSend(queued),
            )
          ) {
            updateOutbox((prev) =>
              steerSent(
                prev,
                queued,
                steerId,
                shownSessionRef.current,
                Date.now(),
              ),
            );
            requestAnimationFrame(() => editorRef.current?.focus());
            return true;
          }
          // Could not be sent into the turn: it waits, as it always did.
        }
        setQueue((prev) => [...prev, queued]);
        requestAnimationFrame(() => editorRef.current?.focus());
        return true;
      }
      const sent = deliver(message, given !== undefined);

      requestAnimationFrame(() => editorRef.current?.focus());
      return sent;
    },
    [
      busy,
      queue.length,
      queuePaused,
      attachedFiles,
      editorRef,
      deliver,
      onCaptureSendContext,
      willSteer,
      onSteerMessage,
      updateOutbox,
      setQueue,
    ],
  );
  handleSendRef.current = handleSend;
  /*
   * The phone's comment bar asks for its drafts to be sent from here: the
   * shell has brought the assistant to the front (and mounted it, if it was
   * not open), and this sends them once it can.
   */
  /** What keeps the send button from sending, for a send asked from afar. */
  const sendBlockedRef = useRef(false);
  sendBlockedRef.current =
    isUploading || hasPendingInlineImage || authError || creditsOut;
  useEffect(() => {
    // Not until the chat they were written for is on screen: they would go
    // into a new chat instead. Asked for, it waits, and goes when it loads.
    if (comments === null || !isConnected || isLoadingSession) return;
    const { sendRequested } = comments;
    const sendIfAsked = () => {
      if (!sendRequested.get()) return;
      sendRequested.set(false);
      // As the button would: not while a file is still on its way, which
      // the send would leave behind. The comments stay on the tray, in
      // front of the person, who can send when it is done.
      if (sendBlockedRef.current) return;
      if (commentDraftsRef.current.length > 0) handleSendRef.current?.();
    };
    sendIfAsked();
    return sendRequested.subscribe(sendIfAsked);
  }, [comments, isConnected, isLoadingSession]);
  const sendChecksRef = useRef<(text: string) => boolean>(() => false);
  sendChecksRef.current = (text: string) => {
    if (
      busy ||
      queue.length > 0 ||
      outbox.steers.some(isWaitingSteer) ||
      queuePaused ||
      !isConnected ||
      staged !== null
    ) {
      return false;
    }
    return deliver({
      id: nextId(),
      seq: ++seqRef.current,
      outgoing: text,
      displayText: text,
      files: [],
      context: { pointedAt: null, fromChecks: true },
      fromChecks: true,
    });
  };

  /**
   * A steer the server has said nothing about in time is queued, as before
   * steering existed: the server may predate it. See `aiSteer.ts`.
   */
  useEffect(() => {
    const next = nextSteerDeadline(outbox);
    if (next === null) return;
    const timer = setTimeout(
      () =>
        updateOutbox((prev) =>
          steerTimedOut(prev, next.steerId, shownSessionRef.current),
        ),
      Math.max(0, next.at - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [outbox, updateOutbox]);

  /**
   * The turn is over -- answered, failed or stopped -- with steers still
   * waiting for its next step: they go into the queue, in order, as
   * `too_late` would put them. Before the queue's own effect, below, so
   * they are in it when it looks.
   */
  const shownSession = currentSessionId ?? null;
  useEffect(() => {
    if (
      ownTurnBusy ||
      !outbox.steers.some(
        (s) => s.sessionId === shownSession && isWaitingSteer(s),
      )
    ) {
      return;
    }
    updateOutbox((prev) => steersTurnEnded(prev, shownSession));
  }, [ownTurnBusy, outbox, updateOutbox, shownSession]);

  /**
   * Another chat is open: what was steered into the one left behind stays
   * that chat's. It is delivered there, or kept for the person, and never
   * sent into this one. See `leftChat`.
   */
  useEffect(() => {
    updateOutbox((prev) => leftChat(prev, shownSession));
  }, [shownSession, updateOutbox]);

  /**
   * Send the next queued message once the turn before has ended. Never
   * merged into the running turn: it was written before its answer was read.
   */
  useEffect(() => {
    if (queue.length === 0 || busy || queuePaused || !isConnected) return;
    // Spent free AI: what is queued waits, as written, for a key of their own.
    if (creditsOut) return;
    // What the queue holds NOW, not at this render: an effect above may
    // have changed it in this same pass (`leftChat`, `steersTurnEnded`).
    const next = sendableHead(outboxRef.current.queue, shownSession);
    if (next === undefined) return;
    // By id, from what the queue holds NOW: a steer can have been put into
    // it since this render, and must not be written over.
    setQueue((prev) => prev.filter((m) => m.id !== next.id));
    deliver(next);
  }, [
    queue,
    busy,
    queuePaused,
    isConnected,
    creditsOut,
    deliver,
    setQueue,
    shownSession,
  ]);

  /** Send the next queued message now: after a Stop or a failed turn. */
  const sendNext = useCallback(() => {
    if (queue.length === 0 || busy || creditsOutRef.current) return;
    const next = sendableHead(outboxRef.current.queue, shownSession);
    if (next === undefined) return;
    setQueueStopped(false);
    setQueue((prev) => prev.filter((m) => m.id !== next.id));
    deliver(next);
  }, [queue, busy, deliver, setQueue, shownSession]);

  /** A message taken back: its comments go back on the tray. */
  const putCommentsBack = useCallback((messages: readonly QueuedMessage[]) => {
    for (const message of messages) {
      if (message.commentBatch !== undefined) {
        commentsRef.current?.store.unlock(message.commentBatch);
      }
    }
  }, []);

  /*
   * What never reached the server is this component's state, and goes when
   * it does (the panel closes): the queue, a steer stranded in a chat that
   * was left, a send that failed. So every comment still locked goes back on
   * the tray -- except a sent steer's: the server has it, or may have, and
   * an answer about it may come.
   */
  const letGoOfComments = useCallback(() => {
    const store = commentsRef.current?.store;
    if (store === undefined) return;
    for (const steer of outboxRef.current.steers) {
      if (
        (steer.state === "sending" || steer.state === "accepted") &&
        steer.message.commentBatch !== undefined
      ) {
        store.release(steer.message.commentBatch);
      }
    }
    store.unlockAll();
  }, []);
  useEffect(() => {
    // A page closing or reloading takes this chat with it, as an unmount
    // does. One kept for going back to (`persisted`) keeps its messages.
    const onPageHide = (event: PageTransitionEvent) => {
      if (!event.persisted) letGoOfComments();
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      letGoOfComments();
    };
  }, [letGoOfComments]);

  const clearQueue = useCallback(() => {
    putCommentsBack(outboxRef.current.queue);
    setQueue(() => []);
    setQueueStopped(false);
  }, [setQueue, putCommentsBack]);

  const stopTurn = useCallback(() => {
    // What was queued behind the turn waits: Stop is "not like that", and
    // the next message was written before the person saw why. So does what
    // was steered into it and not read yet: it goes back into the queue when
    // the turn ends, and waits there.
    if (queue.length > 0 || outbox.steers.some(isWaitingSteer)) {
      setQueueStopped(true);
    }
    onCancel?.();
  }, [queue.length, outbox.steers, onCancel]);

  const removeQueued = useCallback(
    (id: string) => {
      putCommentsBack(outboxRef.current.queue.filter((m) => m.id === id));
      setQueue((prev) => prev.filter((m) => m.id !== id));
    },
    [setQueue, putCommentsBack],
  );

  const moveQueuedUp = useCallback(
    (id: string) => {
      setQueue((prev) => {
        const index = prev.findIndex((m) => m.id === id);
        if (index <= 0) return prev;
        const next = [...prev];
        [next[index - 1], next[index]] = [next[index], next[index - 1]];
        return next;
      });
    },
    [setQueue],
  );

  /**
   * "Edit": the message comes out of the queue and back into the composer,
   * files and all. Only into an empty composer, so nothing being written is
   * overwritten.
   */
  const editQueued = useCallback(
    (id: string) => {
      const message = queue.find((m) => m.id === id);
      if (message === undefined || !isEditorEmpty) return;
      setQueue((prev) => prev.filter((m) => m.id !== id));
      putBackInComposer(message);
    },
    [queue, isEditorEmpty, setQueue, putBackInComposer],
  );

  /** A steer its own chat did not read: back to edit here, or dropped. */
  const editStrandedSteer = useCallback(
    (steerId: string) => {
      const steer = outbox.steers.find((s) => s.steerId === steerId);
      if (steer === undefined || !isEditorEmpty) return;
      updateOutbox((prev) => ({
        ...prev,
        steers: prev.steers.filter((s) => s.steerId !== steerId),
      }));
      putBackInComposer(steer.message);
    },
    [outbox.steers, isEditorEmpty, updateOutbox, putBackInComposer],
  );
  const removeStrandedSteer = useCallback(
    (steerId: string) => {
      const steer = outbox.steers.find((s) => s.steerId === steerId);
      if (steer !== undefined) putCommentsBack([steer.message]);
      updateOutbox((prev) => ({
        ...prev,
        steers: prev.steers.filter((s) => s.steerId !== steerId),
      }));
    },
    [outbox.steers, updateOutbox, putCommentsBack],
  );

  const handleRetry = useCallback(
    (errorMsgId: string) => {
      const errorMsg = messages.find((m) => m.id === errorMsgId);

      /**
       * In a chat several people write in, a retry is a new message from
       * whoever pressed it: "Kari left before the answer was done" is asked
       * again in this person's name, not resent as Kari's. And it waits for
       * someone else's running turn, like anything else they send.
       */
      const askAgain = (source: ChatMessage, removeId: string) => {
        setCompletedMessages((prev) => prev.filter((m) => m.id !== removeId));
        const message: QueuedMessage = {
          id: randomUUID(),
          seq: ++seqRef.current,
          outgoing: source.userDoc ?? getTextContent(source.content),
          displayText: getTextContent(source.content),
          doc: source.userDoc,
          attachments: source.attachments,
          files: [],
          // Asked again with what it was about.
          ...(source.comments !== undefined && source.comments.length > 0
            ? { comments: source.comments }
            : {}),
          ...(source.commentBatch !== undefined
            ? { commentBatch: source.commentBatch }
            : {}),
        };
        if (othersTurn) setQueue((prev) => [...prev, message]);
        else deliver(message);
      };

      // Retry a failed user message (WebSocket send error)
      if (errorMsg?.role === "user") {
        if (othersTurn) {
          askAgain(errorMsg, errorMsgId);
          return;
        }
        setCompletedMessages((prev) =>
          prev.map((m) =>
            m.id === errorMsgId
              ? { ...m, status: "complete", error: undefined }
              : m,
          ),
        );
        const retryPayload: string | ChatDocument =
          errorMsg.userDoc ?? getTextContent(errorMsg.content);
        // With the comments it was written with, not whatever is on the
        // tray now: those are for the next message.
        const retryComments = commentsToSend(errorMsg);
        if (
          errorMsg.commentBatch !== undefined &&
          retryComments.length === 0 &&
          getTextContent(errorMsg.content).trim() === "" &&
          (errorMsg.attachments?.length ?? 0) === 0 &&
          (errorMsg.userDoc === undefined ||
            collectImageKeysFromDoc(errorMsg.userDoc).length === 0)
        ) {
          // Comments alone, and another tab has sent them all meanwhile:
          // nothing is left to send.
          setCompletedMessages((prev) =>
            prev.filter((m) => m.id !== errorMsgId),
          );
          return;
        }
        const sent = onSendMessage
          ? retryComments.length > 0
            ? onSendMessage(
                retryPayload,
                errorMsg.attachments,
                undefined,
                retryComments,
              )
            : onSendMessage(retryPayload, errorMsg.attachments)
          : true;
        if (!sent) {
          setCompletedMessages((prev) =>
            prev.map((m) =>
              m.id === errorMsgId
                ? { ...m, status: "error", error: "Failed to send" }
                : m,
            ),
          );
        } else {
          if (errorMsg.commentBatch !== undefined) {
            commentsRef.current?.store.release(errorMsg.commentBatch);
          }
          setAwaitingSince(Date.now());
        }
        return;
      }

      // Find the user message right before the errored assistant message
      const idx = messages.findIndex((m) => m.id === errorMsgId);
      if (idx <= 0) return;

      // The turn's own question, and what was steered into it on the way:
      // a retry asks them again together, in the order they were read.
      const turn = questionOfTurn(messages, idx);
      if (turn === null) return;
      const prevUserMsg = retrySourceOf(turn.question, turn.steers);
      if (
        othersTurn ||
        (prevUserMsg.author !== undefined && prevUserMsg.author.id !== viewerId)
      ) {
        setCompletedMessages((prev) =>
          prev.filter((m) => m.segmentOf !== errorMsgId),
        );
        askAgain(prevUserMsg, errorMsgId);
        return;
      }

      // Remove the errored assistant message, and the parts of it above
      // each steer.
      setCompletedMessages((prev) =>
        prev.filter((m) => m.id !== errorMsgId && m.segmentOf !== errorMsgId),
      );
      const retryPayload: string | ChatDocument =
        prevUserMsg.userDoc ?? getTextContent(prevUserMsg.content);
      // Asked again with the comments it was about.
      const turnComments = prevUserMsg.comments ?? [];
      const sent =
        (turnComments.length > 0
          ? onSendMessage?.(
              retryPayload,
              prevUserMsg.attachments,
              undefined,
              turnComments,
            )
          : onSendMessage?.(retryPayload, prevUserMsg.attachments)) ?? true;
      if (sent) setAwaitingSince(Date.now());
    },
    [
      messages,
      onSendMessage,
      setAwaitingSince,
      othersTurn,
      deliver,
      viewerId,
      setQueue,
    ],
  );

  // ---- Render ----

  return (
    <div
      className={cn(
        "flex flex-col h-full w-full bg-bg-primary text-fg-primary relative overflow-hidden",
        className,
      )}
    >
      {/* Header with New Chat + History buttons */}
      {(!isEmpty || onFetchSessions || together?.header) && (
        <div className="shrink-0 flex justify-between items-center p-2 border-b border-border-primary">
          <div>
            {onFetchSessions && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onFetchSessions();
                  setShowSessions(true);
                }}
                className="text-xs touch:text-sm gap-1"
              >
                <History className="h-3 w-3" />
                History
              </Button>
            )}
          </div>
          <div className="flex items-center gap-1">
            {together?.header}
            {!isEmpty && onNewSession && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onNewSession}
                disabled={ownTurnRunning}
                className="text-xs touch:text-sm gap-1"
              >
                <Plus className="h-3 w-3" />
                New chat
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Sessions panel overlay */}
      {showSessions && (
        <div className="absolute inset-0 z-overlay flex flex-col bg-bg-primary">
          <div className="shrink-0 flex items-center gap-2 p-2 border-b border-border-primary">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => {
                setShowSessions(false);
                setRenamingSessionId(null);
              }}
              aria-label="Back to chat"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm font-medium flex-1 truncate">
              {together?.sessionList?.title ?? "Chat history"}
            </span>
            {onNewSession && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onNewSession();
                  setShowSessions(false);
                }}
                className="text-xs touch:text-sm gap-1"
              >
                <Plus className="h-3 w-3" />
                New chat
              </Button>
            )}
          </div>
          <ScrollArea className="flex-1 min-h-0">
            {!sessions || sessions.length === 0 ? (
              <div className="p-6 text-center text-sm text-fg-secondary">
                No previous sessions
              </div>
            ) : (
              <div className="flex flex-col divide-y divide-border-primary">
                {sessions.map((session) => {
                  const isActive = session.id === currentSessionId;
                  const isRenaming = renamingSessionId === session.id;
                  const displayName =
                    session.name ??
                    `Chat, ${new Date(session.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
                  return (
                    <div
                      key={session.id}
                      className={cn(
                        "flex items-center gap-2 px-3 py-2.5 group",
                        isActive && "bg-bg-secondary",
                      )}
                    >
                      {isRenaming ? (
                        <input
                          autoFocus
                          className="flex-1 text-sm bg-bg-primary border border-border-primary rounded px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-border-focus"
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const trimmed = renameValue.trim();
                              if (trimmed && onSetSessionName) {
                                onSetSessionName(session.id, trimmed);
                              }
                              setRenamingSessionId(null);
                            } else if (e.key === "Escape") {
                              setRenamingSessionId(null);
                            }
                          }}
                          onBlur={() => {
                            const trimmed = renameValue.trim();
                            if (trimmed && onSetSessionName) {
                              onSetSessionName(session.id, trimmed);
                            }
                            setRenamingSessionId(null);
                          }}
                        />
                      ) : (
                        <button
                          className="flex-1 text-left text-sm truncate"
                          onClick={() => {
                            onLoadSession?.(session.id);
                            setShowSessions(false);
                          }}
                        >
                          {displayName}
                        </button>
                      )}
                      {!isRenaming && together?.sessionList && (
                        <SessionPeople
                          people={together.sessionList.people[session.id]}
                          live={
                            together.sessionList.live?.includes(session.id) ??
                            false
                          }
                        />
                      )}
                      {!isRenaming && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="opacity-0 group-hover:opacity-100 shrink-0"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenameValue(session.name ?? "");
                            setRenamingSessionId(session.id);
                          }}
                          aria-label="Rename session"
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {together?.sessionList?.footer && (
              <div className="border-t border-border-primary">
                {together.sessionList.footer}
              </div>
            )}
          </ScrollArea>
        </div>
      )}

      {/* Message list */}
      <ScrollArea className="flex-1 min-h-0">
        <div
          data-testid="ai-transcript"
          className="flex flex-col gap-4 p-4 min-w-0 max-w-full"
        >
          {!authError && thread !== null && (
            <>
              {thread.prompt !== null ? (
                <>
                  {/* The card it came in, as the first message. */}
                  <div className="flex justify-end">
                    <PromptCard
                      size="sm"
                      brief={thread.prompt.brief}
                      picture={thread.prompt.picture}
                      className="w-[88%]"
                    />
                  </div>
                  <SetupBuildInChat mode={thread.prompt.build} />
                </>
              ) : (
                <>
                  <MessageBubble
                    message={thread.brief}
                    onRetry={() => {}}
                    onSubmitToolAnswers={() => {}}
                    onCancelToolQuestion={() => {}}
                  />
                  <ProgressLines
                    lines={thread.progress}
                    onChange={draftInComposer}
                  />
                </>
              )}
              {thread.earlier.map(renderThreadItem)}
              {thread.current.phaseLine !== null && (
                <PhaseLine label={thread.current.phaseLine} current />
              )}
            </>
          )}
          {authError ? (
            <AuthPrompt mode={mode} />
          ) : isLoadingSession && isEmpty ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-fg-secondary">
              <Spinner size={20} />
              <span className="text-sm">Loading conversation…</span>
            </div>
          ) : isEmpty && emptyStateOverride !== undefined ? (
            emptyStateOverride
          ) : isEmpty && thread !== null ? (
            thread.welcome !== null ? (
              <ThreadWelcome text={thread.welcome} />
            ) : null
          ) : isEmpty ? (
            <EmptyState
              suggestions={suggestions}
              onSelect={(s) => handleSend(s)}
            />
          ) : (
            shownMessages.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                author={
                  showAuthors && msg.role === "user" && msg.author
                    ? {
                        person: msg.author,
                        isViewer: msg.author.id === viewerId,
                      }
                    : undefined
                }
                onRetry={handleRetry}
                creditsOut={creditsOut}
                onSubmitToolAnswers={(toolCallId, answers) => {
                  recordAnswersInState(msg.id, toolCallId, answers);
                  onAnswerToolQuestions?.(toolCallId, answers);
                }}
                onCancelToolQuestion={(toolCallId) => {
                  recordCancelInState(msg.id, toolCallId);
                  onCancelToolQuestion?.(toolCallId);
                }}
                onEnableCodeMode={onEnableCodeMode}
                onDeclineCodeMode={onDeclineCodeMode}
                guideActions={guideActions}
              />
            ))
          )}
          {!authError && thread !== null && thread.after.map(renderThreadItem)}
          {outbox.steers
            .filter((s) => s.sessionId === shownSession && isWaitingSteer(s))
            .map((steer) => (
              <MessageBubble
                key={steer.steerId}
                message={userMessageOf(
                  steer.message,
                  steerIdMessageId(steer.steerId),
                )}
                author={
                  showAuthors && viewer
                    ? { person: viewer, isViewer: true }
                    : undefined
                }
                onRetry={() => {}}
                onSubmitToolAnswers={() => {}}
                onCancelToolQuestion={() => {}}
                footer={<SteerNote steer={steer} />}
              />
            ))}
          {awaitingSince !== null && !currentMessage && (
            <TurnStatsLine
              className="px-1"
              stats={startTurn(awaitingSince)}
              phase="thinking"
            />
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      {/* Input area */}
      <div className="shrink-0 border-t border-border-primary bg-bg-primary p-3">
        {unavailable && !authError ? (
          <AIUnavailable {...unavailable} />
        ) : together?.readOnly ? (
          <div className="flex items-center gap-2 rounded-md border border-border-primary bg-bg-secondary px-3 py-2 text-xs touch:text-sm text-fg-secondary">
            <span className="min-w-0 flex-1">{together.readOnly.message}</span>
            {together.readOnly.action}
          </div>
        ) : (
          <>
            {aboveComposer}
            {/*
              Out of free AI: the notice goes above the composer rather than
              in its place. A turn can still be running when the balance runs
              out (it is reported after each step), so Stop has to stay, and
              what the person was writing stays too, for when they come back
              with a key of their own. Only sending is off (`creditsOut`).
            */}
            {credits !== null && creditsOut && (
              <AICreditsOutNotice credits={credits} />
            )}
            {credits !== null && aiCreditsState(credits) === "low" && (
              <AICreditsLowNotice credits={credits} />
            )}
            {!isConnected && !authError && (
              <div className="mb-2 flex items-center justify-center gap-1.5 rounded-md border border-border-primary bg-bg-secondary px-2 py-1.5 text-xs touch:text-sm text-fg-secondary">
                <span className="h-1.5 w-1.5 rounded-full bg-fg-secondary animate-pulse" />
                Connecting…
              </div>
            )}
            {othersTurn && turnBy && (
              <OthersTurnStrip turnBy={turnBy} queued={queue.length} />
            )}
            {staged !== null && (
              <StagedFirstMessage
                text={staged}
                // Started meanwhile -- something typed, another chat opened:
                // its model is settled, and the message goes into it.
                choosesModel={chooseModelFirstRef.current}
                picker={
                  models && onSelectModel && chooseModelFirstRef.current ? (
                    <AIChatModelPicker
                      models={models}
                      selectedModel={selectedModel}
                      onSelectModel={onSelectModel}
                      portalContainer={portalContainer}
                    />
                  ) : null
                }
                canSend={
                  isConnected &&
                  !authError &&
                  selectedModel != null &&
                  !creditsOut
                }
                onSend={() => {
                  setStaged(null);
                  handleSend(staged);
                }}
                onCancel={() => setStaged(null)}
              />
            )}
            {steerNotice !== null && (
              <div
                role="status"
                className="mb-2 flex items-start gap-2 rounded-md border border-border-error-primary bg-bg-secondary px-2 py-1.5 text-xs touch:text-sm text-fg-secondary"
              >
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-fg-error-primary" />
                <span className="min-w-0 flex-1">
                  The assistant could not read your message while it works:{" "}
                  {steerNotice} It is queued instead, and is sent when this
                  answer is done. You can edit or remove it there.
                </span>
                <button
                  type="button"
                  onClick={() => setSteerNotice(null)}
                  aria-label="Dismiss"
                  className="shrink-0 text-fg-secondary hover:text-fg-primary"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}
            {outbox.steers.some((s) => s.state === "stranded") && (
              <StrandedSteers
                steers={outbox.steers.filter((s) => s.state === "stranded")}
                canEdit={isEditorEmpty}
                onEdit={editStrandedSteer}
                onRemove={removeStrandedSteer}
              />
            )}
            {queue.length > 0 && (
              <QueuedMessages
                queue={queue}
                paused={
                  queuePaused
                    ? lastFailed
                      ? "The last answer failed, so these wait for you."
                      : "Stopped, so these wait for you."
                    : null
                }
                canEdit={isEditorEmpty}
                onEdit={editQueued}
                onRemove={removeQueued}
                onMoveUp={moveQueuedUp}
                onSendNext={busy ? null : sendNext}
                onClear={clearQueue}
              />
            )}
            {pointedAt && (
              <PointedAtChip
                pointedAt={pointedAt}
                onRemove={onClearPointedAt}
              />
            )}
            <CommentTray onGoTo={onGoToCommentTarget} />
            {/* Attached file previews */}
            {attachedFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {attachedFiles.map((f) => (
                  <div
                    key={f.id}
                    className="relative flex items-center gap-1.5 rounded-md border border-border-primary bg-bg-secondary px-2 py-1 text-xs touch:text-sm text-fg-primary"
                  >
                    {f.previewUrl ? (
                      <img
                        src={f.previewUrl}
                        alt={f.file.name}
                        className="h-8 w-8 rounded object-cover"
                      />
                    ) : (
                      <FileText className="h-4 w-4 shrink-0 text-fg-secondary" />
                    )}
                    <span className="max-w-[120px] truncate">
                      {f.file.name}
                    </span>
                    {f.status === "uploading" && (
                      <Spinner size={12} className="text-fg-secondary" />
                    )}
                    {f.status === "error" && (
                      <XCircle className="h-3 w-3 text-fg-error-primary" />
                    )}
                    <button
                      type="button"
                      onClick={() => removeAttachedFile(f.id)}
                      className="ml-0.5 text-fg-secondary hover:text-fg-primary"
                      aria-label={`Remove ${f.file.name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {onUploadFile && (
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileChange}
                accept="image/*"
              />
            )}
            <div
              className={cn(
                "flex flex-col rounded-md border border-border-primary bg-bg-primary",
                "focus-within:outline-none focus-within:ring-2 focus-within:ring-border-focus",
              )}
            >
              <AIChatEditor
                ref={editorRef}
                disabled={composerDisabled}
                placeholder={isConnected && !authError ? "Ask something…" : ""}
                onSubmit={() => handleSend()}
                onUploadAiImage={onUploadFile}
                getPortalContainer={() => portalContainer}
                onChange={(doc) => {
                  const empty =
                    doc.length === 0 ||
                    (doc.length === 1 &&
                      doc[0].tag === "p" &&
                      doc[0].children.length === 0);
                  setIsEditorEmpty(empty);
                  const keys = collectImageKeysFromDoc(doc);
                  setHasPendingInlineImage(
                    keys.some((k) => k.startsWith("pending:")),
                  );
                }}
                className={cn(
                  "max-h-[18rem] overflow-y-auto px-3 pt-3 pb-1",
                  "text-fg-primary text-base",
                )}
              />
              <div className="flex items-center gap-1 px-2 py-1.5">
                {onUploadFile && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!isConnected || authError}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach files"
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                )}
                <CommentModeButton
                  disabled={!isConnected || authError}
                  onTurnOn={onCommentModeOn}
                />
                {/*
                  Beside the composer rather than in a settings panel: which
                  model answers is a per-message decision — a cheap one for a
                  quick edit, a strong one for a hard question — so it belongs
                  where the message is written.
                */}
                {credits !== null ? (
                  // On free AI the model is Val's choice, by what the
                  // message is for: nothing to pick, and what is left.
                  <AICreditsPill
                    credits={credits}
                    portalContainer={portalContainer}
                  />
                ) : (
                  models &&
                  onSelectModel && (
                    <AIChatModelPicker
                      models={models}
                      selectedModel={selectedModel}
                      onSelectModel={onSelectModel}
                      // Someone else's turn has its asker's model; the next
                      // message, waiting for it or not, is this person's.
                      disabled={ownTurnRunning}
                      locked={modelLocked}
                      portalContainer={portalContainer}
                    />
                  )
                )}
                <span className="ml-auto flex items-center gap-1">
                  {(!ownTurnRunning ||
                    !isEditorEmpty ||
                    commentDrafts.length > 0) && (
                    <Button
                      variant="ghost"
                      size={commentDrafts.length > 0 ? "xs" : "icon-sm"}
                      className={
                        commentDrafts.length > 0 ? "gap-1.5" : undefined
                      }
                      disabled={
                        !isConnected ||
                        isUploading ||
                        hasPendingInlineImage ||
                        authError ||
                        (isEditorEmpty && commentDrafts.length === 0) ||
                        creditsOut
                      }
                      onClick={() => handleSend()}
                      aria-label={
                        willSteer
                          ? "Send now, for the assistant's next step"
                          : busy || queue.length > 0
                            ? "Send when the answer is done"
                            : "Send message"
                      }
                      title={
                        willSteer
                          ? "Send now: the assistant reads it at its next step"
                          : busy || queue.length > 0
                            ? "Send when the answer is done"
                            : undefined
                      }
                    >
                      {!willSteer && (busy || queue.length > 0) ? (
                        <Clock className="h-4 w-4" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      {commentDrafts.length > 0 && (
                        <span className="whitespace-nowrap text-xs">
                          {commentDrafts.length === 1
                            ? "Send 1 comment"
                            : `Send ${commentDrafts.length} comments`}
                        </span>
                      )}
                    </Button>
                  )}
                  {ownTurnRunning && onCancel && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={stopTurn}
                      aria-label="Stop generating"
                      title="Stop generating"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </Button>
                  )}
                </span>
              </div>
            </div>
            {composerHint != null && (
              <p
                data-testid="ai-composer-hint"
                className="m-0 px-1 pt-2 text-[11px] text-fg-secondary-alt"
              >
                {composerHint}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
});

/**
 * Someone else's question is running. Their turn holds the chat until it
 * ends; what this person writes meanwhile is sent after it, never into it.
 */
function OthersTurnStrip({
  turnBy,
  queued,
}: {
  turnBy: ProposalParticipant;
  /** How many of this person's messages wait for it. */
  queued: number;
}) {
  return (
    <div
      role="status"
      className="mb-2 flex items-center gap-2 rounded-md border border-border-primary bg-bg-secondary px-2 py-1.5 text-xs touch:text-sm text-fg-secondary"
    >
      <Avatar name={turnBy.name} imageUrl={turnBy.avatarUrl} size="xs" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-fg-primary">{turnBy.name}</span> is
        asking.{" "}
        {queued === 0
          ? "Yours is sent when the answer is done."
          : queued === 1
            ? "Then yours."
            : `Then yours, ${queued} of them, in order.`}
      </span>
    </div>
  );
}

/**
 * A chat's first message, sent from outside the composer (the Sketchpad's
 * Build), waiting for its model: the message as it will be sent, the model
 * picker, and Send. See `AIChatHandle.sendUserMessage`.
 */
function StagedFirstMessage({
  text,
  choosesModel,
  picker,
  canSend,
  onSend,
  onCancel,
}: {
  text: string;
  /** Still the chat's first message: its model is chosen here. */
  choosesModel: boolean;
  picker: React.ReactNode;
  canSend: boolean;
  onSend: () => void;
  onCancel: () => void;
}) {
  return (
    <section
      aria-label="Ready to send"
      className="mb-2 flex flex-col gap-2 rounded-md border border-border-brand-primary bg-bg-secondary p-2 text-xs touch:text-sm"
    >
      <p className="text-fg-primary">
        {choosesModel
          ? "Choose the model for this chat, then send. A chat keeps the model it starts with."
          : "Send this to the chat?"}
      </p>
      <div className="rounded-md bg-bg-primary px-2 py-1.5 text-fg-primary">
        {renderUserMessageText(text)}
      </div>
      <div className="flex items-center gap-1">
        {picker}
        <span className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={onCancel}
            className="h-7 px-2 text-xs touch:text-sm"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            onClick={onSend}
            disabled={!canSend}
            className="h-7 px-3 text-xs touch:text-sm"
          >
            Send
          </Button>
        </span>
      </div>
    </section>
  );
}

/**
 * What was written while a turn ran, waiting to be sent one per turn. Each
 * can be taken back to edit, moved up or dropped; a paused queue says why and
 * offers to go on.
 */
function QueuedMessages({
  queue,
  paused,
  canEdit,
  onEdit,
  onRemove,
  onMoveUp,
  onSendNext,
  onClear,
}: {
  queue: QueuedMessage[];
  /** Why it is waiting for the person; `null` while it goes on by itself. */
  paused: string | null;
  /** Edit puts a message back into the composer: only into an empty one. */
  canEdit: boolean;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onMoveUp: (id: string) => void;
  /** `null` while a turn runs: the next is sent when it ends. */
  onSendNext: (() => void) | null;
  onClear: () => void;
}) {
  return (
    <section
      aria-label="Queued messages"
      className="mb-2 rounded-md border border-border-primary bg-bg-secondary text-xs touch:text-sm"
    >
      <div className="flex items-center gap-2 px-2 pt-1.5 text-fg-secondary">
        <Clock className="h-3 w-3 shrink-0" />
        <span className="min-w-0 flex-1">
          {paused ??
            (queue.length === 1
              ? "Sent when the answer is done."
              : `${queue.length} queued, sent one at a time.`)}
        </span>
        {paused !== null && onSendNext !== null && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onSendNext}
            className="h-6 shrink-0 px-2 text-xs"
          >
            Send next
          </Button>
        )}
        {queue.length > 1 || paused !== null ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="h-6 shrink-0 px-2 text-xs"
          >
            Clear
          </Button>
        ) : null}
      </div>
      <ol className="flex flex-col py-1">
        {queue.map((message, index) => (
          <li
            key={message.id}
            className="group flex items-center gap-1.5 px-2 py-0.5"
          >
            <span className="w-3 shrink-0 text-right tabular-nums text-fg-tertiary">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-fg-primary">
              {truncate(message.displayText, 120)}
            </span>
            {message.comments !== undefined && message.comments.length > 0 && (
              <span
                className="shrink-0 rounded bg-bg-primary px-1 text-[10px] font-medium"
                style={{ color: COMMENT_VIOLET }}
                title="The comments written for this go with it. Removing it puts them back on the tray."
              >
                {message.comments.length === 1
                  ? "1 comment"
                  : `${message.comments.length} comments`}
              </span>
            )}
            {message.context?.pointedAt && (
              <span
                className="shrink-0 rounded bg-bg-primary px-1 font-mono text-[10px] text-fg-tertiary"
                title="The element picked when this was written goes with it"
              >
                &lt;{message.context.pointedAt.tag}&gt;
              </span>
            )}
            <button
              type="button"
              onClick={() => onEdit(message.id)}
              disabled={!canEdit}
              aria-label="Take back to edit"
              title={
                canEdit
                  ? "Take it back to edit"
                  : "Send or clear what you are writing first"
              }
              className="shrink-0 rounded px-1 text-fg-secondary hover:bg-bg-primary hover:text-fg-primary disabled:text-fg-disabled"
            >
              Edit
            </button>
            {index > 0 && (
              <button
                type="button"
                onClick={() => onMoveUp(message.id)}
                aria-label="Move up"
                title="Move up"
                className="shrink-0 rounded p-0.5 text-fg-secondary hover:bg-bg-primary hover:text-fg-primary"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onRemove(message.id)}
              aria-label="Remove from the queue"
              title="Remove from the queue"
              className="shrink-0 rounded p-0.5 text-fg-secondary hover:bg-bg-primary hover:text-fg-primary"
            >
              <X className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function truncate(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** A chat's people in a proposal's chat list, and whether a turn is running. */
function SessionPeople({
  people,
  live,
}: {
  people: ProposalParticipant[] | undefined;
  live: boolean;
}) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      {people && <PeopleStack people={people} max={2} />}
      {live && (
        <span className="flex items-center gap-1 text-xs text-fg-secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-fg-brand-primary animate-pulse" />
          live
        </span>
      )}
    </span>
  );
}

/**
 * The assistant is not there, and this is what is known about why.
 *
 * The retry matters more than the message: the usual causes are a key missing
 * from the server's config or the AI service being down, both of which can be
 * fixed in another window while this is on screen — and without a button the
 * only way to find out is to reload the studio.
 */
function AIUnavailable({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-md border border-border-primary bg-bg-secondary p-2.5">
      <div className="flex gap-2">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-fg-error-primary" />
        <div className="min-w-0">
          <p className="text-xs font-medium text-fg-primary">
            The assistant is unavailable
          </p>
          <p className="mt-0.5 text-[0.6875rem] text-fg-secondary">{message}</p>
        </div>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="mt-2 text-xs"
      >
        Try again
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function AuthPrompt({ mode }: { mode: "http" | "fs" | "unknown" }) {
  const isFs = mode === "fs";
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-12 text-center">
      <div className="rounded-full bg-bg-secondary p-3">
        <LogIn className="h-6 w-6" />
      </div>
      <div>
        <h2 className="text-lg font-semibold text-fg-primary">
          Login to use AI chat
        </h2>
        <p className="mt-1 text-sm text-fg-secondary">
          {isFs
            ? "Val is running in development mode. Run this command in your project root to create a personal access token, then refresh:"
            : "Your session has expired. Sign in again to continue."}
        </p>
      </div>
      {isFs ? (
        <div className="w-full text-left">
          <CopyableCodeBlock code="npx -p @valbuild/cli val login" />
        </div>
      ) : (
        <Button asChild variant="default" size="sm">
          <a
            href={urlOf("/api/val/authorize", {
              redirect_to: window.location.href,
            })}
          >
            <LogIn className="mr-2 h-4 w-4" />
            Sign in
          </a>
        </Button>
      )}
    </div>
  );
}

/**
 * `messages` without its first, when that is the brief: what a thread's
 * first session starts with, sent by the Studio for the person.
 */
function withoutBrief(
  messages: ChatMessage[],
  brief: ChatMessage | null,
): ChatMessage[] {
  const first = messages[0];
  if (brief === null || first === undefined || first.role !== "user") {
    return messages;
  }
  return getTextContent(first.content).trim() ===
    getTextContent(brief.content).trim()
    ? messages.slice(1)
    : messages;
}

function EmptyState({
  suggestions,
  onSelect,
}: {
  suggestions: string[];
  onSelect: (text: string) => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-6 py-16 text-center">
      <div className="rounded-full  p-3">
        <Sparkles className="h-8 w-8" />
      </div>
      <div>
        <h2 className="text-lg font-semibold text-fg-primary">
          How can I help?
        </h2>
        <p className="mt-1 text-sm text-fg-secondary">
          Ask me anything or pick a suggestion below
        </p>
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {suggestions.map((s) => (
            <Button
              key={s}
              variant="secondary"
              size="sm"
              onClick={() => onSelect(s)}
              className="text-sm"
            >
              {s}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageBubble({
  message,
  author,
  onRetry,
  creditsOut = false,
  onSubmitToolAnswers,
  onCancelToolQuestion,
  onEnableCodeMode,
  onDeclineCodeMode,
  guideActions,
  footer,
}: {
  message: ChatMessage;
  /** Who wrote it, in a chat several people write in. */
  author?: { person: ProposalParticipant; isViewer: boolean };
  /** Under the message: where a steered one has got to. */
  footer?: ReactNode;
  onRetry: (id: string) => void;
  /**
   * Free AI is spent. A turn refused for that would only be refused again,
   * so it offers no Retry until there is a way on (a key, a plan, a new day).
   */
  creditsOut?: boolean;
  onSubmitToolAnswers: (
    toolCallId: string,
    answers: AskUserQuestionAnswer[],
  ) => void;
  onCancelToolQuestion: (toolCallId: string) => void;
  onEnableCodeMode?: (toolCallId: string) => void;
  onDeclineCodeMode?: (toolCallId: string) => void;
  guideActions?: GuideCardActions;
}) {
  if (message.fromChecks) {
    return <ChecksNotice text={getTextContent(message.content)} />;
  }
  const isUser = message.role === "user";
  const isError = message.status === "error";
  const isStreamingMsg = message.status === "streaming";
  const activities = message.toolActivities ?? [];
  const hasPendingQuestion = activities.some(isPendingQuestion);
  // A question or a code-mode card: either way the turn waits on the person.
  const waitingOnPerson = activities.some(isWaitingOnPerson);
  const hasRunningTool = activities.some(
    (a) =>
      a.status === "pending" &&
      a.questions === undefined &&
      a.codeModeRequest === undefined,
  );
  const textContent = getTextContent(message.content);
  const fileUrls = getImageUrls(message.content);
  const turnStats = isUser ? undefined : message.turnStats;
  /**
   * Drawn in the order it happened (`aiMessageParts.ts`): each text in a
   * bubble of its own, the tools and thinking between them where they were.
   * The bubble below is then only for what is not a part: an error, an
   * image, "Empty response", or the cursor before any text has come.
   */
  const parts = isUser ? undefined : message.parts;
  const hasTextParts = parts?.some((part) => part.kind === "text") ?? false;
  // See aiChatBubble.ts - the rule is subtler than it looks.
  const { hasBubble, showCursor } = decideBubble({
    isUser,
    isError,
    isStreaming: isStreamingMsg,
    hasText:
      textContent.length > 0 ||
      (isUser && message.comments !== undefined && message.comments.length > 0),
    hasFiles: fileUrls.length > 0,
    hasRunningTool,
    hasPendingQuestion,
    hasStatusLine: turnStats !== undefined,
  });

  return (
    <div
      className={cn(
        "flex flex-col gap-1.5 min-w-0",
        // Someone else's message is on the left, as in any chat with more
        // than two parties: the right side is "you".
        !isUser
          ? "items-stretch"
          : author && !author.isViewer
            ? "items-start"
            : "items-end",
      )}
    >
      {author && (
        <span className="flex items-center gap-1.5 px-1 text-xs text-fg-secondary">
          {!author.isViewer && (
            <Avatar
              name={author.person.name}
              imageUrl={author.person.avatarUrl}
              size="xs"
              className="h-5 w-5"
            />
          )}
          {author.isViewer ? "You" : author.person.name}
        </span>
      )}
      {parts && (
        <MessageParts
          parts={parts}
          activities={activities}
          live={isStreamingMsg}
          showCursor={showCursor}
          onSubmitToolAnswers={onSubmitToolAnswers}
          onCancelToolQuestion={onCancelToolQuestion}
          onEnableCodeMode={onEnableCodeMode}
          onDeclineCodeMode={onDeclineCodeMode}
          guideActions={guideActions}
        />
      )}
      {/* Without parts, tool calls are a row of their own, above the answer
          - see ToolActivities. */}
      {!isUser && parts === undefined && activities.length > 0 && (
        <ToolActivities
          activities={activities}
          onSubmitAnswers={onSubmitToolAnswers}
          onCancel={onCancelToolQuestion}
          onEnableCodeMode={onEnableCodeMode}
          onDeclineCodeMode={onDeclineCodeMode}
          guideActions={guideActions}
        />
      )}
      {hasBubble &&
        (parts === undefined ||
          isError ||
          fileUrls.length > 0 ||
          !hasTextParts) && (
          <div
            className={cn(
              "min-w-0 overflow-hidden rounded-lg px-4 py-2.5 text-sm touch:text-base leading-relaxed",
              "[overflow-wrap:anywhere]",
              isUser
                ? "bg-bg-secondary text-fg-primary max-w-[80%]"
                : "bg-bg-tertiary text-fg-primary w-full max-w-full",
              isError && "border border-border-error-primary",
            )}
          >
            {isUser ? (
              <>
                {message.attachments && message.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {message.attachments.map((a) =>
                      a.mimeType?.startsWith("image/") && a.previewUrl ? (
                        <img
                          key={a.key}
                          src={a.previewUrl}
                          alt={a.name}
                          className="h-16 w-16 rounded object-cover"
                        />
                      ) : (
                        <div
                          key={a.key}
                          className="flex items-center gap-1 rounded border border-border-primary bg-bg-primary px-2 py-1 text-xs text-fg-secondary"
                        >
                          <FileText className="h-3 w-3 shrink-0" />
                          <span className="max-w-[120px] truncate">
                            {a.name}
                          </span>
                        </div>
                      ),
                    )}
                  </div>
                )}
                {fileUrls.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {fileUrls.map((url) => (
                      <img
                        key={url}
                        src={url}
                        alt="Session attachment"
                        className="max-h-48 rounded object-contain"
                      />
                    ))}
                  </div>
                )}
                {message.userDoc ? (
                  <ChatDocumentRenderer doc={message.userDoc} />
                ) : (
                  textContent && renderUserMessageText(textContent)
                )}
                {message.comments !== undefined &&
                  message.comments.length > 0 && (
                    <SentComments comments={message.comments} />
                  )}
              </>
            ) : (
              <div
                className={cn(
                  "prose prose-sm dark:prose-invert max-w-none",
                  "[&_pre]:overflow-x-auto [&_pre]:max-w-full",
                  "[&_code]:break-words",
                  "[&_table]:block [&_table]:overflow-x-auto [&_table]:max-w-full",
                  "[&_a]:break-all",
                )}
              >
                {fileUrls.length > 0 && (
                  <div className="not-prose mb-3 flex flex-wrap gap-2">
                    {fileUrls.map((url) => (
                      <img
                        key={url}
                        src={url}
                        alt="AI session image"
                        className="max-h-64 rounded border border-border-primary object-contain"
                      />
                    ))}
                  </div>
                )}
                {parts !== undefined ? (
                  // The text is in its parts, above.
                  !hasTextParts &&
                  !isStreamingMsg &&
                  !isError &&
                  fileUrls.length === 0 &&
                  !hasPendingQuestion && (
                    <p className="text-fg-secondary italic">Empty response</p>
                  )
                ) : textContent ? (
                  <ReactMarkdown
                    components={assistantMarkdownComponents}
                    remarkPlugins={assistantRemarkPlugins}
                  >
                    {textContent}
                  </ReactMarkdown>
                ) : isStreamingMsg ||
                  isError ||
                  fileUrls.length > 0 ||
                  hasPendingQuestion ? null : (
                  <p className="text-fg-secondary italic">Empty response</p>
                )}
                {showCursor && (parts === undefined || !hasTextParts) && (
                  <StreamingCursor />
                )}
              </div>
            )}

            {isError && (
              <div className="mt-2 flex items-center gap-2">
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-fg-error-primary">
                    {message.error ?? "Something went wrong"}
                  </p>
                  {message.errorAction && safeHref(message.errorAction.url) && (
                    <a
                      href={safeHref(message.errorAction.url)}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-xs text-fg-brand-primary underline"
                    >
                      {message.errorAction.label}
                    </a>
                  )}
                  {/*
                  A plain `<details>`: closed by default, so it costs nothing to
                  everyone who cannot act on it, and one click for whoever can.
                  No component needed, and it works with find-in-page once open.
                */}
                  {message.errorDetails && (
                    <details className="text-xs text-fg-secondary">
                      <summary className="cursor-pointer select-none">
                        Details
                      </summary>
                      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-bg-secondary p-2 font-mono text-[11px] text-fg-secondary">
                        {message.errorDetails}
                      </pre>
                    </details>
                  )}
                </div>
                {!(creditsOut && message.errorCode === "credits_exhausted") && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onRetry(message.id)}
                    aria-label="Retry"
                    className="h-6 w-6"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-fg-error-primary" />
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      {parts === undefined && isStreamingMsg && message.thinking?.trim() && (
        <LiveThinking text={message.thinking} />
      )}
      {turnStats && (
        <TurnStatsLine
          className="px-1"
          stats={turnStats}
          phase={turnPhaseOf({
            status: message.status,
            stopped: turnStats.stopped,
            waitingOnUser: waitingOnPerson,
            hasRunningTool,
            hasText: textContent.length > 0,
          })}
        />
      )}
      {footer}
    </div>
  );
}

/**
 * An assistant message's parts, in the order they happened: text, the tools
 * it ran, its thinking (see `aiMessageParts.ts`). A run of tool calls is one
 * group, which collapses in place as the rows above the answer always did.
 */
function MessageParts({
  parts,
  activities,
  live,
  showCursor,
  onSubmitToolAnswers,
  onCancelToolQuestion,
  onEnableCodeMode,
  onDeclineCodeMode,
  guideActions,
}: {
  parts: MessagePart[];
  activities: ToolActivity[];
  /** The message is still being written: its last part may be growing. */
  live: boolean;
  showCursor: boolean;
  onSubmitToolAnswers: (
    toolCallId: string,
    answers: AskUserQuestionAnswer[],
  ) => void;
  onCancelToolQuestion: (toolCallId: string) => void;
  onEnableCodeMode?: (toolCallId: string) => void;
  onDeclineCodeMode?: (toolCallId: string) => void;
  guideActions?: GuideCardActions;
}) {
  const byId = new Map(activities.map((a) => [a.toolCallId, a]));
  return (
    <>
      {parts.map((part, index) => {
        const last = index === parts.length - 1;
        switch (part.kind) {
          case "text":
            return (
              <div
                key={index}
                className={cn(
                  "min-w-0 overflow-hidden rounded-lg px-4 py-2.5 text-sm touch:text-base leading-relaxed",
                  "[overflow-wrap:anywhere]",
                  "bg-bg-tertiary text-fg-primary w-full max-w-full",
                )}
              >
                <div
                  className={cn(
                    "prose prose-sm dark:prose-invert max-w-none",
                    "[&_pre]:overflow-x-auto [&_pre]:max-w-full",
                    "[&_code]:break-words",
                    "[&_table]:block [&_table]:overflow-x-auto [&_table]:max-w-full",
                    "[&_a]:break-all",
                  )}
                >
                  <ReactMarkdown
                    components={assistantMarkdownComponents}
                    remarkPlugins={assistantRemarkPlugins}
                  >
                    {part.text}
                  </ReactMarkdown>
                  {showCursor && last && <StreamingCursor />}
                </div>
              </div>
            );
          case "thinking":
            return (
              <ThinkingPart key={index} text={part.text} live={live && last} />
            );
          case "tools": {
            const shown = part.toolCallIds.flatMap((id) => {
              const activity = byId.get(id);
              return activity ? [activity] : [];
            });
            if (shown.length === 0) return null;
            return (
              <ToolActivities
                key={index}
                activities={shown}
                onSubmitAnswers={onSubmitToolAnswers}
                onCancel={onCancelToolQuestion}
                onEnableCodeMode={onEnableCodeMode}
                onDeclineCodeMode={onDeclineCodeMode}
                guideActions={guideActions}
              />
            );
          }
        }
      })}
    </>
  );
}

/**
 * The model's thinking, where it thought it. While it is the newest thing in
 * a reply on its way, it is open and streams (`LiveThinking`), as reasoning
 * models' clients show it. Once the model says or does something else it
 * closes, as theirs do, to the thought itself on one quiet line, cut off
 * where the line ends. A click opens it to all of it, in place.
 *
 * No chevron and no "Thought" label: the text says what it is, and the "…"
 * at the end of the line is what says there is more. A thought short enough
 * to fit has nothing more, so it is not a button at all (`useIsCutOff`).
 */
function ThinkingPart({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  // Shown in full while it streams, as when opened: measured once it closes.
  const [lineRef, cutOff] = useIsCutOff(open || live, text);
  if (!text.trim()) return null;
  if (live) {
    return <LiveThinking text={text} />;
  }
  const line = (
    <span
      ref={lineRef}
      className={cn("block", open ? "whitespace-pre-wrap" : "truncate")}
    >
      {text.trim()}
    </span>
  );
  const className =
    "block w-full min-w-0 px-1 text-left text-xs touch:text-sm italic leading-relaxed text-fg-tertiary";
  if (!cutOff && !open) {
    return (
      <div className={className} data-testid="ai-thought">
        {line}
      </div>
    );
  }
  return (
    <button
      type="button"
      data-testid="ai-thought"
      onClick={() => setOpen((prev) => !prev)}
      aria-expanded={open}
      className={cn(
        className,
        "cursor-pointer hover:text-fg-secondary transition-colors",
      )}
    >
      {line}
    </button>
  );
}

/**
 * Thinking as it streams: all of it, open, in the same quiet italics it
 * closes to. Held to five lines with the newest at the bottom, so a long
 * thought shows that work is going on without pushing the reply down the
 * panel; the top fades once there is more above than fits.
 */
function LiveThinking({ text }: { text: string }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLParagraphElement | null>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    const inner = textRef.current;
    if (!box || !inner) return;
    setOverflows(inner.offsetHeight > box.clientHeight);
  }, [text]);
  return (
    <div
      ref={boxRef}
      data-testid="ai-thinking"
      aria-hidden
      className={cn(
        "flex max-h-[8.125em] flex-col justify-end overflow-hidden px-1",
        "text-xs touch:text-sm italic leading-relaxed text-fg-tertiary",
        overflows &&
          "[mask-image:linear-gradient(to_bottom,transparent,black_2em)]",
      )}
    >
      <p ref={textRef} className="whitespace-pre-wrap">
        {text.trim()}
      </p>
    </div>
  );
}

/**
 * Whether a one-line element is cut off: its text is wider than the line.
 * Measured, so it follows the width of the chat as the panel is resized. Not
 * measured while `shownInFull` (opened, or still streaming), when there is no
 * line to measure; it is measured the moment that ends. That has to be the
 * trigger: a thought that stops streaming keeps its text, so `text` alone
 * would never say a line had appeared.
 */
function useIsCutOff(
  shownInFull: boolean,
  text: string,
): [RefObject<HTMLSpanElement | null>, boolean] {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [cutOff, setCutOff] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || shownInFull) return;
    const measure = () => setCutOff(el.scrollWidth > el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [shownInFull, text, cutOff]);
  return [ref, cutOff];
}

/**
 * Under a message sent into the running turn, until the assistant has it:
 * that it is on its way, and cannot be taken back.
 */
function SteerNote({ steer }: { steer: Steer<QueuedMessage> }) {
  return (
    <span
      data-steer-state={steer.state}
      className="flex items-center gap-1 px-1 text-xs text-fg-secondary"
    >
      <Clock className="h-3 w-3 shrink-0" />
      {steer.state === "accepted"
        ? "Sent; the assistant will read it at its next step. It can no longer be edited."
        : "Sent; the assistant will read it at its next step."}
    </span>
  );
}

/**
 * Messages sent into the running turn of a chat the person has since left,
 * which that turn ended without reading. Nothing sends them anywhere: they
 * wait here, to be taken back to edit and send in this chat, or removed.
 */
function StrandedSteers({
  steers,
  canEdit,
  onEdit,
  onRemove,
}: {
  steers: Steer<QueuedMessage>[];
  /** Edit puts it back into the composer: only into an empty one. */
  canEdit: boolean;
  onEdit: (steerId: string) => void;
  onRemove: (steerId: string) => void;
}) {
  return (
    <section
      aria-label="Not read in the chat you left"
      className="mb-2 rounded-md border border-border-primary bg-bg-secondary text-xs touch:text-sm"
    >
      <div className="flex items-center gap-2 px-2 pt-1.5 text-fg-secondary">
        <AlertTriangle className="h-3 w-3 shrink-0 text-fg-error-primary" />
        <span className="min-w-0 flex-1">
          {steers.length === 1
            ? "Sent to the chat you left, whose answer ended before reading it. It was not sent anywhere else."
            : `${steers.length} sent to a chat you left, whose answer ended before reading them. They were not sent anywhere else.`}
        </span>
      </div>
      <ol className="flex flex-col py-1">
        {steers.map((steer) => (
          <li
            key={steer.steerId}
            data-steer-state="stranded"
            className="flex items-center gap-1.5 px-2 py-0.5"
          >
            <span className="min-w-0 flex-1 truncate text-fg-primary">
              {truncate(steer.message.displayText, 120)}
            </span>
            <button
              type="button"
              onClick={() => onEdit(steer.steerId)}
              disabled={!canEdit}
              title={
                canEdit
                  ? "Take it back to edit and send here"
                  : "Send or clear what you are writing first"
              }
              className="shrink-0 rounded px-1 text-fg-secondary hover:bg-bg-primary hover:text-fg-primary disabled:text-fg-disabled"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => onRemove(steer.steerId)}
              aria-label="Remove"
              title="Remove"
              className="shrink-0 rounded p-0.5 text-fg-secondary hover:bg-bg-primary hover:text-fg-primary"
            >
              <X className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * A message that is over, without what only a running one shows: the model's
 * thinking, and the rows of calls it was still writing, which never came.
 */
function withoutUnfinished(message: ChatMessage): ChatMessage {
  const { thinking: _thought, ...rest } = message;
  const unwritten = (rest.toolActivities ?? []).filter((t) => t.writing);
  if (unwritten.length === 0) return rest;
  return {
    ...rest,
    toolActivities: (rest.toolActivities ?? []).filter((t) => !t.writing),
    ...(rest.parts
      ? {
          parts: unwritten.reduce(
            (parts, t) => withoutToolCall(parts, t.toolCallId),
            rest.parts,
          ),
        }
      : {}),
  };
}

/**
 * Pause the turn's clock while a question or code-mode card is open, and
 * resume it once the card is answered — applied after every change to a
 * message's tools, so no caller has to track the transition itself.
 */
function withPauseSynced(message: ChatMessage, now: number): ChatMessage {
  if (!message.turnStats) return message;
  return {
    ...message,
    turnStats: syncPause(
      message.turnStats,
      (message.toolActivities ?? []).some(isWaitingOnPerson),
      now,
    ),
  };
}

/**
 * What the Studio sent the assistant for its background checks: a notice in
 * the transcript, not a message in the person's name. The findings are for
 * the assistant, so they are folded away.
 */
function ChecksNotice({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const findings = stripChecksMessage(text);
  return (
    <div className="flex flex-col items-center gap-1 px-1">
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full border border-border-primary bg-bg-secondary px-2.5 py-1 text-xs touch:text-sm text-fg-secondary hover:text-fg-primary"
      >
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
        The checks found problems, and sent them to the assistant
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <pre className="max-h-64 w-full overflow-auto whitespace-pre-wrap rounded-md border border-border-primary bg-bg-secondary p-2 text-xs text-fg-secondary">
          {findings}
        </pre>
      )}
    </div>
  );
}

function StreamingCursor() {
  return (
    <span className="inline-flex items-center gap-0.5 ml-1 align-middle">
      <span className="h-1.5 w-1.5 rounded-full bg-fg-secondary animate-pulse" />
      <span
        className="h-1.5 w-1.5 rounded-full bg-fg-secondary animate-pulse"
        style={{ animationDelay: "150ms" }}
      />
      <span
        className="h-1.5 w-1.5 rounded-full bg-fg-secondary animate-pulse"
        style={{ animationDelay: "300ms" }}
      />
    </span>
  );
}
