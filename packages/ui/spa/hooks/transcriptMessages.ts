import { withoutComments } from "../components/comments/assistantComments";
import { z } from "zod";
import type { ChatMessage } from "../components/AIChat";
import type { ToolActivity } from "../components/AIChatToolActivities";
import type { CodeModeRequest } from "../components/CodeModeRequestCard";
import type { ProposalParticipant } from "../components/proposals/types";
import {
  ShowGuideArgs,
  guideTourSteps,
  type GuideRequest,
} from "../components/shell/assistantGuide";
import {
  type MessagePart,
  withText,
  withThinking,
  withToolCall,
} from "../components/aiMessageParts";
import { toolCallDetailOfArguments } from "../components/aiToolCallWriting";
import type { TurnStats } from "../components/aiTurnStats";
import {
  AITranscriptEntry as AITranscriptEntryShape,
  type AITranscriptEntry,
} from "@valbuild/shared/internal";
import { AskUserQuestionArgs, AskUserQuestionResult } from "./askUserQuestion";
import { isChecksContent, withoutRideAlong } from "../proposals/checksMessage";
import type { AIMessagesResponse } from "../components/ValProvider";
import { toChatMessages } from "./sharedChat";
import { offerOfResult, offersInTranscript } from "./assistantOffers";

/**
 * A chat as the content service's transcript has it (`GET
 * .../ai/sessions/:id/transcript`, valbuild/home `ai/transcript.ts`), as the
 * messages the chat showed while it happened: each question, and each
 * answer's text, thinking and tool calls in the order they came, with each
 * call's status, what it was about, and its card as it was left.
 *
 * Built with the same steps the live chat takes for the same events
 * (`aiMessageParts.ts`), which is what makes a reloaded chat read as it did.
 * The only thing the transcript cannot give back is what was never kept: an
 * error's message (the turn shows how far it got), and the timer of a turn
 * that is still running, which is the live turn's to show.
 */
export function transcriptToChatMessages(
  sessionId: string,
  entries: readonly AITranscriptEntry[],
  participantOf: (id: string) => ProposalParticipant,
  /**
   * The chat's last turn is running, and this Studio has it: its answer is
   * named `id` (its prompt's, which the live events carry) and is still
   * being written, ending in what is streaming of the step in flight.
   */
  running?: { id?: string; streaming: { text: string; thinking: string } },
): ChatMessage[] {
  const chat: ChatMessage[] = [];
  /** The answer being read: the turn's, or its part after a steer. */
  // In an object, not a `let`: the helpers below change it, which a
  // narrowed `let` would not see.
  const reading: { answer: Answer | null } = { answer: null };
  /** The answer's id: every part of one turn's answer shares its base. */
  let answerId = "";
  const nextId = () => `history-${sessionId}-${chat.length}`;

  const ensureAnswer = () => {
    if (reading.answer === null) {
      reading.answer = {
        id: answerId === "" ? nextId() : answerId,
        content: "",
        parts: [],
        activities: [],
        args: new Map(),
      };
      answerId = reading.answer.id;
    }
    return reading.answer;
  };

  const pushAnswer = (extra: Partial<ChatMessage>) => {
    if (reading.answer === null) return;
    chat.push({
      id: reading.answer.id,
      role: "assistant",
      content: reading.answer.content,
      parts: reading.answer.parts,
      status: "complete",
      ...(reading.answer.activities.length > 0
        ? { toolActivities: reading.answer.activities }
        : {}),
      ...extra,
    });
    reading.answer = null;
  };

  const update = (
    toolCallId: string,
    change: (activity: ToolActivity) => ToolActivity,
  ) => {
    if (reading.answer === null) return;
    reading.answer.activities = reading.answer.activities.map((a) =>
      a.toolCallId === toolCallId ? change(a) : a,
    );
  };

  for (const entry of entries) {
    switch (entry.kind) {
      case "user": {
        // The comments it carried are shown under it, not as their tags.
        const { content, comments } = withoutComments<QuestionBlock>(
          withoutRideAlong<QuestionBlock>(entry.content),
        );
        const withComments = comments.length > 0 ? { comments } : {};
        const author =
          isChecksContent(entry.content) || entry.authorId === null
            ? {}
            : { author: participantOf(entry.authorId) };
        if (entry.from === "steer") {
          // Delivered into the running turn: the answer so far is the part
          // above it, and the answer goes on below, as the live chat split
          // it (`placeDelivered`).
          const before: Answer | null = reading.answer;
          if (before !== null) {
            const base = answerId;
            reading.answer = { ...before, id: `${base}~before~${entry.seq}` };
            pushAnswer({ segmentOf: base });
          }
          chat.push({
            id: nextId(),
            role: "user",
            content,
            status: "complete",
            steered: true,
            ...withComments,
            ...author,
          });
          continue;
        }
        pushAnswer({});
        answerId = "";
        chat.push({
          id: nextId(),
          role: "user",
          content,
          status: "complete",
          ...withComments,
          ...(isChecksContent(entry.content) ? { fromChecks: true } : author),
        });
        continue;
      }
      case "thinking": {
        const a = ensureAnswer();
        a.parts = withThinking(a.parts, entry.text);
        continue;
      }
      case "text": {
        const a = ensureAnswer();
        a.content += entry.text;
        a.parts = withText(a.parts, entry.text);
        continue;
      }
      case "tool_call": {
        const a = ensureAnswer();
        a.parts = withToolCall(a.parts, entry.toolCallId);
        a.args.set(entry.toolCallId, entry.arguments);
        a.activities = [...a.activities, toolActivityOf(entry)];
        continue;
      }
      case "tool_result": {
        const args = reading.answer?.args.get(entry.toolCallId);
        update(entry.toolCallId, (activity) =>
          answeredActivity(activity, args, entry),
        );
        continue;
      }
      case "turn_ended": {
        if (reading.answer === null && entry.reason === "cancelled") {
          // Stopped before it said anything: the live chat says so.
          const a = ensureAnswer();
          a.content = "Stopped.";
          a.parts = withText(a.parts, "Stopped.");
        }
        // A call the turn ended without an answer to was not answered, and
        // never will be now: no spinner, and no card to press.
        if (reading.answer !== null) {
          reading.answer.activities =
            reading.answer.activities.map(unansweredAtEnd);
        }
        const turnStats = turnStatsOf(entry);
        pushAnswer(turnStats ? { turnStats } : {});
        answerId = "";
        continue;
      }
    }
  }
  if (running !== undefined) {
    const a = ensureAnswer();
    if (running.id !== undefined) a.id = running.id;
    a.parts = withThinking(a.parts, running.streaming.thinking);
    a.content += running.streaming.text;
    a.parts = withText(a.parts, running.streaming.text);
    pushAnswer({ status: "streaming" });
    return chat;
  }
  // A turn still running, that this Studio does not have: what it has done
  // so far.
  pushAnswer({});
  return chat;
}

