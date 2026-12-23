import { Internal } from "@valbuild/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  AICreditsField,
  msUntilFreeAiDayTurns,
  type AICredits,
} from "../components/aiCreditsModel";
import {
  createThreadRequests,
  registerSetupWriter,
  registerThreadRequester,
  type AIGetThreadMessage,
  type SetupWriter,
  type ThreadRequester,
} from "./conversationThread";
import { ValClient } from "@valbuild/shared/internal";
import { registerTourRequester, type TourRequester } from "./tourSeen";
import { studioAITurnTrace, withTraceRequest } from "./aiTurnTrace";
import { randomUUID } from "../utils/randomUUID";
import {
  resolvePreferredModel,
  writePreferredModel,
} from "./aiModelPreference";

// --- Shared types (must match server-side definitions) ---

/**
 * The AI providers the content server has an implementation for.
 *
 * The one thing the server is authoritative about. Which models exist is this
 * client's business — see `VAL_AI_MODELS`.
 */
export const AIProviderId = z.enum(["openai", "anthropic"]);
export type AIProviderId = z.infer<typeof AIProviderId>;

/**
 * A model, as this client names it: a provider plus that provider's own model
 * id, which the server passes through to the SDK untouched.
 */
export const AIModel = z.object({
  provider: AIProviderId,
  model: z.string().min(1),
});
export type AIModel = z.infer<typeof AIModel>;

export type AIModelInfo = {
  ref: AIModel;
  /** What to call it in the UI. */
  label: string;
};

/**
 * The models the Studio offers when the content server cannot say which ones
 * the project's keys reach.
 *
 * Only a fallback: normally the providers report their own list and the
 * default is chosen from it by `pickDefaultModel`, so a newly released model
 * is picked up without a change here. This list is what is offered when that
 * listing failed or the server predates it.
 *
 * The first entry is also what an older content server -- one with a shared
 * OpenAI key and a single model, which does not report providers -- is asked
 * for, so it stays the model that server was built for.
 */
export const VAL_AI_MODELS: AIModelInfo[] = [
  {
    ref: { provider: "openai", model: "gpt-5.1" },
    label: "GPT-5.1",
  },
  {
    ref: { provider: "anthropic", model: "claude-sonnet-5-5" },
    label: "Claude Sonnet 5.5",
  },
  {
    ref: { provider: "anthropic", model: "claude-opus-5-5" },
    label: "Claude Opus 5.5",
  },
  {
    ref: { provider: "anthropic", model: "claude-haiku-5-5" },
    label: "Claude Haiku 5.5",
  },
];

/**
 * The first model in the catalog whose provider the server says is reachable.
 *
 * Null once the server has answered and none of them are — which with
 * bring-your-own-key means no key is configured for any provider we can drive,
 * and callers treat that as "AI is off" rather than as an error.
 */
export function pickAvailableModel(
  serverProviders: string[] | undefined,
): AIModel | null {
  if (serverProviders === undefined) {
    // An older content server does not report them, and had a shared OpenAI
    // key with one model — so the original default is the right guess.
    return VAL_AI_MODELS[0].ref;
  }
  const reachable = new Set(serverProviders);
  return (
    VAL_AI_MODELS.find((info) => reachable.has(info.ref.provider))?.ref ?? null
  );
}

/** The part of the `/ai/initialize` answer that says which models to offer. */
export type AIInitializeModels = {
  providers?: string[];
  models?: { provider: string; model: string; label: string }[];
  defaultModel?: { provider: string; model: string } | null;
};

/**
 * The picker's state, from what `/ai/initialize` says the keys reach.
 *
 * `defaultModel` is what a chat starts on before anyone picks: the content
 * server's choice, so it can change for every project without a Val upgrade,
 * or the catalog's when the server made none (an older one) or chose a model
 * that is not on offer. `selected` is the editor's remembered pick where it is
 * still offered, and the default otherwise.
 */
export function resolveModels(json: AIInitializeModels): {
  defaultModel: AIModel | null;
  offered: AIModelInfo[];
  selected: AIModel | null;
} {
  // What the providers actually offer, when the server could ask them. The
  // built-in catalog is the fallback, filtered to reachable providers, so an
  // older content server or a provider that would not answer still leaves a
  // usable picker rather than an empty one.
  const reported = toModelInfos(json.models);
  /*
   * Where the server listed models, only the providers it listed them for:
   * a key that decrypts but that its provider rejects is still in
   * `providers`, with no models, and the catalog's pick must not land on
   * it. `selected` was always one of the models on offer; the default now
   * is too.
   */
  const fallback = pickAvailableModel(
    reported.length > 0
      ? Array.from(new Set(reported.map((info) => info.ref.provider)))
      : json.providers,
  );
  const offered =
    reported.length > 0 ? reported : fallbackModels(json.providers, fallback);
  const refs = offered.map((info) => info.ref);
  const defaultModel =
    offeredModel(refs, json.defaultModel) ??
    offeredModel(refs, fallback) ??
    refs[0] ??
    fallback;
  return {
    defaultModel,
    offered,
    selected: resolvePreferredModel(refs, defaultModel),
  };
}

/**
 * The content server's default, if it is one of the models on offer.
 *
 * Checked against the list rather than trusted: a default the picker does not
 * show would start a chat on a model the editor cannot see or switch back to.
 */
function offeredModel(
  offered: AIModel[],
  serverDefault: { provider: string; model: string } | null | undefined,
): AIModel | null {
  if (!serverDefault) {
    return null;
  }
  return (
    offered.find(
      (entry) =>
        entry.provider === serverDefault.provider &&
        entry.model === serverDefault.model,
    ) ?? null
  );
}

/**
 * The server's model list, as `AIModelInfo`.
 *
 * Entries for a provider this version does not implement are dropped: the
 * content server may know a provider before the Studio does, and offering one
 * we cannot drive would be a picker entry that always fails.
 */
