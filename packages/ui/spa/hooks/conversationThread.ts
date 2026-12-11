import { useSyncExternalStore } from "react";
import { z } from "zod";
import type { AITranscriptEntry } from "@valbuild/shared/internal";

/**
 * One conversation on screen, several sessions underneath
 * (`docs/plans/onboarding-one-conversation.md`).
 *
 * A site made on val.build starts with a SETUP: a conversation with a small
 * setup assistant, which picks a site and builds it. The Studio then carries
 * that conversation on, in code mode and later in content, and each of those
 * is its own AI session with its own prompt, tools and model. A THREAD is the
 * setup plus the sessions that carried it on, in order; the chat shows the
 * earlier ones read-only above the one being written in.
 *
 * Each session starts from the setup's spec and short summaries of what came
 * before, which content seeds (`setup` and `continues` on the first prompt):
 * never the old transcript.
 */

/** A part of the conversation: where it happened, and so which model ran it. */
export type ThreadPhase = "setup" | "code" | "content";

/** A phase a session in the Studio can be in. */
export type StudioPhase = Exclude<ThreadPhase, "setup">;

/**
 * One of the setup's messages, as the chat shows it. Read leniently: the
 * setup assistant may write `text` or `content`, and a message of a shape
 * this Studio does not know is left out rather than failing the thread.
 */
const SetupMessage = z
  .union([
    z.object({ role: z.enum(["user", "assistant"]), text: z.string() }),
    z.object({ role: z.enum(["user", "assistant"]), content: z.string() }),
  ])
  .transform((message) => ({
    role: message.role,
    text: "text" in message ? message.text : message.content,
  }));
export type SetupMessage = { role: "user" | "assistant"; text: string };

const SetupProposal = z.object({
  /** The proposal the setup opened; `null` when it could not open one. */
  name: z.string().nullable().catch(null),
  /**
   * `building`: opened, and its build is under way; once the Studio is at
   * the proposal, the proposal's own build state is what it shows.
   * `failed`: the site was made from the closest pre-made site, but the
   * proposal for the person's changes could not be opened (code mode off
   * for the site, say), and `reason` says why.
   */
  status: z.string(),
  reason: z.string().nullish(),
  /** What the setup meant to take out of the site, by name. */
  removing: z.array(z.string()).catch([]),
});