/** A transcript entry not in the chat's log yet, so with no `seq`. */
export type UnwrittenEntry = AITranscriptEntry extends infer E
  ? E extends AITranscriptEntry
    ? Omit<E, "seq">
    : never
  : never;

/**
 * A running turn this Studio re-attached to, as `ai_turn_snapshot` has it:
 * where the chat's log stops for it (`afterSeq`), what of it is not in the
 * log yet, and what is streaming of the step in flight.
 */
export type TurnSnapshot = {
  /** The turn's prompt id, which its live events carry. */
  id?: string;
  turnId: string;
  afterSeq: number | null;
  entries: UnwrittenEntry[];
  streaming: { text: string; thinking: string };
};

/**
 * A snapshot's entries, read one by one: one this version cannot read is left
 * out, and the rest are drawn.
 */
export function snapshotEntries(raw: readonly unknown[]): UnwrittenEntry[] {
  return raw.flatMap((entry): UnwrittenEntry[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const parsed = AITranscriptEntryShape.safeParse({ ...entry, seq: 0 });
    if (!parsed.success) return [];
    const { seq: _seq, ...unwritten } = parsed.data;
    return [unwritten];
  });
}

/** A question's content blocks: text, and images by link. */
type QuestionBlock = Exclude<
  Extract<AITranscriptEntry, { kind: "user" }>["content"],
  string
>[number];

/** An answer being read back. */
type Answer = {
  id: string;
  content: string;
  parts: MessagePart[];
  activities: ToolActivity[];
  /** Arguments by call, to read the card from with its result. */
  args: Map<string, unknown>;
};

/** A call as its row first showed it: running, and what it is about. */
function toolActivityOf(
  entry: Extract<AITranscriptEntry, { kind: "tool_call" }>,
): ToolActivity {
  const detail = toolCallDetailOfArguments(entry.arguments);
  const activity: ToolActivity = {
    toolCallId: entry.toolCallId,
    name: entry.name,
    status: "pending",
    ...(detail !== undefined ? { detail } : {}),
  };
  if (entry.name === "ask_user_question") {
    const asked = AskUserQuestionArgs.safeParse(entry.arguments);
    if (asked.success) return { ...activity, questions: asked.data.questions };
  }
  return activity;
}