function toModelInfos(
  reported: { provider: string; model: string; label: string }[] | undefined,
): AIModelInfo[] {
  if (!reported) {
    return [];
  }
  return reported.flatMap((entry) => {
    const provider = AIProviderId.safeParse(entry.provider);
    if (!provider.success) {
      return [];
    }
    return [
      {
        ref: { provider: provider.data, model: entry.model },
        label: entry.label || entry.model,
      },
    ];
  });
}

/**
 * What to offer when the server reports no models of its own.
 *
 * With `providers` reported, the built-in catalog filtered to those providers:
 * every entry is one the server said it can reach.
 *
 * With `providers` absent — an older content server — only the fallback model.
 * Offering the whole catalog there would let someone pick a provider that
 * server may have no key or no implementation for, and `pickAvailableModel`
 * already treats a silent server as the original single-model default. One
 * entry also means the picker hides itself, which is the honest UI for "there
 * is no choice to make".
 */
function fallbackModels(
  serverProviders: string[] | undefined,
  fallback: AIModel | null,
): AIModelInfo[] {
  if (serverProviders === undefined) {
    const known = fallback
      ? VAL_AI_MODELS.find(
          (info) =>
            info.ref.provider === fallback.provider &&
            info.ref.model === fallback.model,
        )
      : undefined;
    return known ? [known] : [];
  }
  return VAL_AI_MODELS.filter((info) =>
    serverProviders.includes(info.ref.provider),
  );
}

export const AITool = z.object({
  name: z.string(),
  description: z.string(),
  parameters: z.object({
    type: z.literal("object"),
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).optional(),
  }),
  // Optional server-side timeout for waiting on the matching ai_tool_result.
  // Omitted → server default (30s). A number → wait that many ms. null → wait indefinitely.
  timeoutMs: z.union([z.number().nonnegative(), z.null()]).optional(),
});

export type AITool = z.infer<typeof AITool>;

export const AIAgentDefinition = z.object({
  id: z.string(),
  systemPrompt: z.string(),
  model: AIModel,
  tools: z.array(AITool).optional(),
  description: z.string().optional(),
  /**
   * Let the agent search the web with the provider's own search tool, which
   * the server adds. From the project's `assistant.webSearch` setting.
   */
  webSearch: z.boolean().optional(),
});

export type AIAgentDefinition = z.infer<typeof AIAgentDefinition>;

// --- Server → Client message types ---

export const AIToolCallMessage = z.object({
  type: z.literal("ai_tool_call"),
  id: z.string(),
  toolCallId: z.string(),
  name: z.string(),
  arguments: z.unknown(),
  /**
   * Sent again to a Studio that re-attached to its turn after a reload
   * (`ai_watch_session.resume`): the tab that was sent it first went away
   * before it answered, and may have run it. A read is run again; a write is
   * checked against what is staged (`redeliveredWrites.ts`).
   */
  redelivered: z.boolean().optional(),
});
export type AIToolCallMessage = z.infer<typeof AIToolCallMessage>;

/**
 * The provider searched the web during the turn. The rest of the turn is
 * tainted: see `webSearchGate.ts`.
 */
export const AIWebSearchMessage = z.object({
  type: z.literal("ai_web_search"),
  id: z.string(),
  query: z.string(),
});

export const AIErrorCode = z.enum([
  "max_iterations_reached",
  "token_limit_reached",
  "authentication_required",
  "session_not_found",
  "internal_error",
  // The content server grew these with BYOK.
  "byok_invalid_key",
  "provider_not_configured",
  "model_refusal",
  // Someone else's question is running in this chat (a proposal's, shared).
  "session_busy",
  // Free AI from Val is used up, or cannot be used now: `credits` says why,
  // with the two ways on.
  "credits_exhausted",
]);
export type AIErrorCode = z.infer<typeof AIErrorCode>;

/** Something the client can offer after an error, e.g. a link to set up a key. */
export const AIErrorAction = z.object({
  type: z.literal("setup_byok"),
  label: z.string(),
  url: z.string(),
});
export type AIErrorAction = z.infer<typeof AIErrorAction>;

export const AIErrorMessage = z.object({
  type: z.literal("ai_error"),
  id: z.string(),
  /**
   * Unknown codes fall back rather than failing the parse.
   *
   * This enum is strict and sits inside a discriminated union, so a code the
   * server has but this client does not used to drop the entire message: the
   * user saw the turn hang instead of the reason it stopped, and the only
   * trace was a console log. The server is free to add codes without waiting
   * for a Studio release; the message still arrives, with its text intact.
   */
  code: AIErrorCode.catch("internal_error"),
  message: z.string(),
  resetDate: z.string().optional(),
  action: AIErrorAction.optional(),
  /**
   * The provider's own account of the failure — status, error type, request id,
   * verbatim message — for a developer who wants to work around the problem
   * rather than guess at it. Shown behind a disclosure, never in the message.
   */
  details: z.string().optional(),
  /** With `credits_exhausted`: the balance, why, and the two ways on. */
  credits: AICreditsField.optional(),
});
export type AIErrorMessage = z.infer<typeof AIErrorMessage>;

/**
 * The person's free AI from Val: the answer to `ai_get_credits`, and after
 * each step that spent it when the prompt asked (`reportCredits`). `null`
 * when they do not run on it (a key of their own, or none on offer).
 */
export const AICreditsMessage = z.object({
  type: z.literal("ai_credits"),
  id: z.string(),
  credits: AICreditsField,
});
export type AICreditsMessage = z.infer<typeof AICreditsMessage>;

export const AIResponseMessage = z.object({
  type: z.literal("ai_response"),
  id: z.string(),
  sessionId: z.string(),
  response: z.string(),
  metadata: z
    .object({
      model: z.string().optional(),
      /** Input and output together, every tool round's re-sent context included. */
      tokensUsed: z.number().optional(),
      /** What the model produced this turn, across every step. */
      outputTokens: z.number().optional(),
    })
    .optional(),
});
export type AIResponseMessage = z.infer<typeof AIResponseMessage>;