const SetupForStudioJson = z.object({
  id: z.string(),
  summary: z.string().catch(""),
  features: z.array(z.string()).catch([]),
  messages: z
    .array(z.unknown())
    .catch([])
    .transform((messages) =>
      messages.flatMap((message) => {
        const parsed = SetupMessage.safeParse(message);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
  proposal: SetupProposal.nullish().catch(null),
});

/**
 * The setup as the Studio is told it: content's `GET …/setup`, without the
 * spec, which is for the model and which content seeds.
 */
export type SetupForStudio = {
  id: string;
  summary: string;
  features: string[];
  messages: SetupMessage[];
  /**
   * The proposal the setup opened and built, left unmerged. `null` when no
   * build was needed.
   */
  proposal: {
    /** `null` when it could not be opened (`failed`). */
    name: string | null;
    status: "building" | "failed" | "other";
    reason: string | null;
    /** What the setup meant to take out of the site, by name. */
    removing: string[];
  } | null;
};

/** A session that carried the setup on, and in which phase. */
export type ThreadSegment = { phase: StudioPhase; sessionId: string };

export type ConversationThread = {
  setup: SetupForStudio;
  /** In the order they happened; empty before the first message. */
  segments: ThreadSegment[];
};

const ThreadSegmentJson = z.object({
  phase: z.enum(["code", "content"]),
  sessionId: z.string(),
});

/**
 * A thread as content sends it in `ai_thread`. Never throws: a thread this
 * Studio cannot read is no thread, and the chat is a normal one.
 */
export function parseConversationThread(
  value: unknown,
): ConversationThread | null {
  if (value === null || value === undefined) return null;
  const parsed = z
    .object({
      setup: SetupForStudioJson,
      segments: z
        .array(z.unknown())
        .catch([])
        .transform((segments) =>
          segments.flatMap((segment) => {
            const each = ThreadSegmentJson.safeParse(segment);
            return each.success ? [each.data] : [];
          }),
        ),
    })
    .safeParse(value);
  if (!parsed.success) return null;
  const { setup, segments } = parsed.data;
  const proposal = setup.proposal ?? null;
  return {
    setup: {
      id: setup.id,
      summary: setup.summary,
      features: setup.features,
      messages: setup.messages,
      proposal:
        proposal === null
          ? null
          : {
              name: proposal.name,
              status:
                proposal.status === "building" || proposal.status === "failed"
                  ? proposal.status
                  : "other",
              reason: proposal.reason ?? null,
              removing: proposal.removing,
            },
    },
    segments,
  };
}

/**
 * The phase a message sent now would be in, or `null` while that is not
 * known: before `/stat` says where this Studio is, and in a proposal before
 * the top bar has read its code mode. The site is always content.
 */
export function studioPhase(
  mode: "http" | "fs" | "unknown",
  proposal: { name: string } | null,
  codeMode: { name: string; on: boolean } | null,
): StudioPhase | null {
  if (mode === "unknown") return null;
  if (proposal === null) return "content";
  if (codeMode === null || codeMode.name !== proposal.name) return null;
  return codeMode.on ? "code" : "content";
}

/** What a thread is asked for by: the setup on arrival, a session after. */
export type ThreadQuery = { setupId: string } | { sessionId: string };

/**
 * Asks content for a thread over the AI socket (`ai_get_thread`), registered
 * by `useAIWebSocket` while it is connected. Resolves `null` for no thread,
 * an older content service that does not know the message, or no answer.
 */
export type ThreadRequester = (
  query: ThreadQuery,
  timeoutMs: number,
) => Promise<ConversationThread | null>;

/** The question, as it goes on the socket. */
export type AIGetThreadMessage = {
  type: "ai_get_thread";
  id: string;
  setupId?: string;
  sessionId?: string;
};

/** Content's answer; `thread` is read by {@link parseConversationThread}. */
const AIThreadAnswer = z.object({
  type: z.literal("ai_thread"),
  id: z.string(),
  thread: z.unknown(),
});

/** An error content sent for a request, by its id. */
const AIErrorAnswer = z.object({ type: z.literal("ai_error"), id: z.string() });

/**
 * The socket's side of `ai_get_thread`: questions asked and not answered
 * yet, by id. `useAIWebSocket` holds one, sends through it while connected,
 * and hands it every message first.
 *
 * Each question settles once: with the thread, or `null` for an error (a
 * content service that does not know the message), for no answer in time,
 * and for a socket that closed.
 */
export function createThreadRequests(newId: () => string): {
  request: (
    send: (message: AIGetThreadMessage) => boolean,
    query: ThreadQuery,
    timeoutMs: number,
  ) => Promise<ConversationThread | null>;
  /**
   * A message from content. `true` when it answered a question here, and
   * nothing else should see it.
   */
  receive: (message: unknown) => boolean;
  /** The socket closed: nothing asked will be answered. */
  settleAll: () => void;
} {
  const pending = new Map<
    string,
    (thread: ConversationThread | null) => void
  >();
  return {
    request: (send, query, timeoutMs) =>
      new Promise((resolve) => {
        const id = `thread-${newId()}`;
        const timer = setTimeout(() => settle(null), timeoutMs);
        function settle(thread: ConversationThread | null) {
          clearTimeout(timer);
          if (pending.delete(id)) resolve(thread);
        }
        pending.set(id, settle);
        if (!send({ type: "ai_get_thread", id, ...query })) settle(null);
      }),
    receive: (message) => {
      const answer = AIThreadAnswer.safeParse(message);
      if (answer.success) {
        pending.get(answer.data.id)?.(
          parseConversationThread(answer.data.thread),
        );
        return true;
      }
      const error = AIErrorAnswer.safeParse(message);
      const settle = error.success ? pending.get(error.data.id) : undefined;
      if (settle === undefined) return false;
      settle(null);
      return true;
    },
    settleAll: () => {
      for (const settle of [...pending.values()]) settle(null);
    },
  };
}

/** How long a thread is waited for before the Studio carries on without. */
export const THREAD_TIMEOUT_MS = 8_000;

let requester: ThreadRequester | null = null;
const requesterWaiters = new Set<() => void>();

export function registerThreadRequester(impl: ThreadRequester | null): void {
  requester = impl;
  if (impl === null) return;
  for (const waiter of [...requesterWaiters]) waiter();
}

/**
 * The thread `query` names, or `null`, within `timeoutMs` in all: waiting
 * for the socket to connect counts. Never rejects: whatever goes wrong, the
 * Studio is a normal one.
 */
export function readThread(
  query: ThreadQuery,
  timeoutMs: number = THREAD_TIMEOUT_MS,
): Promise<ConversationThread | null> {
  const deadline = Date.now() + timeoutMs;
  const ask = (impl: ThreadRequester) =>
    impl(query, Math.max(0, deadline - Date.now())).catch(() => null);
  if (requester !== null) return ask(requester);
  return new Promise((resolve) => {
    const waiter = () => {
      if (requester === null) return;
      clearTimeout(timer);
      requesterWaiters.delete(waiter);
      void ask(requester).then(resolve);
    };
    const timer = setTimeout(() => {
      requesterWaiters.delete(waiter);
      resolve(null);
    }, timeoutMs);
    requesterWaiters.add(waiter);
  });
}

/**
 * Where the chat should be in a thread, for the phase the Studio is in:
 *
 * - `first`: nothing said in the Studio yet. A new session, whose first
 *   prompt names the setup (`setup`).
 * - `segment`: the last session is of this phase. That session, carried on.
 * - `continue`: the last session is of the other phase -- code mode was
 *   turned off, or on again. A new session, whose first prompt names the
 *   session it continues (`continues`).
 */
export type ThreadPosition =
  | { kind: "first"; setupId: string }
  | { kind: "segment"; sessionId: string }
  | { kind: "continue"; continues: string };

export function threadPosition(
  thread: ConversationThread,
  phase: StudioPhase,
): ThreadPosition {
  const last = thread.segments[thread.segments.length - 1];
  if (last === undefined) return { kind: "first", setupId: thread.setup.id };
  if (last.phase === phase)
    return { kind: "segment", sessionId: last.sessionId };
  return { kind: "continue", continues: last.sessionId };
}

/**
 * The fields the first prompt of a new session in a thread carries. Content
 * honours them only when the prompt creates its session, and one that does
 * not know them drops them.
 */
export type ThreadPromptFields = { setup?: string; continues?: string };

export function threadPromptFields(
  thread: ConversationThread | null,
  phase: StudioPhase,
): ThreadPromptFields {
  if (thread === null) return {};
  const position = threadPosition(thread, phase);
  switch (position.kind) {
    case "first":
      return { setup: position.setupId };
    case "continue":
      return { continues: position.continues };
    case "segment":
      return {};
  }
}

/**
 * What a prompt in `sessionId` carries for the thread: the fields of
 * {@link threadPromptFields} while the session is not in the thread yet --
 * its first prompt, whoever minted its id (an image attached first mints it
 * at the upload) -- and nothing once it is.
 */
export function promptThreadFields(
  thread: ConversationThread | null,
  sessionId: string,
  phase: StudioPhase,
): ThreadPromptFields {
  if (thread === null || threadHasSession(thread, sessionId)) return {};
  return threadPromptFields(thread, phase);
}

/** The thread with `sessionId` as its next segment, unless it has it. */
export function withSegment(
  thread: ConversationThread,
  segment: ThreadSegment,
): ConversationThread {
  if (thread.segments.some((each) => each.sessionId === segment.sessionId)) {
    return thread;
  }
  return { ...thread, segments: [...thread.segments, segment] };
}

/** Whether `sessionId` is one of the thread's sessions. */
export function threadHasSession(
  thread: ConversationThread,
  sessionId: string,
): boolean {
  return thread.segments.some((each) => each.sessionId === sessionId);
}

/** The phase line's words, by phase. */
export function phaseLabel(phase: ThreadPhase): string {
  switch (phase) {
    case "setup":
      return "Set up on val.build";
    case "code":
      return "Code mode";
    case "content":
      return "Content";
  }
}

/**
 * What the assistant says first in the Studio, when the person arrives from
 * the setup: not a model turn, so it costs nothing and reads the same after
 * a reload. Content tells the model it has greeted them.
 */
export function threadWelcome(
  setup: SetupForStudio,
  phase: StudioPhase,
): string {
  if (phase === "content") {
    return "Code mode is off. Your site's code stays as it is, and I can help with the content now: the words, the pictures, the pages. What would you like to change?";
  }
  if (setup.proposal?.status === "failed") {
    const why =
      setup.proposal.reason !== null ? ` ${setup.proposal.reason}` : "";
    return `Your site is ready, made from the closest pre-made site, but I couldn't put the changes we talked about into a proposal.${why} I can still help with the content: the words, the pictures, the pages.`;
  }
  const built =
    setup.proposal === null
      ? "Your site is ready."
      : setup.proposal.status === "building"
        ? "I'm building the changes we talked about. They are in a proposal, so nothing on your site changes until you publish. The preview updates when the build is done."
        : "The changes we talked about are built in a proposal, so nothing on your site changes until you publish.";
  return `${built} Look around in the preview, and tell me anything you'd like done differently: the layout, the colours, a new section. When you're happy, press Publish.`;
}

/** A message of an earlier session, as the chat shows it: compact. */
export type CompactMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** How many tools the assistant used in this answer. */
  tools: number;
};

/**
 * An earlier session's transcript, compact: what the person wrote, and per
 * turn what the assistant answered and how many tools it used. Thinking and
 * tool results are left out: an earlier phase is read, not inspected.
 */
export function compactTranscript(
  entries: AITranscriptEntry[],
): CompactMessage[] {
  const messages: CompactMessage[] = [];
  let answer: CompactMessage | null = null;
  for (const entry of entries) {
    if (entry.kind === "user") {
      answer = null;
      const text = transcriptContentText(entry.content);
      if (text.trim() === "") continue;
      messages.push({
        id: `user-${entry.seq}`,
        role: "user",
        text,
        tools: 0,
      });
      continue;
    }
    if (entry.kind !== "text" && entry.kind !== "tool_call") continue;
    if (answer === null) {
      answer = {
        id: `assistant-${entry.seq}`,
        role: "assistant",
        text: "",
        tools: 0,
      };
      messages.push(answer);
    }
    if (entry.kind === "tool_call") {
      answer.tools += 1;
    } else if (entry.text.trim() !== "") {
      answer.text =
        answer.text === "" ? entry.text : `${answer.text}\n\n${entry.text}`;
    }
  }
  return messages.filter(
    (message) => message.text.trim() !== "" || message.tools > 0,
  );
}

/**
 * An earlier session's messages, compact, as `GET .../messages` has them:
 * what an earlier part shows when its transcript is not whole -- a content
 * service without one, or a chat from before it was kept -- as
 * `chatMessagesOf` falls back for the chat itself. The tools of a turn are
 * kept on the person's message there, and counted on the answer.
 */
export function compactMessages(
  messages: {
    role: string;
    content: string | { type: string; text?: string }[];
    toolCalls?: unknown[];
  }[],
): CompactMessage[] {
  const compact: CompactMessage[] = [];
  let tools = 0;
  messages.forEach((message, index) => {
    const text =
      typeof message.content === "string"
        ? message.content
        : message.content
            .flatMap((block) =>
              block.type === "text" && block.text !== undefined
                ? [block.text]
                : [],
            )
            .join("\n");
    if (message.role === "user") {
      tools = message.toolCalls?.length ?? 0;
      if (text.trim() !== "") {
        compact.push({ id: `message-${index}`, role: "user", text, tools: 0 });
      }
    } else if (message.role === "assistant") {
      if (text.trim() !== "" || tools > 0) {
        compact.push({
          id: `message-${index}`,
          role: "assistant",
          text,
          tools,
        });
      }
      tools = 0;
    }
  });
  return compact;
}

function transcriptContentText(
  content: Extract<AITranscriptEntry, { kind: "user" }>["content"],
): string {
  if (typeof content === "string") return content;
  return content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n");
}

/*
 * The thread the chat is in, shared by the chat (which shows it and moves
 * between its sessions) and `useAI` (whose first prompt in a new session
 * carries `setup` or `continues`, and which adds the session once it is
 * born). One per tab: there is one assistant.
 */
let current: ConversationThread | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): ConversationThread | null {
  return current;
}

/** The thread the chat is in, or `null`. */
export function conversationThread(): ConversationThread | null {
  return current;
}

export function setConversationThread(thread: ConversationThread | null): void {
  if (thread === current) return;
  current = thread;
  for (const listener of listeners) listener();
}

/**
 * A session was born in the thread: its first prompt carried `setup` or
 * `continues`, so content linked it. Shown at once, without asking again.
 */
export function noteThreadSessionBorn(
  sessionId: string,
  phase: StudioPhase,
): void {
  if (current === null) return;
  setConversationThread(withSegment(current, { phase, sessionId }));
}

export function useConversationThread(): ConversationThread | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
