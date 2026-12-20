import type { AIChatHandle, ChatMessage } from "../components/AIChat";
import type { ToolActivity } from "../components/AIChatToolActivities";
import type { ProposalParticipant } from "../components/proposals/types";
import type { AIMessagesResponse } from "../components/ValProvider";
import type { AIMessageContentBlock, AIWatchedMessage } from "./useAIWebSocket";
import { AskUserQuestionArgs, AskUserQuestionResult } from "./askUserQuestion";
import { isChecksContent, withoutRideAlong } from "../proposals/checksMessage";
import {
  withoutComments,
  type AssistantComment,
} from "../components/comments/assistantComments";

/**
 * Reading a proposal's chat that others write in too (valbuild/home
 * `docs/technical/proposals.md`, "Chats in a proposal"). The content server
 * sends `useAI` every turn of the open chat as it is written
 * (`applyWatchedEvent`); one that does not is read again every few seconds
 * instead (`runningAsker`, `someoneElseAdded`).
 */

type ServerMessage = AIMessagesResponse["messages"][number];

/** Who asked the last, unanswered question, when it is not the viewer. */
export function runningAsker(
  messages: ServerMessage[],
  viewerId: string | null,
): string | null {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user" || !last.authorId) return null;
  return last.authorId === viewerId ? null : last.authorId;
}

/**
 * Whether the server has messages someone else caused: a question they asked,
 * or the answer to one. Only then is the chat shown again; this tab's own
 * question and its answer are on screen already.
 */
export function someoneElseAdded(
  before: ServerMessage[],
  after: ServerMessage[],
  viewerId: string | null,
): boolean {
  if (after.length < before.length) return true;
  let asker: string | null | undefined = undefined;
  for (let i = 0; i < after.length; i++) {
    const m = after[i];
    if (m.role === "user") asker = m.authorId ?? null;
    if (i < before.length) continue;
    if (m.role === "user" || m.role === "assistant") {
      if (asker !== viewerId) return true;
    }
  }
  return false;
}

/** What a watched turn is shown in, and where it has got to. */
export type WatchedChat = {
  chat: Pick<
    AIChatHandle,
    | "appendMessage"
    | "startAssistantMessage"
    | "appendAssistantChunk"
    | "completeAssistantMessage"
    | "errorAssistantMessage"
    | "addToolCall"
    | "completeToolCall"
    | "errorToolCall"
    | "showSteer"
  > | null;
  /** The watched turn whose answer is on screen as it streams. */
  activeId: { current: string | null };
  /** Watched turns whose question was seen asked, not joined midway. */
  started: Set<string>;
  /**
   * Who asked each watched turn that was seen asked: a message they steer
   * into it is theirs too.
   */
  askers: Map<string, ProposalParticipant>;
  participantOf: (id: string) => ProposalParticipant;
  setTurnBy: (by: ProposalParticipant | null) => void;
  /**
   * The turn is over: read the chat again, to learn who is in it, and to show
   * it whole when the turn was joined midway (its question never shown, its
   * answer only from where it was when the watch began).
   */
  turnEnded: (joinedMidway: boolean) => void;
  /**
   * The chat was named (`ai_session_named`): by the server, running
   * `set_session_name` for whoever asked. The chat list shows the name.
   */
  sessionNamed?: (sessionId: string, name: string) => void;
};

/**
 * Show a turn someone else asked in the open chat as it is written: their
 * question, then the answer streaming in. Tool calls are never relayed (they
 * ask the asker's Studio to act), so a watched answer is its text alone.
 */
export function applyWatchedEvent(
  event: AIWatchedMessage["event"],
  watched: WatchedChat,
): void {
  const { chat, activeId } = watched;
  /** Start the answer the first time the turn says anything. */
  const openAnswer = (id: string): boolean => {
    if (!chat || activeId.current === id) return false;
    activeId.current = id;
    chat.startAssistantMessage(id);
    return true;
  };
  if (event.type === "ai_turn_started") {
    watched.started.add(event.id);
    const author = watched.participantOf(event.authorId);
    watched.askers.set(event.id, author);
    const question = watchedQuestion(event.message);
    chat?.appendMessage({
      id: `watched-${event.id}`,
      role: "user",
      content: question.content,
      status: "complete",
      author,
      ...(question.comments.length > 0 ? { comments: question.comments } : {}),
    });
    watched.setTurnBy(author);
  } else if (event.type === "ai_streaming") {
    openAnswer(event.id);
    chat?.appendAssistantChunk(event.id, event.chunk);
  } else if (event.type === "ai_response") {
    if (openAnswer(event.id)) {
      chat?.appendAssistantChunk(event.id, event.response);
    }
    chat?.completeAssistantMessage(event.id, {
      outputTokens: event.metadata?.outputTokens,
    });
  } else if (event.type === "ai_cancelled") {
    if (openAnswer(event.id)) {
      chat?.appendAssistantChunk(
        event.id,
        event.partialResponse || "Stopped.",
        { fromModel: false },
      );
    }
    chat?.completeAssistantMessage(event.id, { stopped: true });
  } else if (event.type === "ai_tool_activity") {
    // A row that shows the tool ran, never a card to answer: a question the
    // AI asks is the asker's to answer, so it is a plain row here too.
    if (event.status === "pending") {
      openAnswer(event.id);
      chat?.addToolCall(event.id, event.toolCallId, event.name);
    } else if (event.status === "complete") {
      chat?.completeToolCall(event.id, event.toolCallId);
    } else {
      chat?.errorToolCall(event.id, event.toolCallId);
    }
  } else if (event.type === "ai_error") {
    openAnswer(event.id);
    chat?.errorAssistantMessage(event.id, event.message, event.code);
  } else if (event.type === "ai_steer_status") {
    // The asker sent a message into their running turn, and the agent has
    // it: shown where the turn has got to. A server that does not say what
    // it was leaves the turn to be read again whole when it ends, which
    // puts it where it was delivered.
    if (event.status !== "delivered") return;
    if (event.message === undefined || !chat) {
      watched.started.delete(event.id);
      return;
    }
    const author = watched.askers.get(event.id);
    const steered = watchedQuestion(event.message);
    chat.showSteer(event.steerId, {
      id: event.steerId,
      role: "user",
      content: steered.content,
      status: "complete",
      ...(author ? { author } : {}),
      ...(steered.comments.length > 0 ? { comments: steered.comments } : {}),
    });
  } else if (event.type === "ai_session_named") {
    watched.sessionNamed?.(event.sessionId, event.name);
  } else if (event.type === "ai_turn_ended") {
    if (activeId.current === event.id) activeId.current = null;
    watched.askers.delete(event.id);
    const joinedMidway = !watched.started.delete(event.id);
    watched.setTurnBy(null);
    watched.turnEnded(joinedMidway);
  } else {
    const _exhaustiveCheck: never = event;
    return _exhaustiveCheck;
  }
}