/**
 * What a `request_code_mode` card was left at, as the Studio reported it in
 * the call's result (`codeModeCard`, written by `useAI`'s
 * `answerCodeModeRequest`).
 */
export const CodeModeCardResult = z.object({
  codeModeCard: z.object({
    state: z.enum(["asking", "turning-on", "on", "declined", "handed-over"]),
    where: z.union([
      z.object({ kind: z.literal("proposal"), displayName: z.string() }),
      z.object({
        kind: z.literal("site"),
        siteCode: z.boolean().optional(),
      }),
    ]),
  }),
});

const GuideResult = z.object({
  status: z.enum(["offered", "showing", "declined", "finished", "stopped"]),
  stepsTotal: z.number().optional(),
  stepsReached: z.number().optional(),
  steps: z
    .array(z.enum(["did-it", "done-for-them", "skipped", "read"]))
    .optional()
    .catch(undefined),
  backToChat: z.boolean().optional(),
});

function parsedOutput(output: string): unknown {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
}

/** The longest a failed call's message is kept for its row. */
const TOOL_ERROR_MAX = 500;

/**
 * What a failed tool call said went wrong, in its own words: its answer's
 * `error`, or the answer itself when it is only text. For the row, where it
 * is shown quietly (`ToolCallGroup`) -- never as the person's error.
 */
export function toolErrorText(result: unknown): string | undefined {
  const text =
    typeof result === "string"
      ? result
      : typeof result === "object" && result !== null && "error" in result
        ? typeof result.error === "string"
          ? result.error
          : undefined
        : undefined;
  const trimmed = text?.trim();
  if (!trimmed) return undefined;
  return trimmed.length > TOOL_ERROR_MAX
    ? `${trimmed.slice(0, TOOL_ERROR_MAX - 1)}…`
    : trimmed;
}

/** A call's row once its result is in: how it went, and its card. */
function answeredActivity(
  activity: ToolActivity,
  args: unknown,
  result: Extract<AITranscriptEntry, { kind: "tool_result" }>,
): ToolActivity {
  const output = parsedOutput(result.output);
  const error = result.isError
    ? toolErrorText(output === undefined ? result.output : output)
    : undefined;
  const done: ToolActivity = {
    ...activity,
    status: result.isError ? "error" : "complete",
    ...(error !== undefined ? { error } : {}),
  };
  switch (activity.name) {
    case "ask_user_question": {
      if (done.questions === undefined) return done;
      const answered = AskUserQuestionResult.safeParse(output);
      return answered.success
        ? { ...done, answers: answered.data.answers }
        : // Declined, or the turn ended first: settled, not answerable.
          { ...done, cancelled: true };
    }
    case "request_code_mode": {
      const card = CodeModeCardResult.safeParse(output);
      if (!card.success) return done;
      const reason = z.object({ reason: z.string() }).safeParse(args);
      const request: CodeModeRequest = {
        reason: reason.success
          ? reason.data.reason
          : "The assistant needs to change the code for this.",
        where: card.data.codeModeCard.where,
        state: card.data.codeModeCard.state,
      };
      // Answered, so done, whatever the answer was. Studios before the
      // answers were all made done sent "Not now" and the site's press as
      // failed; it was the person's answer, not the tool failing.
      const { error: _failedAsAnswered, ...answered } = done;
      return { ...answered, status: "complete", codeModeRequest: request };
    }
    case "show_guide": {
      const guide = guideOf(args, output);
      return guide ? { ...done, guideRequest: guide } : done;
    }
    case "start_tour":
    case "offer_sketchpad": {
      // An offer answered: the card says which. A tour started on request
      // was no offer, and stays a row.
      const offer = result.isError
        ? null
        : offerOfResult(activity.name, output);
      return offer ? { ...done, offer } : done;
    }
    default:
      return done;
  }
}