export const AIStreamingMessage = z.object({
  type: z.literal("ai_streaming"),
  id: z.string(),
  chunk: z.string(),
});
export type AIStreamingMessage = z.infer<typeof AIStreamingMessage>;

/**
 * A prompt the user stopped. Not an error: the client should settle rather than
 * report a failure, keeping whatever text arrived first.
 */
export const AICancelledMessage = z.object({
  type: z.literal("ai_cancelled"),
  id: z.string(),
  sessionId: z.string().optional(),
  partialResponse: z.string().optional(),
});
export type AICancelledMessage = z.infer<typeof AICancelledMessage>;

export const AISessionUnhiddenMessage = z.object({
  type: z.literal("ai_session_unhidden"),
  id: z.string(),
  sessionId: z.string(),
});
export type AISessionUnhiddenMessage = z.infer<typeof AISessionUnhiddenMessage>;

export const AIAgentHandoffMessage = z.object({
  type: z.literal("ai_agent_handoff"),
  id: z.string(),
  sessionId: z.string(),
  fromAgent: z.string(),
  toAgent: z.string(),
  reason: z.string().optional(),
});
export type AIAgentHandoffMessage = z.infer<typeof AIAgentHandoffMessage>;

/**
 * Output tokens produced by the turn so far — cumulative, not a delta.
 *
 * Sent only when the prompt asked (`reportUsage`), because a Studio that does
 * not know the type would drop each one with a console error. `estimated` is
 * the server counting what it has streamed — text, thinking, tool arguments —
 * between the exact reports it gets at the end of each model step.
 */
export const AIUsageMessage = z.object({
  type: z.literal("ai_usage"),
  id: z.string(),
  outputTokens: z.number(),
  estimated: z.boolean(),
});
export type AIUsageMessage = z.infer<typeof AIUsageMessage>;

/**
 * How long one step of the turn took, measured on the content service: the
 * model's share of a turn, which the tab cannot see from its end of the
 * socket. Sent only when the prompt asked (`reportTimings`). Whole
 * milliseconds.
 *
 * - `reply`: one model request. `firstByteMs` is until the provider's first
 *   stream event (it was reading the prompt, which is what caching
 *   shortens), `firstOutputMs` until the first text, thinking or tool call.
 *   `inputTokens` is everything the model read; the two cache counts are
 *   parts of it.
 * - `tools`: from that reply's tool calls going out to the tab until the
 *   last result came back, and `afterMs` from then until the next model
 *   request could be made.
 *
 * `step` counts the model's replies from 1, and a `tools` step has the
 * number of the reply that asked for them.
 */
export const AIStepTimingMessage = z.object({
  type: z.literal("ai_step_timing"),
  id: z.string(),
  // A kind this client does not know is kept as it came rather than failing
  // the parse: the trace ignores what it cannot place.
  kind: z.string(),
  step: z.number(),
  totalMs: z.number(),
  firstByteMs: z.number().optional(),
  firstOutputMs: z.number().optional(),
  afterMs: z.number().optional(),
  inputTokens: z.number().optional(),
  cacheReadTokens: z.number().optional(),
  cacheWriteTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  toolCalls: z.array(z.string()).optional(),
});
export type AIStepTimingMessage = z.infer<typeof AIStepTimingMessage>;

/**
 * A tool call the model is still writing: its name first, then what is
 * complete of its arguments. Sent only when the prompt asked
 * (`reportToolCallProgress`): the chat shows a row for the call while it is
 * written. Nothing is ever run from it: `ai_tool_call` is the call.
 */
export const AIToolCallProgressMessage = z.object({
  type: z.literal("ai_tool_call_progress"),
  id: z.string(),
  toolCallId: z.string(),
  name: z.string(),
  /** `writing`, or `dropped` when the model abandoned the call. */
  status: z.string(),
  argumentChars: z.number().optional(),
  /** The short string arguments that are complete, such as `path`. */
  arguments: z.record(z.string(), z.string()).optional(),
  /** For object arguments, their keys: `write_files`' file names. */
  keys: z.record(z.string(), z.array(z.string())).optional(),
});
export type AIToolCallProgressMessage = z.infer<
  typeof AIToolCallProgressMessage
>;

/**
 * A piece of the summary of the model's thinking, to show while waiting: not
 * part of the answer, and not saved. Sent only when the prompt asked
 * (`reportThinking`): the chat shows its last line.
 */
export const AIThinkingMessage = z.object({
  type: z.literal("ai_thinking"),
  id: z.string(),
  chunk: z.string(),
});
export type AIThinkingMessage = z.infer<typeof AIThinkingMessage>;

export const AIMessageContentBlock = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image_key"), key: z.string() }),
]);
export type AIMessageContentBlock = z.infer<typeof AIMessageContentBlock>;

// --- Steering a running turn ---

/**
 * What became of a message sent into a running turn (`ai_steer`).
 *
 * - `accepted`: queued for the running turn.
 * - `delivered`: the agent has it, at a step boundary. Watchers get this too.
 * - `too_late`: the turn ended without another step; send it as the next
 *   prompt.
 * - `rejected`: not taken; `reason` says why.
 */
export const AISteerStatus = z.enum([
  "accepted",
  "delivered",
  "too_late",
  "rejected",
]);
export type AISteerStatus = z.infer<typeof AISteerStatus>;

/**
 * `status` is a plain string here, and narrowed to `AISteerStatus` where it is
 * read: a status the server has and this client does not is ignored, rather
 * than failing the parse of the whole message.
 */