/**
 * Someone else's question, as they sent it, for the transcript: its text,
 * without the image keys appended for the model (`[Attached images …]`).
 */
export function watchedQuestionText(
  message: string | AIMessageContentBlock[],
): string {
  return watchedQuestion(message).content;
}

/**
 * A question someone else asked, as the person watching sees it: its text,
 * and its comments for the assistant shown as comments rather than as the
 * block they travel in (as `toChatMessages` does for the transcript).
 */
export function watchedQuestion(message: string | AIMessageContentBlock[]): {
  content: string;
  comments: AssistantComment[];
} {
  const { content: rest, comments } = withoutComments(message);
  const text =
    typeof rest === "string"
      ? rest
      : rest
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join("\n\n");
  const attached = text.indexOf("\n\n[Attached images");
  return {
    content: attached === -1 ? text : text.slice(0, attached),
    comments,
  };
}

/**
 * A turn's tool calls as the content server kept them, as the rows the answer
 * showed: how each went, and for a question what was asked and answered. A
 * question whose card cannot be drawn from what was kept is a plain row.
 */
export function storedToolActivities(
  calls: NonNullable<ServerMessage["toolCalls"]>,
): ToolActivity[] {
  return calls.map((call): ToolActivity => {
    const activity: ToolActivity = {
      toolCallId: call.toolCallId,
      name: call.name,
      status: call.isError ? "error" : "complete",
    };
    if (call.name !== "ask_user_question") return activity;
    const asked = AskUserQuestionArgs.safeParse({ questions: call.questions });
    if (!asked.success) return activity;
    const answered = AskUserQuestionResult.safeParse({
      answers: call.answers,
    });
    return {
      ...activity,
      questions: asked.data.questions,
      ...(answered.success
        ? { answers: answered.data.answers }
        : // Declined, or the turn ended first: settled, and not answerable.
          { cancelled: true }),
    };
  });
}

/**
 * A chat as the server stores it, for the transcript. A tool call goes on
 * the assistant message after the user message that carries it: the
 * question's on the first part of its answer, and a steered message's -- the
 * calls made after it was delivered -- on the part after the steer.
 */
export function toChatMessages(
  sessionId: string,
  messages: ServerMessage[],
  participantOf: (id: string) => ProposalParticipant,
): ChatMessage[] {
  const chat: ChatMessage[] = [];
  /** The tools the last question's turn called: they go on its answer. */
  let toolActivities: ToolActivity[] = [];
  for (const m of messages) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    // Numbered among the messages shown, as they always were.
    const id = `history-${sessionId}-${chat.length}`;
    if (m.role === "user") {
      // A steer read before the assistant had written anything: the server
      // stores no answer part above it, but the tools run before it are
      // still the turn's. They go on an empty part of their own, as the
      // chat showed them while the turn ran.
      if (toolActivities.length > 0) {
        chat.push({
          id,
          role: "assistant",
          content: "",
          status: "complete",
          toolActivities,
        });
      }
      toolActivities = m.toolCalls ? storedToolActivities(m.toolCalls) : [];
      const userId = `history-${sessionId}-${chat.length}`;
      chat.push({
        id: userId,
        role: "user",
        ...sharedUserContent(m.content),
        status: "complete",
        // The Studio's message for its background checks, as it was shown.
        ...(isChecksContent(m.content)
          ? { fromChecks: true }
          : m.authorId
            ? { author: participantOf(m.authorId) }
            : {}),
      });
      continue;
    }
    chat.push({
      id,
      role: "assistant",
      content: m.content,
      status: "complete",
      ...(toolActivities.length > 0 ? { toolActivities } : {}),
    });
    toolActivities = [];
  }
  return chat;
}

/** A person's message as the chat shows it: no ride-along, comments apart. */
function sharedUserContent<B extends { type: string; text?: string }>(
  content: string | B[],
): { content: string | B[]; comments?: AssistantComment[] } {
  const { content: text, comments } = withoutComments(
    withoutRideAlong(content),
  );
  return comments.length > 0 ? { content: text, comments } : { content: text };
}
