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
} = { byName: new Map(), site: NO_SITE_LINKS };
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
  facts = { byName: next, site: siteMoved ? site : facts.site };
  for (const listener of factListeners) listener();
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