export const AISteerStatusMessage = z.object({
  type: z.literal("ai_steer_status"),
  /** The running prompt's id. */
  id: z.string(),
  steerId: z.string(),
  status: z.string(),
  reason: z.string().optional(),
  /**
   * On `delivered`: what was sent, so a watcher (or the asker's other tab)
   * can show it where it was read. Optional; without it, the chat is read
   * again when the turn ends.
   */
  message: z.union([z.string(), z.array(AIMessageContentBlock)]).optional(),
});
export type AISteerStatusMessage = z.infer<typeof AISteerStatusMessage>;

// --- A shared chat, watched (valbuild/home docs/technical/proposals.md, "Chats in a proposal") ---

/** Someone else asked in a watched chat: their question, as they sent it. */
export const AITurnStartedEvent = z.object({
  type: z.literal("ai_turn_started"),
  id: z.string(),
  sessionId: z.string(),
  authorId: z.string(),
  message: z.union([z.string(), z.array(AIMessageContentBlock)]),
});

/**
 * A tool of the turn ran without this Studio being asked to run it, and how
 * it went: in a watched turn, the asker's Studio ran it; in the asker's own
 * turn, the server ran it, as the Studio let it (`ai_prompt.serverTools`,
 * valbuild/home#455). Either way it is a row to draw, never a call to answer.
 */
export const AIToolActivityEvent = z.object({
  type: z.literal("ai_tool_activity"),
  id: z.string(),
  toolCallId: z.string(),
  name: z.string(),
  status: z.enum(["pending", "complete", "error"]),
  /** With `pending`, when the server ran it: what it was called with. */
  arguments: z.unknown().optional(),
});

/**
 * A chat's name changed: the server ran `set_session_name` for the Studio
 * (`serverTools`). Every Studio showing the chat names it so.
 */
export const AISessionNamedMessage = z.object({
  type: z.literal("ai_session_named"),
  sessionId: z.string(),
  name: z.string(),
});
export type AISessionNamedMessage = z.infer<typeof AISessionNamedMessage>;

/** That question's turn is over, however it ended. */
export const AITurnEndedEvent = z.object({
  type: z.literal("ai_turn_ended"),
  id: z.string(),
  sessionId: z.string(),
});

/**
 * An event of a turn someone else asked in a chat this socket watches. The
 * same events the asker gets, but never a tool call: those ask the asker's
 * Studio to act.
 */
export const AIWatchedMessage = z.object({
  type: z.literal("ai_watched"),
  sessionId: z.string(),
  event: z.discriminatedUnion("type", [
    AITurnStartedEvent,
    AIToolActivityEvent,
    AIStreamingMessage,
    AIResponseMessage,
    AICancelledMessage,
    AIErrorMessage,
    AITurnEndedEvent,
    AISteerStatusMessage,
    AISessionNamedMessage,
  ]),
});
export type AIWatchedMessage = z.infer<typeof AIWatchedMessage>;

/** A watch was taken, and who holds the chat now, if anyone does. */
export const AIWatchingMessage = z.object({
  type: z.literal("ai_watching"),
  sessionId: z.string(),
  runningAuthorId: z.string().nullable(),
  /**
   * This socket took over the author's own turn running in the chat
   * (`resume`): its prompt id, which its events and calls carry from now on.
   */
  runningPromptId: z.string().optional(),
});

/**
 * What a Studio that re-attached to its running turn cannot read from the
 * chat's log yet (valbuild/home `AITurnSnapshotMessage`), sent after
 * `ai_watching` and before the calls sent again. Draw the log's entries,
 * leaving out this turn's above `afterSeq` (all of them when it is null),
 * then `entries`, then `streaming`, then the live events.
 *
 * `entries` are read one by one (`snapshotEntries`): one this version cannot
 * read is left out rather than losing the whole snapshot.
 */
export const AITurnSnapshotMessage = z.object({
  type: z.literal("ai_turn_snapshot"),
  id: z.string(),
  sessionId: z.string(),
  turnId: z.string(),
  afterSeq: z.number().int().nullable(),
  entries: z.array(z.unknown()),
  streaming: z.object({ text: z.string(), thinking: z.string() }),
});
export type AITurnSnapshotMessage = z.infer<typeof AITurnSnapshotMessage>;

export const AIServerMessage = z.discriminatedUnion("type", [
  AIResponseMessage,
  AIStreamingMessage,
  AIToolCallMessage,
  AIWebSearchMessage,
  AIErrorMessage,
  AICancelledMessage,
  AISessionUnhiddenMessage,
  AIAgentHandoffMessage,
  AIUsageMessage,
  AIWatchedMessage,
  AIWatchingMessage,
  AITurnSnapshotMessage,
  AISteerStatusMessage,
  AIStepTimingMessage,
  AIToolCallProgressMessage,
  AIThinkingMessage,
  AICreditsMessage,
  AIToolActivityEvent,
  AISessionNamedMessage,
]);

export type AIServerMessage = z.infer<typeof AIServerMessage>;

// --- Client → Server message types ---

