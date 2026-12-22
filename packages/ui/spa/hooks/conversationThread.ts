import { useSyncExternalStore } from "react";
import { z } from "zod";

/**
 * One conversation on screen, several sessions underneath
 * (`docs/plans/onboarding-one-conversation.md`).
 *
 * A site made on val.build starts with a SETUP: the person writes one
 * prompt (the BRIEF), optionally with a picture, and a small setup model
 * picks a pre-made site, a name and a look in the background and builds it.
 * The Studio opens on the result in code mode and carries on from the
 * brief: it sends the brief as the first prompt itself, and each phase after
 * -- code mode, then content -- is its own AI session with its own prompt,
 * tools and model. A THREAD is the setup plus the sessions that carried it
 * on, in order; the chat shows the earlier ones above the one being written
 * in, and the setup's background choices as progress lines under the brief.
 *
 * Each session starts from the setup and short summaries of what came
 * before, which content seeds (`setup` and `continues` on the first prompt):
 * never the old transcript.
 */

/** A phase a session in the Studio can be in, and so which model ran it. */
export type StudioPhase = "code" | "content";

/** A change a progress line offers: words for the person to finish. */
export type ProgressChange = {
  /** The button: "Rename", "Change". */
  label: string;
  /** What is put in the composer for the person to finish. */
  say: string;
};

/**
 * One of the setup's background choices, as the thread shows it under the
 * brief (valbuild/home `types/src/setup/progress.ts`, "Progress lines" in
 * `docs/technical/setup-assistant.md`). `text` is in the person's words.
 * Read line by line and leniently: a kind this Studio does not know is shown
 * by its words, and a line it cannot read at all is left out.
 */
export type SetupProgress =
  | ({ kind: "preset"; preset: { id: string; name: string } } & ProgressBase)
  | ({
      kind: "name";
      /** The site's name: content, which Rename changes. */
      name: string;
      applied: boolean;
      reason: string | null;
    } & ProgressBase)
  | ({
      kind: "removed";
      features: { id: string; label: string }[];
    } & ProgressBase)
  | ({
      kind: "look";
      /** [background, brand, accent]. */
      swatches: string[];
      applied: boolean;
      reason: string | null;
    } & ProgressBase)
  | ({
      kind: "building";
      proposal: string | null;
      status: "building" | "failed";
      reason: string | null;
    } & ProgressBase)
  | ({ kind: "other" } & ProgressBase);

type ProgressBase = { text: string; change: ProgressChange | null };

const ProgressChangeJson = z
  .object({ label: z.string(), say: z.string() })
  .nullable()
  .catch(null);
const ProgressBaseJson = z.object({
  text: z.string(),
  change: ProgressChangeJson.optional().transform((change) => change ?? null),
});