/** A `show_guide` card as it was left, from its arguments and its result. */
function guideOf(args: unknown, output: unknown): GuideRequest | null {
  const asked = ShowGuideArgs.safeParse(args);
  const result = GuideResult.safeParse(output);
  if (!asked.success || !result.success) return null;
  const built = guideTourSteps(asked.data);
  const stepCount =
    result.data.stepsTotal ?? ("steps" in built ? built.steps.length : 0);
  const base = {
    title: asked.data.title,
    ...(asked.data.why !== undefined ? { why: asked.data.why } : {}),
    stepCount,
  };
  switch (result.data.status) {
    case "declined":
      return { ...base, state: { kind: "declined" } };
    case "finished":
    case "stopped": {
      return {
        ...base,
        state: {
          kind: "ended",
          outcome: {
            finished: result.data.status === "finished",
            reached: result.data.stepsReached ?? 0,
            steps: result.data.steps ?? [],
            ...(result.data.backToChat ? { backToChat: true } : {}),
          },
        },
      };
    }
    case "offered":
    case "showing":
      // Not answered while it was open: the tour is not running now.
      return null;
  }
}

/** A call still running when its turn ended: it never finished. */
function unansweredAtEnd(activity: ToolActivity): ToolActivity {
  if (activity.status !== "pending") return activity;
  if (activity.questions !== undefined) {
    return { ...activity, status: "complete", cancelled: true };
  }
  return { ...activity, status: "error" };
}

/**
 * The line under a finished reply, from what the turn's end kept: how long
 * it took and the model's output tokens, as the live chat settled it.
 */
function turnStatsOf(
  entry: Extract<AITranscriptEntry, { kind: "turn_ended" }>,
): TurnStats | undefined {
  if (entry.elapsedMs === null || entry.outputTokens === null) {
    return undefined;
  }
  return {
    startedAt: 0,
    endedAt: entry.elapsedMs,
    pausedMs: 0,
    pausedAt: null,
    streamedChars: 0,
    reportedOutputTokens: entry.outputTokens,
    reportedIsExact: true,
    stopped: entry.reason === "cancelled",
  };
}

/**
 * A chat's log with its running turn as `snapshot` has it: the log up to
 * `afterSeq`, then the snapshot. What the log has of the turn above it comes
 * as live events instead.
 */
export function withSnapshot(
  entries: readonly AITranscriptEntry[],
  snapshot: TurnSnapshot,
): AITranscriptEntry[] {
  const after = snapshot.afterSeq ?? 0;
  return [
    ...entries.filter(
      (entry) =>
        entry.turnId !== snapshot.turnId ||
        (snapshot.afterSeq !== null && entry.seq <= snapshot.afterSeq),
    ),
    ...snapshot.entries.map(
      (entry, i): AITranscriptEntry => ({ ...entry, seq: after + i + 1 }),
    ),
  ];
}

/**
 * What a chat opened again shows: its transcript when the content service
 * has the whole of it, and otherwise what `GET .../messages` has -- a chat
 * from before the transcript was kept, or a content service from before it
 * kept one -- drawn as it always was, its tools above its text.
 */
export function chatMessagesOf(
  sessionId: string,
  transcript: { complete: boolean; entries: AITranscriptEntry[] } | null,
  messages: AIMessagesResponse["messages"],
  participantOf: (id: string) => ProposalParticipant,
  /**
   * The chat's last turn is running and this Studio took it over: drawn from
   * the log up to `afterSeq`, then the snapshot. The turn's entries the log
   * has above `afterSeq` were written after the snapshot was taken, and come
   * as live events instead: drawn from here they would be drawn twice.
   */
  snapshot?: TurnSnapshot,
): ChatMessage[] {
  if (transcript !== null && transcript.complete) {
    if (snapshot === undefined) {
      return transcriptToChatMessages(
        sessionId,
        transcript.entries,
        participantOf,
      );
    }
    return transcriptToChatMessages(
      sessionId,
      withSnapshot(transcript.entries, snapshot),
      participantOf,
      {
        ...(snapshot.id !== undefined ? { id: snapshot.id } : {}),
        streaming: snapshot.streaming,
      },
    );
  }
  const shown = toChatMessages(sessionId, messages, participantOf);
  if (transcript === null) return shown;
  /*
   * A chat begun before its transcript was kept is drawn from its messages,
   * whose tool summaries do not say how an offer was answered. The part of
   * the transcript there is does, for the calls it has.
   */
  const offers = offersInTranscript(transcript.entries);
  if (offers.size === 0) return shown;
  return shown.map((message) =>
    message.toolActivities === undefined
      ? message
      : {
          ...message,
          toolActivities: message.toolActivities.map((activity) => {
            const offer = offers.get(activity.toolCallId);
            return offer === undefined ? activity : { ...activity, offer };
          }),
        },
  );
}