export const AIPromptMessage = z.object({
  type: z.literal("ai_prompt"),
  id: z.string(),
  sessionId: z.uuid().optional(),
  message: z.union([z.string(), z.array(AIMessageContentBlock)]),
  context: z.string().optional(),
  maxIterations: z.number().int().min(1).max(200).optional(),
  /**
   * Create the session outside the chat list. For work the user did not start a
   * conversation for — the publish flow's commit summary — so it does not put a
   * session in the sidebar per publish. Honoured only when the session is
   * created; `ai_unhide_session` reveals it later.
   */
  hidden: z.boolean().optional(),
  /** Ask for `ai_usage` messages while the turn runs. */
  reportUsage: z.boolean().optional(),
  /**
   * Ask for `ai_step_timing` messages. Set where every prompt leaves
   * (`send`), and only while debug is on: they are for the turn trace. A
   * content service that does not know the field drops it.
   */
  reportTimings: z.boolean().optional(),
  /** Ask for `ai_tool_call_progress` messages: a row for a call being written. */
  reportToolCallProgress: z.boolean().optional(),
  /** Ask for `ai_thinking` messages: one line of the model's thinking. */
  reportThinking: z.boolean().optional(),
  /**
   * Ask for `ai_credits` after each step that spends free AI, so the pill
   * moves while the turn runs. A content service that does not know the
   * field drops it.
   */
  reportCredits: z.boolean().optional(),
  /**
   * Which part of the product the prompt comes from. On free AI it picks
   * Val's model ("Auto"): Advanced for code, Standard for content, Fast for
   * setting a site up. Absent, the content service infers it from code mode.
   */
  phase: z.enum(["setup", "code", "content"]).optional(),
  /**
   * The setup on val.build this chat carries on: on the first prompt of a
   * thread (`conversationThread.ts`). Content seeds the session from the
   * setup's spec and summary, never its transcript, and links it to the
   * setup. Honoured only when the session is created; a content service
   * that does not know it drops it.
   */
  setup: z.string().optional(),
  /**
   * The session this one carries on, in a thread, after code mode was turned
   * off or on: content seeds it from the summaries of the sessions before,
   * and links it after them. Honoured only when the session is created.
   */
  continues: z.string().optional(),
  /**
   * The proposal the Studio is in, by name. A chat created with one belongs to
   * it, and everyone on the project can read and continue it (valbuild/home
   * `docs/technical/proposals.md`, "Chats in a proposal"). Honoured only when
   * the session is created.
   */
  proposal: z.string().optional(),
  /**
   * The Studio tools the server may run itself rather than send to this tab
   * (valbuild/home#455): it runs those it knows, tells the Studio with
   * `ai_tool_activity` and what each changed (`ai_session_named`), and sends
   * the rest as `ai_tool_call`. Run there, a tool goes on while the tab
   * reloads. A server that does not know the field sends every call.
   */
  serverTools: z.array(z.string()).max(100).optional(),
  agents: z.array(AIAgentDefinition).min(1),
});
export type AIPromptMessage = z.infer<typeof AIPromptMessage>;

export const AIToolResultMessage = z.object({
  type: z.literal("ai_tool_result"),
  toolCallId: z.string(),
  result: z.unknown(),
  isError: z.boolean().optional(),
  /**
   * Images the model is shown with the result, by their key as uploaded to
   * the chat (`/ai/images`): `screenshot_page`'s picture. A server that
   * predates them drops them and hands over the result alone.
   */
  images: z.array(z.string()).max(4).optional(),
});
export type AIToolResultMessage = z.infer<typeof AIToolResultMessage>;