/** A CSS colour, and nothing that could be more than one. */
const Swatch = z
  .string()
  .regex(/^#[0-9a-fA-F]{3,8}$|^(rgb|hsl|oklch)a?\([^;{}]*\)$/);

const PresetLine = z.object({
  preset: z.object({ id: z.string(), name: z.string() }),
});
const NameLine = z.object({
  name: z.string(),
  applied: z.boolean().catch(true),
  reason: z.string().nullish(),
});
const RemovedLine = z.object({
  features: z.array(z.object({ id: z.string(), label: z.string() })),
});
const LookLine = z.object({
  swatches: z
    .array(z.unknown())
    .catch([])
    .transform((swatches) =>
      swatches.flatMap((swatch) => {
        const colour = Swatch.safeParse(swatch);
        return colour.success ? [colour.data] : [];
      }),
    ),
  applied: z.boolean().catch(true),
  reason: z.string().nullish(),
});
const BuildingLine = z.object({
  proposal: z.string().nullable().catch(null),
  status: z.enum(["building", "failed"]),
  reason: z.string().nullish(),
});
const LineKind = z.object({ kind: z.string() });

function parseProgress(value: unknown): SetupProgress | null {
  const base = ProgressBaseJson.safeParse(value);
  if (!base.success) return null;
  const { text, change } = base.data;
  const kind = LineKind.safeParse(value);
  switch (kind.success ? kind.data.kind : null) {
    case "preset": {
      const line = PresetLine.safeParse(value);
      if (line.success) {
        return { kind: "preset", preset: line.data.preset, text, change };
      }
      break;
    }
    case "name": {
      const line = NameLine.safeParse(value);
      if (line.success) {
        return {
          kind: "name",
          name: line.data.name,
          applied: line.data.applied,
          reason: line.data.reason ?? null,
          text,
          change,
        };
      }
      break;
    }
    case "removed": {
      const line = RemovedLine.safeParse(value);
      if (line.success) {
        return { kind: "removed", features: line.data.features, text, change };
      }
      break;
    }
    case "look": {
      const line = LookLine.safeParse(value);
      if (line.success) {
        return {
          kind: "look",
          swatches: line.data.swatches,
          applied: line.data.applied,
          reason: line.data.reason ?? null,
          text,
          change,
        };
      }
      break;
    }
    case "building": {
      const line = BuildingLine.safeParse(value);
      if (line.success) {
        return {
          kind: "building",
          proposal: line.data.proposal,
          status: line.data.status,
          reason: line.data.reason ?? null,
          text,
          change,
        };
      }
      break;
    }
  }
  return { kind: "other", text, change };
}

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

const SetupPicture = z.object({
  name: z.string(),
  /** Only a picture: anything else is not shown, nor sent. */
  dataUrl: z.string().regex(/^data:image\/(png|jpeg|gif|webp|avif);base64,/),
});

const SetupForStudioJson = z.object({
  id: z.string(),
  brief: z.string().catch(""),
  picture: SetupPicture.nullish().catch(null),
  summary: z.string().catch(""),
  features: z.array(z.string()).catch([]),
  progress: z
    .array(z.unknown())
    .catch([])
    .transform((lines) =>
      lines.flatMap((line) => {
        const parsed = parseProgress(line);
        return parsed === null ? [] : [parsed];
      }),
    ),
  proposal: SetupProposal.nullish().catch(null),
  card: z.object({ closed: z.boolean() }).nullish().catch(null),
  firstVersion: z
    .object({
      status: z.enum(["building", "ready"]),
      proposal: z.string().nullable().catch(null),
    })
    .nullish()
    .catch(null),
});

/**
 * The setup as the Studio is told it: content's `ai_thread`, which leaves
 * out what is for the model.
 */
export type SetupForStudio = {
  id: string;
  /** What the person wrote on val.build: the thread's first message. */
  brief: string;
  /** The picture they gave with it, if any. */
  picture: { name: string; dataUrl: string } | null;
  summary: string;
  features: string[];
  /** The setup model's background choices, in order. */
  progress: SetupProgress[];
  /**
   * The proposal the setup opened, left unmerged. `null` when nothing was
   * left to build.
   */
  proposal: {
    /** `null` when it could not be opened (`failed`). */
    name: string | null;
    status: "building" | "failed" | "other";
    reason: string | null;
    /** What the setup meant to take out of the site, by name. */
    removing: string[];
  } | null;
  /**
   * The prompt card over the preview, while the first version is built:
   * closed once the person closed it, on any tab (`ai_setup_update`).
   * `null` from content that does not keep it.
   */
  card: { closed: boolean } | null;
  /**
   * The first version, built by the Studio's assistant from the brief in
   * the proposal the setup opened (`setupMode.ts`). `null` from content that
   * does not know it: then there is no setup mode, and the Studio opens as
   * it did before.
   */
  firstVersion: {
    status: "building" | "ready";
    /** The proposal it is built in. */
    proposal: string | null;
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
  return { setup: setupForStudioOf(setup), segments };
}

/** A setup as content sends it, in `ai_thread` and `ai_setup`. */
function parseSetupForStudio(value: unknown): SetupForStudio | null {
  const parsed = SetupForStudioJson.safeParse(value);
  return parsed.success ? setupForStudioOf(parsed.data) : null;
}

function setupForStudioOf(
  setup: z.infer<typeof SetupForStudioJson>,
): SetupForStudio {
  const proposal = setup.proposal ?? null;
  return {
    id: setup.id,
    brief: setup.brief,
    picture: setup.picture ?? null,
    summary: setup.summary,
    features: setup.features,
    progress: setup.progress,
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
    card: setup.card ?? null,
    firstVersion: setup.firstVersion ?? null,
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

/**
 * What a thread is asked for by: the setup on arrival, a session after, and
 * the proposal the Studio is in where nothing names either.
 */
export type ThreadQuery =
  | { setupId: string }
  | { sessionId: string }
  | { proposal: string };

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
  proposal?: string;
};

/** Content's answer; `thread` is read by {@link parseConversationThread}. */
const AIThreadAnswer = z.object({
  type: z.literal("ai_thread"),
  id: z.string(),
  thread: z.unknown(),
});

/**
 * What the Studio tells content about the setup, forward only
 * (`setupMode.ts`): the prompt card was closed, or the first version is
 * ready. Content keeps it for the setup's owner and ignores anyone else.
 */
export type SetupUpdate = { closed?: true; firstVersion?: "ready" };

/** The update, as it goes on the socket. */
export type AISetupUpdateMessage = {
  type: "ai_setup_update";
  id: string;
  setupId: string;
} & SetupUpdate;

/** Content's answer: the setup as it is now, or `null` (not theirs). */
const AISetupAnswer = z.object({
  type: z.literal("ai_setup"),
  id: z.string(),
  setup: z.unknown(),
});

/**
 * The person's editing tour, as content keeps it for them across projects
 * and devices (`tourSeen.ts`): `null` for never finished or turned down.
 */
export type StoredTour = {
  state: "completed" | "dismissed";
  at: string;
} | null;

/** Asking for it, and telling it: forward only, as content keeps it. */
export type AITourMessage =
  | { type: "ai_get_tour"; id: string }
  | { type: "ai_tour_update"; id: string; state: "completed" | "dismissed" };

const StoredTourJson = z
  .object({
    state: z.enum(["completed", "dismissed"]),
    at: z.string().catch(""),
  })
  .nullable();

/** Content's answer to either: the tour as it keeps it now. */
const AITourAnswer = z.object({
  type: z.literal("ai_tour"),
  id: z.string(),
  tour: z.unknown(),
});

/** An error content sent for a request, by its id. */
const AIErrorAnswer = z.object({ type: z.literal("ai_error"), id: z.string() });

/**
 * What a content service answers a message it does not know at all: the
 * socket's own `{ type: "error", message: "Invalid message" }`, with no id,
 * because the message failed its schema before an id was read. Only the
 * tour's messages are new enough to get it (`aiWebSocketServer.ts` in
 * home), so it is read as the tour's answer: not kept there.
 */
const AIIdlessError = z.object({
  type: z.literal("error"),
  id: z.undefined().optional(),
});

/** What the socket sends for {@link createThreadRequests}. */
export type ThreadSocketMessage = AIGetThreadMessage | AISetupUpdateMessage;

/**
 * The socket's side of `ai_get_thread` and `ai_setup_update`: questions
 * asked and not answered yet, by id. `useAIWebSocket` holds one, sends
 * through it while connected, and hands it every message first.
 *
 * Each question settles once: with the answer, or `null` for an error (a
 * content service that does not know the message), for no answer in time,
 * and for a socket that closed.
 */
export function createThreadRequests(newId: () => string): {
  request: (
    send: (message: AIGetThreadMessage) => boolean,
    query: ThreadQuery,
    timeoutMs: number,
  ) => Promise<ConversationThread | null>;
  update: (
    send: (message: AISetupUpdateMessage) => boolean,
    setupId: string,
    update: SetupUpdate,
    timeoutMs: number,
  ) => Promise<SetupForStudio | null>;
  /**
   * The person's tour: read it, or tell it. `{ tour }` for content's
   * answer, `null` for content that does not know the messages.
   */
  tour: (
    send: (message: AITourMessage) => boolean,
    state: "completed" | "dismissed" | null,
    timeoutMs: number,
  ) => Promise<{ tour: StoredTour } | null>;
  /**
   * A message from content. `true` when it answered a question here, and
   * nothing else should see it.
   */
  receive: (message: unknown) => boolean;
  /** The socket closed: nothing asked will be answered. */
  settleAll: () => void;
} {
  /** By id: what reads the answer, and settles the question with it. */
  const pending = new Map<string, (answer: unknown) => void>();
  function ask<T>(
    prefix: string,
    timeoutMs: number,
    send: (id: string) => boolean,
    read: (answer: unknown) => T | null,
  ): Promise<T | null> {
    return new Promise((resolve) => {
      const id = `${prefix}-${newId()}`;
      const timer = setTimeout(() => settle(null), timeoutMs);
      function settle(answer: T | null) {
        clearTimeout(timer);
        if (pending.delete(id)) resolve(answer);
      }
      pending.set(id, (answer) =>
        settle(answer === null ? null : read(answer)),
      );
      if (!send(id)) settle(null);
    });
  }
  return {
    request: (send, query, timeoutMs) =>
      ask(
        "thread",
        timeoutMs,
        (id) => send({ type: "ai_get_thread", id, ...query }),
        parseConversationThread,
      ),
    update: (send, setupId, update, timeoutMs) =>
      ask(
        "setup",
        timeoutMs,
        (id) => send({ type: "ai_setup_update", id, setupId, ...update }),
        parseSetupForStudio,
      ),
    tour: (send, state, timeoutMs) =>
      ask(
        "tour",
        timeoutMs,
        (id) =>
          send(
            state === null
              ? { type: "ai_get_tour", id }
              : { type: "ai_tour_update", id, state },
          ),
        (answer) => {
          // The whole answer: its `tour` can be null and still be one.
          const parsed = AITourAnswer.safeParse(answer);
          if (!parsed.success) return null;
          const tour = StoredTourJson.safeParse(parsed.data.tour ?? null);
          return tour.success ? { tour: tour.data } : null;
        },
      ),
    receive: (message) => {
      const tour = AITourAnswer.safeParse(message);
      if (tour.success) {
        pending.get(tour.data.id)?.(message);
        return true;
      }
      const thread = AIThreadAnswer.safeParse(message);
      if (thread.success) {
        pending.get(thread.data.id)?.(thread.data.thread ?? null);
        return true;
      }
      const setup = AISetupAnswer.safeParse(message);
      if (setup.success) {
        pending.get(setup.data.id)?.(setup.data.setup ?? null);
        return true;
      }
      const error = AIErrorAnswer.safeParse(message);
      const settle = error.success ? pending.get(error.data.id) : undefined;
      if (settle !== undefined) {
        settle(null);
        return true;
      }
      // Settles every tour question waiting: should another message have
      // been the unknown one, the tour is read from this browser instead,
      // which is what it falls back to anyway.
      if (!AIIdlessError.safeParse(message).success) return false;
      const tours = [...pending].filter(([id]) => id.startsWith("tour-"));
      for (const [, settleTour] of tours) settleTour(null);
      return tours.length > 0;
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
 * Tells content about the setup over the AI socket (`ai_setup_update`),
 * registered by `useAIWebSocket` while it is connected. Resolves with the
 * setup as content keeps it now, or `null`: not the person's setup, an older
 * content service that does not know the message, or no answer.
 */
export type SetupWriter = (
  setupId: string,
  update: SetupUpdate,
  timeoutMs: number,
) => Promise<SetupForStudio | null>;

let writer: SetupWriter | null = null;
const writerWaiters = new Set<() => void>();

export function registerSetupWriter(impl: SetupWriter | null): void {
  writer = impl;
  if (impl === null) return;
  for (const waiter of [...writerWaiters]) waiter();
}

/**
 * Tell content about setup `setupId`, within `timeoutMs` in all, waiting for
 * the socket to connect included. What content answers replaces the thread's
 * setup, so every reader sees what it keeps. Never rejects: what the Studio
 * decided holds for this tab either way (`setupMode.ts`).
 */
export function writeSetup(
  setupId: string,
  update: SetupUpdate,
  timeoutMs: number = THREAD_TIMEOUT_MS,
): Promise<SetupForStudio | null> {
  const deadline = Date.now() + timeoutMs;
  const ask = (impl: SetupWriter) =>
    impl(setupId, update, Math.max(0, deadline - Date.now()))
      .catch(() => null)
      .then((setup) => {
        if (setup !== null && current?.setup.id === setup.id) {
          setConversationThread({ ...current, setup });
        } else if (setup !== null && last?.setup.id === setup.id) {
          // Left by the chat, still the tab's: setup mode reads it.
          last = { ...last, setup };
          noteSetupDone(setup);
          for (const listener of listeners) listener();
        }
        return setup;
      });
  if (writer !== null) return ask(writer);
  return new Promise((resolve) => {
    const waiter = () => {
      if (writer === null) return;
      clearTimeout(timer);
      writerWaiters.delete(waiter);
      void ask(writer).then(resolve);
    };
    const timer = setTimeout(() => {
      writerWaiters.delete(waiter);
      resolve(null);
    }, timeoutMs);
    writerWaiters.add(waiter);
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
export function phaseLabel(phase: StudioPhase): string {
  switch (phase) {
    case "code":
      return "Code mode";
    case "content":
      return "Content";
  }
}

/**
 * What the assistant says when code mode is turned off, before anything is
 * sent in the content session: not a model turn, so it costs nothing and
 * reads the same after a reload. The first session needs none: the Studio
 * sends the brief, and the assistant's own answer is the first thing it says.
 */
export const CONTENT_WELCOME =
  "Code mode is off. Your site's code stays as it is, and I can help with the content now: the words, the pictures, the pages. What would you like to change?";

/** The proposal the setup opened, by its building line or its proposal. */
export function setupProposalName(setup: SetupForStudio): string | null {
  for (const line of setup.progress) {
    if (line.kind === "building" && line.proposal !== null) {
      return line.proposal;
    }
  }
  return setup.proposal?.name ?? null;
}

/*
 * The thread the chat is in, shared by the chat (which shows it and moves
 * between its sessions) and `useAI` (whose first prompt in a new session
 * carries `setup` or `continues`, and which adds the session once it is
 * born). One per tab: there is one assistant.
 */
let current: ConversationThread | null = null;
/**
 * The last thread the chat was in, kept after the chat leaves it (New chat,
 * another chat picked): setup mode follows the proposal, not the chat, so
 * it holds until the first version is ready whatever the chat shows.
 */
let last: ConversationThread | null = null;
/** The chat was asked back into `last`, and has not taken it up yet. */
let returning = false;
const listeners = new Set<() => void>();

/** Listen for the thread changing: for stores derived from it. */
export function subscribeConversationThread(listener: () => void): () => void {
  return subscribe(listener);
}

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
  if (thread === null) returning = false;
  if (thread !== null) {
    last = thread;
    noteSetupDone(thread.setup);
  }
  for (const listener of listeners) listener();
}

/**
 * The thread this tab arrived in: the chat's, or -- once the chat left it
 * -- the last one it was in. What setup mode reads (`setupMode.ts`).
 */
export function threadOfTab(): ConversationThread | null {
  return current ?? last;
}

/**
 * Back into the thread the tab arrived in, for a chat that left it: the open
 * chat is left for it (`useThreadInChat`). Whether it had left.
 */
export function returnToThreadOfTab(): boolean {
  if (current !== null || last === null) return false;
  returning = true;
  setConversationThread(last);
  return true;
}

/** Whether it was asked back: told once, to the chat that moves. */
export function takeReturning(): boolean {
  const was = returning;
  returning = false;
  return was;
}

/** For tests and stories: forget the thread the tab arrived in, too. */
export function resetConversationThreads(): void {
  last = null;
  setConversationThread(null);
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

/*
 * What the top bar knows of the proposals, for the thread: whether the
 * setup's proposal has its first version built (its building line turns
 * from a spinner to a tick), and whether it is published (a "Published"
 * line, with the site's address). Reported by `useProposalsBar`, which reads
 * them; read where the thread is drawn. Kept by name, and an entry is the
 * same object while it says the same, so a reader renders only when its
 * answer moves.
 */
export type ProposalFacts = { built: boolean; published: boolean };

/**
 * The site's links, shown once, where it is published: its address (the
 * generated one Val Build serves), and the project's domain setting in Val
 * Build, to put a domain of its own on it.
 */
export type SiteLinks = { url: string | null; domainsUrl: string | null };

const NO_SITE_LINKS: SiteLinks = { url: null, domainsUrl: null };

let facts: {
  byName: ReadonlyMap<string, ProposalFacts>;
  site: SiteLinks;
  /** The proposal whose code is being built now, as the top bar knows. */
  updating: string | null;
  /** Why that code could not be built (`codeFailure`). */
  buildError: string | null;
} = {
  byName: new Map(),
  site: NO_SITE_LINKS,
  updating: null,
  buildError: null,
};
const factListeners = new Set<() => void>();

export function reportProposalFacts(
  byName: ReadonlyMap<string, ProposalFacts>,
  site: SiteLinks,
): void {
  const siteMoved =
    site.url !== facts.site.url || site.domainsUrl !== facts.site.domainsUrl;
  let moved = siteMoved || byName.size !== facts.byName.size;
  const next = new Map<string, ProposalFacts>();
  for (const [name, fact] of byName) {
    const before = facts.byName.get(name);
    if (
      before !== undefined &&
      before.built === fact.built &&
      before.published === fact.published
    ) {
      next.set(name, before);
    } else {
      next.set(name, fact);
      moved = true;
    }
  }
  if (!moved) return;
  facts = { ...facts, byName: next, site: siteMoved ? site : facts.site };
  for (const listener of factListeners) listener();
}

/**
 * The proposal this Studio is in has code not served yet (`codeOutstanding`:
 * being built, due a build, installing, or failed), or `null`; and why
 * it failed (`codeFailure`). What says whether a first version that was built
 * is the one with the assistant's changes (`setupMode.ts`).
 */
export function reportProposalUpdating(
  name: string | null,
  buildError: string | null = null,
): void {
  if (facts.updating === name && facts.buildError === buildError) return;
  facts = { ...facts, updating: name, buildError };
  for (const listener of factListeners) listener();
}

/** What is known of proposal `name` now, for code outside React. */
export function proposalFactsNow(name: string): {
  facts: ProposalFacts | null;
  updating: boolean;
  buildError: string | null;
} {
  return {
    facts: facts.byName.get(name) ?? null,
    updating: facts.updating === name,
    buildError: facts.updating === name ? facts.buildError : null,
  };
}

/** Listen for the proposals' facts changing: for derived stores. */
export function subscribeProposalFacts(listener: () => void): () => void {
  return subscribeFacts(listener);
}

function subscribeFacts(listener: () => void): () => void {
  factListeners.add(listener);
  return () => {
    factListeners.delete(listener);
  };
}

/** What is known of proposal `name`, or `null`. */
export function useProposalFacts(name: string | null): ProposalFacts | null {
  const read = () => (name === null ? null : (facts.byName.get(name) ?? null));
  return useSyncExternalStore(subscribeFacts, read, read);
}

/** The site's address and its domain setting, as the top bar knows them. */
export function useSiteLinks(): SiteLinks {
  const read = () => facts.site;
  return useSyncExternalStore(subscribeFacts, read, read);
}

/** The setup's picture as a file, to attach to the brief. */
export function pictureFile(picture: { name: string; dataUrl: string }): File {
  const comma = picture.dataUrl.indexOf(",");
  const mimeType =
    /^data:([^;,]+)/.exec(picture.dataUrl)?.[1] ?? "application/octet-stream";
  const binary = atob(picture.dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], picture.name, { type: mimeType });
}

/*
 * The setups that are over, remembered in this browser, each by what ended
 * it:
 *
 * - `done`: content said so (`firstVersion.status`). Content decides it; this
 *   only spares a link that still names the setup (`?setup=`) the wait for
 *   content to say so again, with the setup's card on screen meanwhile.
 * - `left`: the person went on without it (`leaveSetup`). Holds here also
 *   while content has not been told, which it cannot be when the assistant
 *   is not reached: it is the same connection.
 */
type SetupOver = "done" | "left";

function rememberSetupOver(id: string, how: SetupOver): void {
  try {
    localStorage.setItem(`val:setup-${how}:${id}`, "1");
  } catch {
    // Storage off: content is asked.
  }
}

function setupOver(id: string, how: SetupOver): boolean {
  try {
    return localStorage.getItem(`val:setup-${how}:${id}`) !== null;
  } catch {
    return false;
  }
}

function noteSetupDone(setup: SetupForStudio): void {
  if (setup.firstVersion?.status === "ready") {
    rememberSetupOver(setup.id, "done");
  }
}

/** The person went on without setup `id`: for good, in this browser. */
export function rememberSetupLeft(id: string): void {
  rememberSetupOver(id, "left");
}

/** Whether the person went on without setup `id`, now or on an earlier open. */
export function setupWasLeft(id: string): boolean {
  return setupOver(id, "left");
}

/** Whether setup `id` is known, in this browser, to be over. */
export function setupKnownDone(id: string): boolean {
  return setupOver(id, "done") || setupOver(id, "left");
}

/**
 * Whether the brief of setup `id` was sent from this tab already: a reload
 * before content has linked the session must not send it again. Kept for
 * the tab's life (`sessionStorage`); without it, the thread's own segments
 * are the guard.
 */
export function briefSent(id: string): boolean {
  try {
    return sessionStorage.getItem(`val:setup-brief:${id}`) !== null;
  } catch {
    return false;
  }
}

export function markBriefSent(id: string): void {
  try {
    sessionStorage.setItem(`val:setup-brief:${id}`, String(Date.now()));
  } catch {
    // Storage off: the thread's segments still say it was sent.
  }
}