export const AIGetSessionsMessage = z.object({
  type: z.literal("ai_get_sessions"),
  id: z.string(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z
    .object({
      updatedAt: z.string(),
      id: z.string().uuid(),
    })
    .optional(),
});
export type AIGetSessionsMessage = z.infer<typeof AIGetSessionsMessage>;

export const AISetSessionNameMessage = z.object({
  type: z.literal("ai_set_session_name"),
  id: z.string(),
  sessionId: z.string().uuid(),
  name: z.string(),
});
export type AISetSessionNameMessage = z.infer<typeof AISetSessionNameMessage>;

export const AIGetSessionsWithMessagesMessage = z.object({
  type: z.literal("ai_get_sessions_with_messages"),
  id: z.string(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z
    .object({
      updatedAt: z.string(),
      id: z.string().uuid(),
    })
    .optional(),
});
export type AIGetSessionsWithMessagesMessage = z.infer<
  typeof AIGetSessionsWithMessagesMessage
>;

/**
 * A message for the turn that is running: the agent reads it at its next
 * step, instead of after the turn. `id` is the running `ai_prompt`'s id,
 * `steerId` the client's own, which every `ai_steer_status` carries back.
 */
export const AISteerMessage = z.object({
  type: z.literal("ai_steer"),
  id: z.string(),
  sessionId: z.string(),
  steerId: z.string(),
  message: z.union([z.string(), z.array(AIMessageContentBlock)]),
});
export type AISteerMessage = z.infer<typeof AISteerMessage>;

/** Stop an in-flight prompt. `id` is the id of the `ai_prompt` to stop. */
export const AICancelMessage = z.object({
  type: z.literal("ai_cancel"),
  id: z.string(),
});
export type AICancelMessage = z.infer<typeof AICancelMessage>;

/** Bring a hidden session into the chat list, so the user can open it. */
export const AIUnhideSessionMessage = z.object({
  type: z.literal("ai_unhide_session"),
  id: z.string(),
  sessionId: z.string(),
});
export type AIUnhideSessionMessage = z.infer<typeof AIUnhideSessionMessage>;

/** See every turn of a shared chat, whoever asks it, as it is written. */
export const AIWatchSessionMessage = z.object({
  type: z.literal("ai_watch_session"),
  sessionId: z.string(),
  /**
   * Relay `ai_steer_status` inside `ai_watched` too. Opt-in, because a
   * Studio released before steering would fail to parse it.
   */
  steering: z.boolean().optional(),
  /**
   * Take over this author's own turn in the chat when the tab that asked it
   * went away (a reload): it is sent `ai_watching.runningPromptId`, an
   * `ai_turn_snapshot` and the calls it still waits on (valbuild/home #449).
   */
  resume: z.boolean().optional(),
});
export type AIWatchSessionMessage = z.infer<typeof AIWatchSessionMessage>;

export const AIUnwatchSessionMessage = z.object({
  type: z.literal("ai_unwatch_session"),
  sessionId: z.string(),
});
export type AIUnwatchSessionMessage = z.infer<typeof AIUnwatchSessionMessage>;

/** Ask for the person's free AI; answered with `ai_credits`. */
export const AIGetCreditsMessage = z.object({
  type: z.literal("ai_get_credits"),
  id: z.string(),
});
export type AIGetCreditsMessage = z.infer<typeof AIGetCreditsMessage>;

export type { AIGetThreadMessage };

export type AIClientMessage =
  | AIPromptMessage
  | AISteerMessage
  | AIToolResultMessage
  | AICancelMessage
  | AIUnhideSessionMessage
  | AIWatchSessionMessage
  | AIUnwatchSessionMessage
  | AIGetCreditsMessage
  | AIGetThreadMessage;

export type AIMessageHandler = (message: AIServerMessage) => void;

// --- Session type (used by useAI) ---

export type AISession = {
  id: string;
  name: string | null;
  createdAt: string;
  updatedAt: string;
  /** Who is in a proposal's chat, starter first. Absent on your own chats. */
  authorIds?: string[];
};

const RECENT_SESSION_MS = 24 * 60 * 60 * 1000;

/** Returns the session if it was updated within the last 24 hours, otherwise null. */
export function getRecentSession(sessions: AISession[]): AISession | null {
  const session = sessions[0];
  if (!session) return null;
  return Date.now() - new Date(session.updatedAt).getTime() < RECENT_SESSION_MS
    ? session
    : null;
}

// --- Hook ---

const RECONNECT_DELAY = 3000;
/**
 * How many times a failing connection is tried before it gives up.
 *
 * It used to be unbounded: every failed `/ai/initialize` and every closed
 * socket scheduled another attempt three seconds later, for as long as the tab
 * was open. Where the assistant is enabled but cannot start — no API key on the
 * server, the AI service down — that is a request every three seconds and a
 * `console.warn` beside it, forever, and the panel still shows a composer that
 * looks like it works.
 *
 * Attempts reset the moment a socket opens, so a connection that drops after
 * working gets the full allowance again rather than inheriting an old count.
 */
const MAX_CONNECT_ATTEMPTS = 5;
/**
 * How long the person's free AI is waited for (`creditsKnown`): a content
 * service that does not know the question may never answer it.
 */
export const CREDITS_WAIT_MS = 8_000;

/**
 * How long one attempt to connect gets, from asking for the socket to it being
 * open. One that is never answered would otherwise be waited for for ever, with
 * nothing on screen to try again with.
 */
export const CONNECT_WAIT_MS = 15_000;
/** Of the ids of the questions about it; an answer has its question's. */
const CREDITS_ASK = "credits-";
/** Makes each of those ids another one, also within a millisecond. */
let creditsAsks = 0;

export function useAIWebSocket(
  enabled: boolean,
  client: ValClient,
): {
  subscribeToMessages: (handler: AIMessageHandler) => () => void;
  send: (message: AIClientMessage) => boolean;
  isConnected: boolean;
  authError: boolean;
  /**
   * Why the assistant is unavailable, once there is nothing left to try.
   *
   * `null` while it is connecting or retrying: a message that comes and goes
   * with a retry loop is noise, and the panel has nothing useful to say until
   * the studio has actually stopped.
   */
  connectionError: string | null;
  /** Try to connect again, from the first attempt. */
  retryConnection: () => void;
  /**
   * Ask again which models the project's keys reach, without touching the
   * socket: after a key is added or removed in the Studio's AI setup, the
   * assistant should come on (or go off) without a reload. Resolves to
   * whether that was answered; with `credits`, once it is known whether
   * there is free AI, and to whether content said so.
   */
  refreshModels: (what?: { credits: boolean }) => Promise<boolean>;
  /**
   * The model to use, picked from what the server said is available.
   *
   * Null once the server has answered and nothing it offers is a model this
   * client knows — which with bring-your-own-key means no key is configured
   * for any provider the Studio can drive.
   */
  availableModel: AIModel | null;
  /**
   * Every model the project's keys can actually reach, as the providers report
   * them. Empty when the content server does not report them (or could not
   * reach a provider), in which case the built-in catalog is what is offered.
   */
  availableModels: AIModelInfo[];
  /** The model the editor picked, or the best default until they pick one. */
  selectedModel: AIModel | null;
  selectModel: (model: AIModel) => void;
  /**
   * The person's free AI from Val on this project, or null when they do not
   * run on it: a key of their own, or a content service without credits.
   */
  credits: AICredits | null;
  /**
   * Whether `credits` is what the service said: false from the question to
   * its answer, or until it has had {@link CREDITS_WAIT_MS}. A prompt sent
   * before that can be refused for credits this Studio had not heard of.
   */
  creditsKnown: boolean;
} {
  const wsRef = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [authError, setAuthError] = useState(false);
  const [availableModel, setAvailableModel] = useState<AIModel | null>(null);
  const [availableModels, setAvailableModels] = useState<AIModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState<AIModel | null>(null);
  const selectModel = useCallback((model: AIModel) => {
    setSelectedModel(model);
    writePreferredModel(model);
  }, []);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [credits, setCredits] = useState<AICredits | null>(null);
  const [creditsKnown, setCreditsKnown] = useState(false);
  /** The latest question about them, and its deadline. */
  const creditsAskedRef = useRef<{
    id: string;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  /** Who waits for its answer: told whether one came. */
  const creditsWaitersRef = useRef<((answered: boolean) => void)[]>([]);
  const creditsSettled = useCallback((answered: boolean) => {
    for (const tell of creditsWaitersRef.current.splice(0)) tell(answered);
  }, []);
  /** The answer to the latest question, if one could be asked. */
  const creditsAnswer = useCallback((): Promise<boolean> => {
    if (wsRef.current?.readyState !== WebSocket.OPEN) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => creditsWaitersRef.current.push(resolve));
  }, []);
  /**
   * A message with that id, and the credits it says. An answer to an earlier
   * question says what was true before this one was asked, so it counts for
   * nothing; one about a turn is news, but not the answer.
   */
  const creditsHeard = useCallback(
    (id: string | undefined, said: AICredits | null | undefined) => {
      const latest = id !== undefined && id === creditsAskedRef.current?.id;
      if (!latest && id?.startsWith(CREDITS_ASK)) return;
      if (said !== undefined) setCredits(said);
      if (!latest) return;
      clearTimeout(creditsAskedRef.current?.timer);
      setCreditsKnown(true);
      creditsSettled(true);
    },
    [creditsSettled],
  );
  const handlersRef = useRef<Set<AIMessageHandler>>(new Set());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptsRef = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const clientRef = useRef(client);
  clientRef.current = client;

  /**
   * One attempt failed. Try again, or stop and say so.
   *
   * Both outcomes are here rather than at the call sites so there is one place
   * that decides when to stop — the initialize call, the socket closing and a
   * thrown request all fail differently and all have to stop in the same way.
   */
  const failed = useCallback((message: string) => {
    if (attemptsRef.current >= MAX_CONNECT_ATTEMPTS) {
      // Warned once, where there is nothing left to try. It used to warn on
      // every attempt, which is what made this the loudest thing in the console.
      Internal.log.debug("Giving up on the AI connection:", message);
      setConnectionError(message);
      return;
    }
    scheduleReconnectRef.current();
  }, []);

  /** What `/ai/initialize` says the keys reach, as the picker's state. */
  const applyModels = useCallback((json: AIInitializeModels) => {
    const { defaultModel, offered, selected } = resolveModels(json);
    setAvailableModel(defaultModel);
    setAvailableModels(offered);
    setSelectedModel(selected);
  }, []);
  const applyModelsRef = useRef(applyModels);
  applyModelsRef.current = applyModels;

  const refreshModels = useCallback(
    async (what?: { credits: boolean }) => {
      if (!enabledRef.current) return false;
      try {
        const res = await clientRef.current("/ai/initialize", "POST", {});
        if (res.status === 401) {
          // Signed out meanwhile: said as such, with a way to sign in.
          setAuthError(true);
          return false;
        }
        if (res.status === 200) {
          if (wsRef.current?.readyState === WebSocket.OPEN) setAuthError(false);
          applyModelsRef.current(res.json);
        }
        // A key added or removed changes whether free AI is in play at all.
        askForCreditsRef.current();
        if (what?.credits === true) return await creditsAnswer();
        return res.status === 200;
      } catch {
        // The socket's own retries report a connection that is gone; a refresh
        // that could not be made leaves the models as they were.
        return false;
      }
    },
    [creditsAnswer],
  );

  /**
   * Ask the content service for the person's free AI. A service that does
   * not know the message answers with a generic error, which is ignored:
   * `credits` stays null, as for someone with a key of their own.
   */
  const askForCredits = useCallback(
    (ws: WebSocket | null = wsRef.current) => {
      if (ws?.readyState !== WebSocket.OPEN) return;
      const message: AIGetCreditsMessage = {
        type: "ai_get_credits",
        id: `${CREDITS_ASK}${Date.now()}-${(creditsAsks += 1)}`,
      };
      if (creditsAskedRef.current !== null) {
        clearTimeout(creditsAskedRef.current.timer);
      }
      creditsAskedRef.current = {
        id: message.id,
        timer: setTimeout(() => {
          setCreditsKnown(true);
          creditsSettled(false);
        }, CREDITS_WAIT_MS),
      };
      setCreditsKnown(false);
      ws.send(JSON.stringify(message));
    },
    [creditsSettled],
  );
  const askForCreditsRef = useRef(askForCredits);
  askForCreditsRef.current = askForCredits;

  /**
   * `ai_get_thread` (`conversationThread.ts`): asked through the open
   * socket, answered before any handler sees the message.
   */
  const [threadRequests] = useState(() => createThreadRequests(randomUUID));
  const requestThread = useCallback<ThreadRequester>(
    (query, timeoutMs) =>
      threadRequests.request(
        (message) => {
          const ws = wsRef.current;
          if (ws?.readyState !== WebSocket.OPEN) return false;
          ws.send(JSON.stringify(message));
          return true;
        },
        query,
        timeoutMs,
      ),
    [threadRequests],
  );
  const tourOnSocket = useCallback<TourRequester>(
    (state, timeoutMs) =>
      threadRequests.tour(
        (message) => {
          const ws = wsRef.current;
          if (ws?.readyState !== WebSocket.OPEN) return false;
          ws.send(JSON.stringify(message));
          return true;
        },
        state,
        timeoutMs,
      ),
    [threadRequests],
  );
  const writeSetupOnSocket = useCallback<SetupWriter>(
    (setupId, update, timeoutMs) =>
      threadRequests.update(
        (message) => {
          const ws = wsRef.current;
          if (ws?.readyState !== WebSocket.OPEN) return false;
          ws.send(JSON.stringify(message));
          return true;
        },
        setupId,
        update,
        timeoutMs,
      ),
    [threadRequests],
  );

  /*
   * What free AI can do changes outside this tab: "Use your own key" and
   * "Upgrade" both open admin in a new tab, and a pause for the day ends at
   * 00:00 UTC. Without asking again, the composer would stay out of credits
   * (and the picker hidden) after the person had done exactly what it asked.
   * So: on coming back to the tab, ask for the models and the balance again,
   * and when paused for the day, again just after midnight UTC.
   */
  const onFreeAi = credits !== null;
  const pausedToday = credits?.reason === "paused_today";
  useEffect(() => {
    if (!onFreeAi) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshModels();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [onFreeAi, refreshModels]);
  useEffect(() => {
    if (!pausedToday) return;
    const timer = setTimeout(
      () => askForCreditsRef.current(),
      msUntilFreeAiDayTurns(new Date()),
    );
    return () => clearTimeout(timer);
  }, [pausedToday]);

  /** There is no connection from here: what is asked on it goes unanswered. */
  const disconnected = useCallback(() => {
    wsRef.current = null;
    studioAITurnTrace.disconnected();
    setIsConnected(false);
    registerThreadRequester(null);
    registerSetupWriter(null);
    registerTourRequester(null);
    threadRequests.settleAll();
  }, [threadRequests]);

  /** The deadline of the latest attempt to connect: which one it is, too. */
  const connectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Give up on the connection, open or on its way, without it counting. */
  const dropConnection = useCallback(() => {
    if (connectTimerRef.current !== null) {
      clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
    const ws = wsRef.current;
    if (ws === null) return;
    disconnected();
    ws.close();
  }, [disconnected]);

  const connect = useCallback(async () => {
    if (!enabledRef.current) return;
    attemptsRef.current += 1;
    // One connection at a time: what is left of an earlier one is not heard.
    dropConnection();
    const timer = setTimeout(() => {
      dropConnection();
      failed("The assistant did not answer in time");
    }, CONNECT_WAIT_MS);
    connectTimerRef.current = timer;
    const dropped = () => connectTimerRef.current !== timer;

    try {
      const res = await clientRef.current("/ai/initialize", "POST", {});
      if (dropped()) return;

      if (res.status === 401) {
        // Terminal on its own: another attempt with the same credentials gets
        // the same answer, and `authError` is what the UI shows for it.
        clearTimeout(timer);
        setAuthError(true);
        return;
      }

      if (res.status !== 200) {
        clearTimeout(timer);
        failed(
          typeof res.json.message === "string"
            ? res.json.message
            : `The assistant could not be started (${res.status})`,
        );
        return;
      }
      setAuthError(false);
      applyModelsRef.current(res.json);

      const ws = new WebSocket(
        res.json.wsUrl + "?nonce=" + encodeURIComponent(res.json.nonce),
      );

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        // A working connection resets the allowance: a drop after an hour of
        // use is not the fifth failure of a connection that never worked.
        clearTimeout(timer);
        attemptsRef.current = 0;
        setConnectionError(null);
        setIsConnected(true);
        askForCredits(ws);
        registerThreadRequester(requestThread);
        registerSetupWriter(writeSetupOnSocket);
        registerTourRequester(tourOnSocket);
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        try {
          const json = JSON.parse(event.data);
          // An answer to `ai_get_thread`, or an older content service's
          // error for it: nothing else is waiting on either.
          if (threadRequests.receive(json)) return;
          const parsed = AIServerMessage.safeParse(json);
          if (!parsed.success) {
            Internal.log.error(
              "Could not parse AI WebSocket message",
              parsed.error,
              "Original message:",
              json,
            );
            return;
          }
          if (parsed.data.type === "ai_credits") {
            creditsHeard(parsed.data.id, parsed.data.credits);
          } else if (parsed.data.type === "ai_error") {
            // As the answer, without credits: it does not know the question.
            creditsHeard(parsed.data.id, parsed.data.credits);
          }
          // Before the handlers: one of them may answer a tool call at once.
          studioAITurnTrace.received(parsed.data);
          for (const handler of handlersRef.current) {
            handler(parsed.data);
          }
        } catch (e) {
          Internal.log.error("Error processing AI WebSocket message", e);
        }
      };

      ws.onclose = () => {
        // One that was dropped (`dropConnection`) was seen to there, and a
        // newer one may be open by now.
        if (wsRef.current !== ws) return;
        disconnected();
        clearTimeout(timer);
        failed("Lost the connection to the assistant");
      };

      ws.onerror = () => {
        Internal.log.debug("AI WebSocket error");
        ws.close();
      };

      wsRef.current = ws;
    } catch (e) {
      if (dropped()) return;
      clearTimeout(timer);
      failed(e instanceof Error ? e.message : "Could not reach the assistant");
    }
  }, [
    failed,
    disconnected,
    dropConnection,
    askForCredits,
    creditsHeard,
    requestThread,
    writeSetupOnSocket,
    tourOnSocket,
    threadRequests,
  ]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimerRef.current) return;
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      if (enabledRef.current) {
        connect();
      }
    }, RECONNECT_DELAY);
  }, [connect]);
  // Through a ref because `failed` is defined above it: the two call each other,
  // and a ref is the one direction that does not need the other to exist yet.
  const scheduleReconnectRef = useRef(scheduleReconnect);
  scheduleReconnectRef.current = scheduleReconnect;

  /** Start over, because someone asked. */
  const retryConnection = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    attemptsRef.current = 0;
    setConnectionError(null);
    setAuthError(false);
    connect();
  }, [connect]);

  useEffect(() => {
    if (enabled) {
      connect();
    }
    return () => {
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (creditsAskedRef.current !== null) {
        clearTimeout(creditsAskedRef.current.timer);
        creditsAskedRef.current = null;
        creditsSettled(false);
      }
      dropConnection();
    };
  }, [enabled, connect, dropConnection]);

  const subscribeToMessages = useCallback(
    (handler: AIMessageHandler): (() => void) => {
      handlersRef.current.add(handler);
      return () => {
        handlersRef.current.delete(handler);
      };
    },
    [],
  );

  const send = useCallback((message: AIClientMessage): boolean => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      // While debug is on, the turn is traced (`aiTurnTrace.ts`), and the
      // content service is asked for its side of it: the model's share.
      const sent = withTraceRequest(message);
      wsRef.current.send(JSON.stringify(sent));
      // Where every prompt and every tool result leaves.
      studioAITurnTrace.sent(sent);
      return true;
    }
    Internal.log.debug("AI WebSocket not open, cannot send");
    return false;
  }, []);

  return {
    subscribeToMessages,
    send,
    isConnected,
    authError,
    connectionError,
    retryConnection,
    refreshModels,
    availableModel,
    availableModels,
    selectedModel,
    selectModel,
    credits,
    creditsKnown,
  };
}
