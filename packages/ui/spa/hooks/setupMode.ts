import { useSyncExternalStore } from "react";
import {
  NO_PROGRESS,
  applyAction,
  applyReport,
  doneCount,
  replayed,
  shownFraction,
  stepShares,
  type BuildEvent,
  type BuildProgress,
  type BuildReport,
  type BuildStep,
  type BuildStepsAnswer,
} from "./buildProgress";
import { z } from "zod";
import { Internal } from "@valbuild/core";
import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { changesCode } from "../proposals/changesCode";
import { RETRY_ATTEMPTS, retryWithBackoff } from "../utils/retryWithBackoff";
import {
  codeModeState,
  setupIdOf,
  subscribeCodeMode,
} from "../proposals/codeMode";
import type { AITool, AIWatchedMessage } from "./useAIWebSocket";
import type { AICredits } from "../components/aiCreditsModel";
import {
  briefSent,
  conversationThread,
  proposalFactsNow,
  rememberSetupLeft,
  setupKnownDone,
  setupWasLeft,
  setupProposalName,
  subscribeConversationThread,
  subscribeProposalFacts,
  threadOfTab,
  writeSetup,
  type ConversationThread,
  type SetupForStudio,
  type SetupUpdate,
} from "./conversationThread";

/**
 * Setup mode (`docs/plans/onboarding-setup-mode.md`): the Studio, opened at
 * the proposal a setup on val.build opened, while the assistant builds the
 * first version from the person's prompt.
 *
 * - **Only the preview**, with the prompt card over it: the brief, its
 *   picture, and how far the build has come. Closing the card opens the
 *   assistant, where the prompt is the first message, and the Studio's
 *   chrome comes back. Closed is the setup's, kept by content, so a reload
 *   does not open it again.
 * - **Nothing is locked** meanwhile: the Studio can be used as any other.
 * - **Ready** when the first turn ended without an error and the proposal's
 *   own build has landed. The Studio decides it and tells content once
 *   (`ai_setup_update`), so the next open is a normal one: content's word
 *   alone is a setup that is over (`announcesReady`), and "Your site is
 *   ready" is said only in the visit that found it so.
 *
 * The build's steps are the assistant's own work: it plans them with
 * `report_build_steps` and marks each done with it. Content stores nothing
 * of them: the Studio reads them from the tool calls, live, and from the
 * transcript after a reload, and from there how the turn that builds it
 * ended, if no tab saw that. Nothing here is the server's, apart from
 * `card.closed` and `firstVersion`, and older content that keeps neither is
 * told nothing: what this tab decided holds for it.
 */

export type { BuildStep, BuildStepsAnswer } from "./buildProgress";

/** A step as it is shown: done, the one being worked on, or still to do. */
export type BuildStepView = BuildStep & {
  state: "done" | "doing" | "todo";
  /** Its share of the progress bar: the shares add up to 1. */
  share: number;
};

/**
 * Why the assistant cannot start, or carry on, as the Studio's connection
 * to it says: given up on, signed out, with the free AI from Val used up (or
 * not to be had now), or with no AI key to answer with.
 * Not while it connects or comes back by itself.
 */
export type AssistantUnavailable =
  | { kind: "assistant-unreachable"; message: string }
  | { kind: "signed-out" }
  | { kind: "out-of-credits"; credits: AICredits }
  /** `aiSettings`: where the project's AI keys are, on val.build. */
  | { kind: "no-model"; aiSettings?: string };

/** How a turn ended. */
export type TurnOutcome =
  | { status: "ok" }
  | { status: "failed"; reason: string };

/** Where a turn is in the setup's conversation: its question's entry. */
type TurnPosition = { sessionId: string; seq: number };

/** What this tab knows of the setup that content does not keep. */
export type SetupTabState = {
  /**
   * The steps the assistant planned and which are done, forward only
   * (`buildProgress.ts`).
   */
  build: BuildProgress;
  /**
   * How the turn that builds the first version ended: the brief's, or the
   * last Try again's, whichever tab sent it (`buildingTurn` says which).
   * `null` while it runs, and before this tab knows of it.
   */
  firstTurn: TurnOutcome | null;
  /**
   * The turn {@link SetupTabState.firstTurn} is of: always the latest one
   * that builds the first version, in any part of the setup's conversation.
   * `null` before one was sent, seen to start or read.
   */
  buildingTurn: {
    /** The session it runs in; `null` while this tab does not know. */
    sessionId: string | null;
    /**
     * Asked for in the person's own words, after a turn that did not finish:
     * it may be about a part of what is missing, so it is the end of the
     * build only with every step done.
     */
    needsSteps: boolean;
    /** Where it is in the conversation; `null` until a transcript has it. */
    at: TurnPosition | null;
    /** The turn before it, as far as read: it comes after this one. */
    after: TurnPosition | null;
  } | null;
  /** The card was closed here, whether or not content heard of it. */
  closedHere: boolean;
  /** The first version was found ready here. */
  readyHere: boolean;
  /** The setup the person left here, unfinished (`leaveSetup`). */
  left: string | null;
  /**
   * The card said so, with what to go on with: the chat does not offer the
   * same again.
   */
  readyOnCard: boolean;
  /**
   * The brief went out from this tab (or Try again did), and its turn has
   * not ended: the next turn of this tab's to end is the first one.
   */
  awaitingFirstTurn: boolean;
  /** A turn runs in the chat, this tab's or not. */
  turnRunning: boolean;
  /**
   * The last turn of this tab's that ended, and in which session: after a
   * reload the tab takes over the turn that was running (`ai_watching`)
   * without having sent it, and when it is in the session that builds the
   * first version, how it ends is how the first turn ended.
   */
  lastEnded: { sessionId: string | null; outcome: TurnOutcome } | null;
  /** Why the assistant cannot build now; `null` while it can. */
  unavailable: AssistantUnavailable | null;
  /**
   * Whether a turn runs in the open chat, as content says to a tab that
   * watches it: also one from another tab, which this one sees no other sign
   * of when it is the same person's. `null` until content has said.
   */
  watched: { sessionId: string; running: boolean } | null;
  /**
   * The parts of the setup's conversation that have been read. One that has
   * not may hold a later turn than the one known, so the first version is
   * not ready before it is. `false` for one that cannot say which turns were
   * in it: content keeps no transcript of it, or not all of it.
   */
  partsRead: ReadonlyMap<string, boolean>;
  /**
   * The phase the open chat is in place for: in the session it goes on in,
   * or a new one. `null` while it is on its way there, or not open.
   */
  chatPhase: "content" | "code" | null;
  /** Try again was pressed, and its message is not sent yet. */
  askingToBuild: boolean;
  /*
   * Arriving with `?setup=<id>` (`SetupMode`'s `arriving`): nothing but the
   * setup's frame is drawn until both of these are known, so the Studio
   * never flashes its own chrome -- the site's, then the proposal's --
   * before the card.
   */
  /** Content answered for the setup in the address, with a thread or none. */
  setupAnswered: boolean;
  /**
   * Where this Studio is is known: the site, or a proposal with its own
   * read (`useProposalsBar`).
   */
  located: boolean;
  /** Neither came in time: the Studio opens as it would without a setup. */
  arrivalTimedOut: boolean;
};

const EMPTY: SetupTabState = {
  build: NO_PROGRESS,
  firstTurn: null,
  buildingTurn: null,
  closedHere: false,
  readyHere: false,
  readyOnCard: false,
  left: null,
  awaitingFirstTurn: false,
  turnRunning: false,
  lastEnded: null,
  unavailable: null,
  watched: null,
  partsRead: new Map(),
  chatPhase: null,
  askingToBuild: false,
  setupAnswered: false,
  located: false,
  arrivalTimedOut: false,
};

let tab: SetupTabState = EMPTY;
const listeners = new Set<() => void>();

function set(next: SetupTabState): void {
  if (next === tab) return;
  tab = next;
  for (const listener of listeners) listener();
}

/** Told when anything this tab knows of the setup moves. */
export function subscribeSetupTab(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): SetupTabState {
  return tab;
}

/** What this tab knows now, for code outside React. */
export function setupTabState(): SetupTabState {
  return tab;
}

export function useSetupTab(): SetupTabState {
  return useSyncExternalStore(subscribeSetupTab, snapshot, snapshot);
}

/** For tests and stories: forget everything this tab knew. */
export function resetSetupTab(state: Partial<SetupTabState> = {}): void {
  known = null;
  transcripts.clear();
  incompleteReads.clear();
  set({ ...EMPTY, ...state });
}

/**
 * The setup in the address this tab opened with (`?setup=<id>`), read once:
 * while it is not known whether it puts the Studio in setup mode, setup
 * mode is `arriving`. `undefined` until first read.
 */
let arrivingSetupId: string | null | undefined;

function arrivalSetupId(): string | null {
  if (arrivingSetupId === undefined) {
    const id =
      typeof window === "undefined" ? null : setupIdOf(window.location.href);
    // Known to be over: nothing to wait for before the Studio is drawn.
    arrivingSetupId = id !== null && setupKnownDone(id) ? null : id;
  }
  return arrivingSetupId;
}

/** For tests and stories: the setup the tab arrived with. */
export function setArrivalSetupId(id: string | null): void {
  arrivingSetupId = id;
  for (const listener of listeners) listener();
}

/**
 * How long the setup's frame waits to know before the Studio opens as it
 * would without a setup: past the thread's own wait (`THREAD_TIMEOUT_MS`).
 */
export const ARRIVAL_TIMEOUT_MS = 12_000;
let arrivalTimer: ReturnType<typeof setTimeout> | null = null;

/** Content answered for the setup in the address (`useThreadInChat`). */
export function noteSetupAnswered(): void {
  if (!tab.setupAnswered) set({ ...tab, setupAnswered: true });
}

/** Whether it is known where this Studio is: `useProposalsBar`. */
export function reportStudioLocated(located: boolean): void {
  if (tab.located !== located) set({ ...tab, located });
}

const StepJson = z.object({
  id: z.string().min(1),
  doing: z.string().min(1),
  done: z.string().min(1),
  detail: z.string().nullish(),
});

/** What `report_build_steps` is called with: the plan, or one step done. */
const ReportJson = z.union([
  z.object({ steps: z.array(StepJson).min(1).max(12) }),
  z.object({ done: z.string().min(1), detail: z.string().nullish() }),
]);

/** A `report_build_steps` call's arguments; `null` for ones it refuses. */
export function readBuildReport(args: unknown): BuildReport | null {
  const parsed = ReportJson.safeParse(args);
  return parsed.success ? reportOf(parsed.data) : null;
}

/**
 * A `report_build_steps` call: the plan, which replaces any plan before it,
 * or a step done. Called live by the tool, and again for each call in the
 * transcript when a chat is read after a reload, so it must not care
 * whether it saw a call before.
 */
export function reportBuildSteps(
  args: unknown,
  /** The session of the turn that calls it. */
  sessionId: string | null = null,
): BuildStepsAnswer {
  if (isElsewhere(sessionId)) {
    return {
      success: false,
      error:
        "This chat is not the one that builds the first version, so there are no steps to report here. Go on without this tool.",
    };
  }
  noteBuildWork(sessionId);
  const report = readBuildReport(args);
  if (report === null) {
    return {
      success: false,
      error:
        'Call it with the plan, { "steps": [{ "id", "doing", "done", "detail"? }] } (one to twelve steps), or with one step done, { "done": "<id>", "detail"? }.',
    };
  }
  const { progress, answer } = applyReport(tab.build, report);
  if (progress !== tab.build) set({ ...tab, build: progress });
  return answer;
}

/**
 * A turn in `sessionId` works on the first version, so it is one that builds
 * it, whoever asked for it in whatever words. After one that ended, it
 * is a new one, and how it ends is what counts from here.
 */
function noteBuildWork(sessionId: string | null): void {
  if (tab.awaitingFirstTurn) return;
  if (tab.buildingTurn === null || tab.firstTurn === null) return;
  seenTurns += 1;
  set({
    ...tab,
    buildingTurn: {
      ...newestTurn(sessionId),
      needsSteps: leavesSteps(tab.buildingTurn.needsSteps, tab.firstTurn),
    },
    firstTurn: null,
  });
}

/**
 * One of the assistant's calls, live, in the chat it is made in. While the
 * first version is not ready, one that changes the code is work on it, asked
 * for in the person's own words: with every step reported before the turn
 * failed, or before what it made could not be built, there is nothing left to
 * report, and "fix it" is only code.
 */
export function noteBuildCall(
  name: string,
  args: unknown,
  sessionId: string,
): void {
  if (partOf(sessionId) === -1 || firstVersionOver()) return;
  if (editsCode(name, args)) noteBuildWork(sessionId);
}

/** Found ready, here or before: code changed after that is not a part of it. */
function firstVersionOver(): boolean {
  return tab.readyHere || threadOfTab()?.setup.firstVersion?.status === "ready";
}

/** Whether a call changes the site's code: what it was given may be unknown. */
function editsCode(name: string, args: unknown): boolean {
  return changesCode(name, { ...(typeof args === "object" ? args : null) });
}

/** Whether a turn that ended so leaves the next one steps to do. */
function leavesSteps(
  needsSteps: boolean,
  outcome: TurnOutcome | null,
): boolean {
  return needsSteps || outcome?.status !== "ok";
}

/**
 * The steps again, from a chat read after a reload: each `report_build_steps`
 * call in it, in order. Only for the thread's first session, which is the
 * one that built the first version.
 */
export function replayBuildSteps(
  entries: readonly { kind: string; name?: string; arguments?: unknown }[],
): void {
  const reports: BuildEvent[] = [];
  for (const entry of entries) {
    // What it did besides reporting moves the bar between two steps.
    if (
      entry.kind === "tool_result" &&
      entry.name !== REPORT_BUILD_STEPS_TOOL.name
    ) {
      reports.push({ acted: true });
      continue;
    }
    if (
      entry.kind !== "tool_call" ||
      entry.name !== REPORT_BUILD_STEPS_TOOL.name
    ) {
      continue;
    }
    const report = readBuildReport(entry.arguments);
    if (report !== null) reports.push(report);
  }
  // Forward only: a transcript behind what this tab saw adds, never takes.
  const build = replayed(tab.build, reports);
  if (build !== tab.build) set({ ...tab, build });
}

/** One of the assistant's calls ended while it builds: the bar moves on. */
export function noteBuildAction(): void {
  const build = applyAction(tab.build);
  if (build !== tab.build) set({ ...tab, build });
}

/** What Try again sends: the brief is in the chat already. */
export const CARRY_ON_BUILDING =
  "Carry on building the first version from my prompt.";

/**
 * Try again's message to the assistant, from the card, the pill or the chat.
 * Where what it made could not be built, it is told why: building the same
 * code again would only fail the same way.
 */
export function carryOnMessage(buildError: string | null): string {
  if (buildError === null) return CARRY_ON_BUILDING;
  return `${CARRY_ON_BUILDING} The preview could not be built. This is the error:\n\n${buildError}\n\nFind what causes it and fix it.`;
}

/**
 * The setup's sessions as far as this tab has read them. A transcript only
 * grows, so of two reads the one that reaches further is the newer, whichever
 * came first.
 */
const transcripts = new Map<string, SetupTranscript>();

/** How many times each part was read without all of it being there. */
const incompleteReads = new Map<string, number>();

/** A chat's transcript, as `GET .../transcript` answers it. */
export type SetupTranscript = {
  /**
   * `false` when a question of the chat is not in it: being written this
   * moment, or never written. Any question in it may then not be the one it
   * looks to be -- the first one there is not known to be the brief.
   */
  complete: boolean;
  entries: readonly AITranscriptEntry[];
};

function lastSeq(entries: readonly AITranscriptEntry[]): number {
  return entries.reduce((last, entry) => Math.max(last, entry.seq), 0);
}

/** What this tab has read of the setup's conversation, in order. */
export function setupEntriesRead(): AITranscriptEntry[] {
  return (threadOfTab()?.segments ?? []).flatMap(
    (segment) => transcripts.get(segment.sessionId)?.entries ?? [],
  );
}

/** Whether this tab has read `sessionId`, as a part of the setup. */
export function setupSessionRead(sessionId: string): boolean {
  return tab.partsRead.has(sessionId);
}

/**
 * A session was read (`useAI`, for every one it reads). When it is a part of
 * the setup's conversation, the build's steps and how the turn that builds
 * the first version went are taken from the whole of it, as far as it is
 * read: Try again runs in whichever part the chat is in.
 *
 * `transcript` is `null` where content keeps none: there is nothing more to
 * learn of that part. One that is not `complete` tells the steps and not the
 * turns, and counts as read once it has been that way as many times as it is
 * asked for: until then, what is missing may be on its way. `turnsSeen` is {@link setupTurnsSeen} from
 * before it was asked for. Returns the entries of the conversation in order,
 * or `null` for a chat that is not the setup's.
 */
export function replaySetupSession(
  sessionId: string,
  transcript: SetupTranscript | null,
  turnsSeen: number,
): AITranscriptEntry[] | null {
  if (partOf(sessionId) === -1) return null;
  const before = transcripts.get(sessionId);
  if (
    transcript !== null &&
    (before === undefined ||
      lastSeq(transcript.entries) >= lastSeq(before.entries))
  ) {
    transcripts.set(sessionId, transcript);
  }
  const all = setupEntriesRead();
  replayBuildSteps(all);
  replayBuildingTurn(turnsSeen);
  // Last, so the part is never read without what it says.
  const whole = transcript?.complete === true;
  if (transcript !== null && !whole) {
    const reads = (incompleteReads.get(sessionId) ?? 0) + 1;
    incompleteReads.set(sessionId, reads);
    if (reads < RETRY_ATTEMPTS) return all;
  }
  if (
    whole ? tab.partsRead.get(sessionId) !== true : !setupSessionRead(sessionId)
  ) {
    set({
      ...tab,
      partsRead: new Map([...tab.partsRead, [sessionId, whole]]),
    });
  }
  return all;
}

/**
 * The latest turn that builds the first version, from the transcripts: for
 * one that ended with no tab to see it -- closed, or between two reloads --
 * and for one another tab sent. Without this the Studio waited for an end
 * that had already been, and a build that stopped had lost its Try again.
 *
 * A turn further on than the one this tab knows replaces it, ended or not.
 * One this tab saw live has no place in the conversation until it is read, so
 * there `turnsSeen` tells an answer that can have it from one asked for
 * before it. The same end keeps this tab's words for it, which are better
 * than the log's.
 */
function replayBuildingTurn(turnsSeen: number): void {
  if (tab.awaitingFirstTurn) return;
  const latest = latestBuildingTurn();
  if (latest === null) return;
  const { at, needsSteps } = latest;
  const known = tab.buildingTurn;
  const outcome = latest.outcome ?? unloggedEnd(latest, turnsSeen);
  const placed = { sessionId: at.sessionId, at, after: null, needsSteps };
  if (known !== null && known.at !== null) {
    if (isAfter(at, known.at)) {
      set({ ...tab, buildingTurn: placed, firstTurn: outcome });
    } else if (!isAfter(known.at, at)) {
      // What the log says of this turn, over what was made of its silence.
      const said =
        tab.firstTurn === null ||
        (latest.outcome !== null &&
          latest.outcome.status !== tab.firstTurn.status);
      const firstTurn = said ? (outcome ?? tab.firstTurn) : tab.firstTurn;
      // Known better once the part before it is read.
      if (firstTurn !== tab.firstTurn || needsSteps !== known.needsSteps) {
        set({ ...tab, firstTurn, buildingTurn: placed });
      }
    }
    return;
  }
  if (known !== null) {
    if (turnsSeen !== seenTurns) return;
    if (known.after !== null && !isAfter(at, known.after)) return;
    // From a part before the one it ran in.
    if (
      known.sessionId !== null &&
      partOf(at.sessionId) < partOf(known.sessionId)
    ) {
      return;
    }
  }
  set({
    ...tab,
    buildingTurn: placed,
    firstTurn:
      outcome !== null && outcome.status === tab.firstTurn?.status
        ? tab.firstTurn
        : outcome,
  });
}

/**
 * How a turn ended that the transcript has no end of: as this tab saw it
 * since the transcript was asked for; or lost, when nobody is at work on it
 * -- the content service went down under it -- so there is Try again rather
 * than a build that never ends. `null` while it may still run.
 */
function unloggedEnd(
  turn: BuildingTurnRead,
  turnsSeen: number,
): TurnOutcome | null {
  const { sessionId } = turn.at;
  if (lastEndedAt > turnsSeen && tab.lastEnded?.sessionId === sessionId) {
    return tab.lastEnded.outcome;
  }
  const idle =
    turnsSeen === seenTurns &&
    !tab.turnRunning &&
    tab.watched?.sessionId === sessionId &&
    !tab.watched.running;
  return idle || turn.passed
    ? { status: "failed", reason: stoppedWords("disconnected") }
    : null;
}

/** Which part of the setup's conversation `sessionId` is; -1 for none. */
function partOf(sessionId: string): number {
  return (threadOfTab()?.segments ?? []).findIndex(
    (segment) => segment.sessionId === sessionId,
  );
}

/** Whether `sessionId` is another chat than the setup's conversation. */
function isElsewhere(sessionId: string | null): boolean {
  return (
    sessionId !== null && threadOfTab() !== null && partOf(sessionId) === -1
  );
}

/** Whether `a` comes after `b` in the setup's conversation. */
function isAfter(a: TurnPosition, b: TurnPosition): boolean {
  return a.sessionId === b.sessionId
    ? a.seq > b.seq
    : partOf(a.sessionId) > partOf(b.sessionId);
}

/**
 * Counts what this tab saw of turns: one sent, started or ended, and content
 * saying that none runs.
 */
let seenTurns = 0;

/** {@link seenTurns} as `lastEnded` ended. */
let lastEndedAt = 0;

/** How many turns this tab saw: for {@link replaySetupSession}. */
export function setupTurnsSeen(): number {
  return seenTurns;
}

/** A turn that builds the first version, as the transcripts have it. */
type BuildingTurnRead = {
  at: TurnPosition;
  needsSteps: boolean;
  /** `null` with no end in the transcript. */
  outcome: TurnOutcome | null;
  /** The person asked for something else after it, so it is over. */
  passed: boolean;
};

/**
 * The last of the turns that build the first version: the brief's, which is
 * the conversation's first, every Try again's, any other that reports the
 * build's steps, and one that changes the code while it is not ready: after
 * one that did not finish, or whose code could not be built.
 */
function latestBuildingTurn(): BuildingTurnRead | null {
  const over = firstVersionOver();
  let latest: BuildingTurnRead | null = null;
  const segments = threadOfTab()?.segments ?? [];
  segments.forEach(({ sessionId }, index) => {
    let turn: (BuildingTurnRead & { turnId: string }) | null = null;
    let first = index === 0;
    const transcript = transcripts.get(sessionId);
    if (transcript?.complete !== true) return;
    for (const entry of transcript.entries) {
      if (entry.kind === "user" && entry.from === "person") {
        if (latest !== null) latest.passed = true;
        const asked = first || saysCarryOn(entry.content);
        turn = {
          turnId: entry.turnId,
          at: { sessionId, seq: entry.seq },
          needsSteps: false,
          outcome: null,
          passed: false,
        };
        if (asked) latest = turn;
        first = false;
      } else if (turn === null || entry.turnId !== turn.turnId) {
        continue;
      } else if (
        entry.kind === "tool_call" &&
        (entry.name === REPORT_BUILD_STEPS_TOOL.name ||
          // As `noteBuildCall` has it.
          (latest !== null &&
            (latest.outcome?.status !== "ok" || !over) &&
            editsCode(entry.name, entry.arguments)))
      ) {
        if (latest !== turn) {
          turn.needsSteps = leavesSteps(
            latest?.needsSteps ?? false,
            latest?.outcome ?? null,
          );
          latest = turn;
        }
      } else if (entry.kind === "turn_ended") {
        turn.outcome =
          entry.reason === "done"
            ? { status: "ok" }
            : { status: "failed", reason: stoppedWords(entry.reason) };
      }
    }
  });
  return latest;
}

function saysCarryOn(
  content: string | readonly { type: string; text?: string }[],
): boolean {
  return typeof content === "string"
    ? content.includes(CARRY_ON_BUILDING)
    : content.some(
        (part) =>
          part.type === "text" && part.text?.includes(CARRY_ON_BUILDING),
      );
}

export const BUILD_STOPPED = "The build was stopped.";
export const BUILD_INCOMPLETE =
  "Some of the first version is still to be made.";
export const BUILD_FAILED = "What the assistant made could not be built.";
export const BRIEF_NOT_SENT =
  "Your prompt has not been sent to the assistant yet.";

/** Why a turn ended early, by the reason content's log keeps. */
function stoppedWords(reason: string): string {
  switch (reason) {
    case "cancelled":
      return BUILD_STOPPED;
    case "disconnected":
      return "The connection to the assistant was lost while it was building.";
    case "max_iterations":
      return "It took more steps than the assistant may take in one go.";
    case "refused":
      return "The assistant declined to go on.";
    default:
      return "The assistant ran into a problem while it was building.";
  }
}

/** A call's arguments, as the reducer takes them. */
function reportOf(report: z.infer<typeof ReportJson>): BuildReport {
  return "steps" in report
    ? {
        steps: report.steps.map((step) => ({
          id: step.id,
          doing: step.doing,
          done: step.done,
          detail: step.detail ?? null,
        })),
      }
    : { done: report.done, detail: report.detail ?? null };
}

/**
 * The brief was sent from this tab, or sent again by Try again: the next
 * turn of this tab's to end is the first one, and how it ends decides.
 */
export function noteFirstTurnSent(): void {
  seenTurns += 1;
  set({
    ...tab,
    firstTurn: null,
    awaitingFirstTurn: true,
    lastEnded: null,
    buildingTurn: newestTurn(null),
  });
}

/** A turn that just started, after the one known. */
function newestTurn(
  sessionId: string | null,
): NonNullable<SetupTabState["buildingTurn"]> {
  const known = tab.buildingTurn;
  return {
    sessionId,
    at: null,
    after: known?.at ?? known?.after ?? null,
    needsSteps: false,
  };
}

/**
 * A turn of this tab's ended, sent here or taken over after a reload:
 * `useAI`, for every one, with the chat's session. The first one after
 * {@link noteFirstTurnSent} is the one that builds the first version. With no
 * such turn known yet, see `lastEnded`.
 */
export function noteTurnEnded(
  outcome: TurnOutcome,
  sessionId: string | null,
): void {
  seenTurns += 1;
  lastEndedAt = seenTurns;
  const { buildingTurn, watched } = tab;
  // A chat has one turn at a time, so while the one that builds the first
  // version runs in this session, it is that one.
  const builds =
    !isElsewhere(sessionId) &&
    (tab.awaitingFirstTurn ||
      (buildingTurn !== null &&
        (buildingTurn.sessionId ?? sessionId) === sessionId &&
        tab.firstTurn === null));
  set({
    ...tab,
    lastEnded: { sessionId, outcome },
    watched:
      watched !== null && watched.sessionId === sessionId
        ? { ...watched, running: false }
        : watched,
    ...(builds
      ? {
          firstTurn: outcome,
          awaitingFirstTurn: false,
          buildingTurn: buildingTurn && { ...buildingTurn, sessionId },
        }
      : {}),
  });
}

/** Asks for the assistant again; `reportAssistantUnavailable`'s. */
let retryAssistant: () => void | Promise<boolean | void> = () => {};

/**
 * Whether the assistant can build, and what asks for it again: the chat,
 * which holds the connection, as it changes.
 */
export function reportAssistantUnavailable(
  unavailable: AssistantUnavailable | null,
  /** Resolves to whether it was answered, where that can be told. */
  retry: () => void | Promise<boolean | void>,
): void {
  retryAssistant = retry;
  if (JSON.stringify(tab.unavailable) !== JSON.stringify(unavailable)) {
    set({ ...tab, unavailable });
  }
}

/**
 * Try again, where the assistant could not start. Resolves to whether it was
 * answered: when not, whatever stopped it may be gone all the same.
 */
export async function askForAssistantAgain(): Promise<boolean> {
  return (await retryAssistant()) !== false;
}

/**
 * The connection was lost while a turn of this tab's ran in `sessionId`, and
 * content says none runs there now: its end went by unseen. It is in the
 * chat's transcript, which counts for the turn from here
 * ({@link replaySetupSession}); one that has no end there either is settled
 * by {@link settleMissedEnd}.
 */
export function noteTurnEndMissed(sessionId: string): void {
  if (!tab.awaitingFirstTurn) return;
  seenTurns += 1;
  set({
    ...tab,
    awaitingFirstTurn: false,
    buildingTurn: { ...(tab.buildingTurn ?? newestTurn(null)), sessionId },
  });
}

/** Whether how the turn that builds it ended, in `sessionId`, is not known. */
export function setupTurnOpen(sessionId: string): boolean {
  return (
    tab.buildingTurn?.sessionId === sessionId &&
    tab.firstTurn === null &&
    partOf(sessionId) !== -1
  );
}

/** After {@link noteTurnEndMissed}, with no end in the transcript: lost. */
export function settleMissedEnd(sessionId: string): void {
  if (!setupTurnOpen(sessionId)) return;
  noteTurnEnded(
    { status: "failed", reason: stoppedWords("disconnected") },
    sessionId,
  );
}

/**
 * An event of a turn from another tab in the open chat (`ai_watched`): Try
 * again pressed there makes the end this tab knows a thing of the past, and
 * how that turn ends is what counts.
 */
export function noteWatchedTurn(
  event: AIWatchedMessage["event"],
  sessionId: string,
): void {
  switch (event.type) {
    case "ai_turn_started": {
      const builds =
        !tab.awaitingFirstTurn &&
        saysCarryOn(event.message) &&
        partOf(sessionId) !== -1;
      if (builds) seenTurns += 1;
      set({
        ...tab,
        watched: { sessionId, running: true },
        ...(builds
          ? { buildingTurn: newestTurn(sessionId), firstTurn: null }
          : {}),
      });
      return;
    }
    case "ai_tool_activity":
      if (
        event.name === REPORT_BUILD_STEPS_TOOL.name &&
        partOf(sessionId) !== -1
      ) {
        noteBuildWork(sessionId);
      }
      noteBuildCall(event.name, event.arguments, sessionId);
      return;
    case "ai_response":
      if (!tab.awaitingFirstTurn) noteTurnEnded({ status: "ok" }, sessionId);
      return;
    case "ai_error":
    case "ai_cancelled":
      if (!tab.awaitingFirstTurn) {
        noteTurnEnded(
          {
            status: "failed",
            reason: event.type === "ai_error" ? event.message : BUILD_STOPPED,
          },
          sessionId,
        );
      }
      return;
    case "ai_turn_ended":
      reportWatched({ sessionId, running: false });
      return;
    default:
      return;
  }
}

/**
 * Whether a turn runs in the open chat, as content answers a tab that starts
 * to watch it (`ai_watching`); `null` once it no longer does.
 */
export function reportWatched(watched: SetupTabState["watched"]): void {
  if (
    tab.watched?.sessionId !== watched?.sessionId ||
    tab.watched?.running !== watched?.running
  ) {
    // What is read from now on has the end of any turn that ran before.
    if (watched?.running === false) seenTurns += 1;
    set({ ...tab, watched });
  }
}

/**
 * Whether a turn runs in the open chat, `sessionId`: `useAI`, as either
 * changes. Another chat than the setup's works on something else, and holds
 * nothing back here.
 */
export function reportSetupTurnRunning(
  running: boolean,
  sessionId: string | null = null,
): void {
  // A new chat has no session yet: whether the setup's was left says it.
  const elsewhere =
    sessionId === null
      ? threadOfTab() !== null && conversationThread() === null
      : isElsewhere(sessionId);
  const turnRunning = running && !elsewhere;
  if (tab.turnRunning !== turnRunning) set({ ...tab, turnRunning });
}

/** The prompt card was closed: here at once, and on every tab after. */
export function closeSetupCard(setupId: string): void {
  if (!tab.closedHere) set({ ...tab, closedHere: true });
  tellContent(setupId, { closed: true });
}

/**
 * On from a first version that stopped, in the assistant: the setup is over
 * without it, for good. The Studio is an ordinary proposal's from here, with
 * what was built and the conversation, and the next open is one too. Known
 * in this browser at once, since the assistant that cannot be reached is
 * also the way to content; content is told when it can be, now or on the
 * next open (`tellOver`).
 */
export function leaveSetup(setupId: string): void {
  rememberSetupLeft(setupId);
  if (tab.left !== setupId) set({ ...tab, left: setupId });
}

/** Whether the person went on without setup `id` (`leaveSetup`), now or before. */
export function setupDismissed(id: string): boolean {
  return tab.left === id || setupWasLeft(id);
}

/** Content is told that a setup the person left is over: `SetupModeDriver`. */
export function noteSetupLeft(setupId: string): void {
  tellContent(setupId, { closed: true, firstVersion: "ready" });
}

/** The first version is ready: here at once, and for content, once. */
export function noteSetupReady(setupId: string): void {
  if (tab.readyHere) return;
  set({ ...tab, readyHere: true });
  tellContent(setupId, { firstVersion: "ready" });
}

/**
 * Tells content, until it has it: this is all that keeps the setup from
 * being gone through again on the next open. Asked once, a socket that
 * dropped at that moment left the site "building" for content, and the next
 * open announced it ready again. Content keeps each once and only forward,
 * so telling it twice is the same as once.
 */
function tellContent(setupId: string, update: SetupUpdate): void {
  retryWithBackoff(
    async () => {
      if ((await writeSetup(setupId, update)) === null) {
        throw new Error("Content did not answer for the setup");
      }
    },
    { isTransient: () => true },
  ).catch((error) => {
    // The next open finds the same, and tells it again.
    Internal.log.debug("Could not tell content about the setup", error);
  });
}

/** The card is open where the site got ready, with what to go on with. */
export function noteReadyOnCard(): void {
  if (!tab.readyOnCard) set({ ...tab, readyOnCard: true });
}

/** What the Studio shows, in setup mode or not. */
export type SetupMode =
  | { kind: "off" }
  /**
   * The address names a setup, and it is not known yet whether it puts
   * the Studio in setup mode: the proposal's own read, or content's answer
   * for the setup, has not come. Only the setup's frame is drawn.
   */
  | { kind: "arriving" }
  | {
      kind: "on";
      setupId: string;
      /** The proposal the first version is built in: where the Studio is. */
      proposal: string;
      brief: string;
      picture: { name: string; dataUrl: string } | null;
      /** The prompt card is over the preview. */
      cardOpen: boolean;
      /**
       * `failed`: the first turn ended with an error, or the assistant
       * cannot start (`unavailable`). The person can try again, or go on by
       * themselves: nothing is held back any more (`firstVersionBuilding`).
       * Nothing of it is the server's.
       */
      status: "building" | "ready" | "failed";
      steps: BuildStepView[];
      /**
       * How much of the bar is full, 0 to 1. Never goes down within a
       * setup (`buildProgress.ts`), and is 1 once ready.
       */
      progress: number;
      /**
       * The step being worked on: `index` is how many are done, so "Step
       * n of N" never counts down even when the plan grows.
       */
      current: { index: number; total: number; doing: string } | null;
      /** Why the first turn failed, in the assistant's words. */
      failure: string | null;
      /** `failed` because the assistant cannot build: why. */
      unavailable: AssistantUnavailable | null;
      /** `failed`, and a turn runs again: the person asked for something. */
      carryingOn: boolean;
      /**
       * The assistant has done its part, and only the preview's build is
       * waited for, which does not need it: whether it can be reached says
       * nothing of the first version.
       */
      previewAlone: boolean;
      /**
       * `failed` because what the assistant made could not be built: the
       * builder's own words, for "Details" and for the assistant.
       */
      buildError: string | null;
      /**
       * The same words, whatever it stopped for: its last turn can fail too,
       * and is then what is told of first.
       */
      previewError: string | null;
      /**
       * Ready by what this tab saw, and content not told yet: the Studio
       * tells it (`noteSetupReady`).
       */
      tellReady: boolean;
      /** Found ready by this tab, which told content. */
      readyHere: boolean;
      /** Ready was said on the card, with what to go on with. */
      readyOnCard: boolean;
      /** Left by the person, and content not told yet (`noteSetupLeft`). */
      tellOver: boolean;
    };

export type SetupModeInput = {
  setup: SetupForStudio | null;
  /** The proposal this Studio is in; `null` on the site. */
  here: string | null;
  tab: SetupTabState;
  /** The proposal's first version is built, as the top bar knows it. */
  built: boolean;
  /**
   * The proposal's code is not served yet: being built, due a build,
   * installing, or failed (`codeOutstanding`). An older build does not
   * show the first version's changes.
   */
  updating: boolean;
  /** Why that code could not be built (`codeFailure`). */
  buildError?: string | null;
  /**
   * The person left the setup on an earlier open (`setupWasLeft`), whatever
   * content says: it may not have been told.
   */
  leftBefore?: boolean;
  /** The session that builds the first version: the thread's first. */
  firstSession: string | null;
  /** The sessions of the setup's conversation, in order. */
  sessions?: readonly string[];
  /** The setup in the address the tab opened with (`?setup=`), if any. */
  arrivingSetupId?: string | null;
  /** The brief has not gone, and where the chat is now it will not go. */
  briefStuck?: boolean;
};

/**
 * Setup mode, from what content keeps of the setup and what this tab saw:
 * on at the setup's proposal while content says the setup has a first
 * version (`firstVersion`), and off everywhere else -- on the site, at
 * another proposal, and for content that does not know first versions,
 * where the Studio opens as it did before.
 */
export function setupModeOf(input: SetupModeInput): SetupMode {
  const { setup, here, tab: state } = input;
  if (
    (input.arrivingSetupId ?? null) !== null &&
    !state.arrivalTimedOut &&
    (!state.located || !state.setupAnswered)
  ) {
    return { kind: "arriving" };
  }
  if (setup === null || setup.firstVersion === null || here === null) {
    return { kind: "off" };
  }
  const proposal = setup.firstVersion.proposal ?? setupProposalName(setup);
  if (proposal !== here) return { kind: "off" };
  const plan = state.build.plan ?? [];
  const finishedSteps = state.build.finished;
  /*
   * How the turn that builds it ended. With no transcript to say which turn
   * that is, the last one seen to end in the session that builds it.
   */
  const firstTurn =
    state.firstTurn ??
    (state.buildingTurn === null &&
    !state.awaitingFirstTurn &&
    state.lastEnded !== null &&
    input.firstSession !== null &&
    state.lastEnded.sessionId === input.firstSession
      ? state.lastEnded.outcome
      : null);
  /** Another tab's turn is at work, in a part of this conversation. */
  const watchedRuns =
    state.watched?.running === true &&
    (input.sessions?.includes(state.watched.sessionId) ?? true);
  /** A turn is at work, in this tab or another. */
  const working = state.awaitingFirstTurn || state.turnRunning || watchedRuns;
  const allDone =
    plan.length > 0 && plan.every((step) => finishedSteps.has(step.id));
  const landed = input.built && !input.updating;
  const readyOnServer = setup.firstVersion.status === "ready";
  const left = state.left === setup.id || input.leftBefore === true;
  /*
   * Ready is told to content and is for good, so it is not said on less than
   * the whole conversation: a part not read yet can have a Try again after
   * the turn known. One seen live has nothing after it.
   */
  const sessions = input.sessions ?? [];
  const known = state.buildingTurn;
  const later =
    known === null
      ? sessions
      : known.at === null
        ? []
        : sessions.slice(sessions.indexOf(known.at.sessionId) + 1);
  const allRead = later.every((each) => state.partsRead.has(each));
  /** One of them cannot say which turns were in it, so the steps have to. */
  const unsaid =
    allRead && later.some((each) => state.partsRead.get(each) === false);
  /*
   * The turn that builds it did, to the end. A turn that failed or was
   * stopped did not, whatever steps it reported. Only where no turn is known
   * to build it -- content that keeps no transcript, or not all of it -- do
   * its steps say so; with steps left and nobody at work, it stopped.
   */
  const incomplete =
    !allDone &&
    (firstTurn !== null
      ? firstTurn.status === "ok" && (known?.needsSteps === true || unsaid)
      : known === null &&
        unsaid &&
        !working &&
        state.watched?.running === false);
  const finished =
    firstTurn !== null
      ? firstTurn.status === "ok" && !incomplete
      : known === null && allDone && !working;
  const readySeen = finished && landed && allRead && !watchedRuns;
  const ready = readyOnServer || state.readyHere || left || readySeen;
  /*
   * The assistant has more to do, and cannot. With its part over, and all of
   * the conversation read, only the preview's build is waited for, which does
   * not need it, unless that failed: then the assistant has to fix it. A turn
   * that runs has a model and is paid for, so neither is a reason while one
   * does.
   */
  const previewAlone =
    finished && allRead && (input.buildError ?? null) === null;
  const unavailable =
    !ready &&
    !previewAlone &&
    !(
      state.turnRunning &&
      (state.unavailable?.kind === "no-model" ||
        state.unavailable?.kind === "out-of-credits")
    )
      ? state.unavailable
      : null;
  /*
   * The assistant is done and what it made could not be built: waiting is
   * not going to make it ready, so it stopped here, with Try again. Not
   * while a turn runs, which may be the assistant fixing it.
   */
  const buildError = finished && !working ? (input.buildError ?? null) : null;
  const failure =
    firstTurn?.status === "failed"
      ? firstTurn.reason
      : incomplete
        ? BUILD_INCOMPLETE
        : buildError !== null
          ? BUILD_FAILED
          : input.briefStuck === true &&
              known === null &&
              !state.awaitingFirstTurn
            ? BRIEF_NOT_SENT
            : null;
  const status: "building" | "ready" | "failed" = ready
    ? "ready"
    : failure !== null || unavailable !== null
      ? "failed"
      : "building";
  const doingIndex =
    status === "ready"
      ? -1
      : plan.findIndex((step) => !finishedSteps.has(step.id));
  // Over without being finished: its steps say how far it came.
  const unfinished = left || firstTurn?.status === "failed" || incomplete;
  const shares = stepShares(state.build);
  const steps = plan.map(
    (step, index): BuildStepView => ({
      ...step,
      share: shares[index] ?? 0,
      detail: finishedSteps.get(step.id) ?? step.detail,
      state:
        (status === "ready" && !unfinished) || finishedSteps.has(step.id)
          ? "done"
          : index === doingIndex
            ? "doing"
            : "todo",
    }),
  );
  const doing = doingIndex >= 0 ? plan[doingIndex] : undefined;
  return {
    kind: "on",
    setupId: setup.id,
    proposal,
    brief: setup.brief,
    picture: setup.picture,
    cardOpen: !(setup.card?.closed === true || state.closedHere),
    status,
    steps,
    current:
      doing === undefined
        ? null
        : {
            index: Math.min(doneCount(state.build), plan.length - 1),
            total: plan.length,
            doing: doing.doing,
          },
    progress: status === "ready" ? 1 : shownFraction(state.build),
    failure: status === "failed" ? failure : null,
    unavailable,
    carryingOn:
      status === "failed" &&
      unavailable === null &&
      (state.turnRunning || watchedRuns),
    previewAlone,
    buildError: status === "failed" ? buildError : null,
    previewError:
      status === "failed" && !working ? (input.buildError ?? null) : null,
    tellReady:
      status === "ready" && !readyOnServer && !state.readyHere && !left,
    readyHere: state.readyHere,
    readyOnCard: state.readyOnCard,
    tellOver: left && !readyOnServer && !state.readyHere,
  };
}

/** Try again is on its way to the assistant, or it is not any more. */
export function noteAskingToBuild(asking: boolean): void {
  if (tab.askingToBuild !== asking) set({ ...tab, askingToBuild: asking });
}

const askingNow = () => tab.askingToBuild;

/** Whether it is: for every button that is Try again. */
export function useAskingToBuild(): boolean {
  return useSyncExternalStore(subscribeSetupTab, askingNow, askingNow);
}

/** Where the open chat is: `useThreadInChat`, as it moves. */
export function reportChatPhase(phase: SetupTabState["chatPhase"]): void {
  if (tab.chatPhase !== phase) set({ ...tab, chatPhase: phase });
}

/**
 * Whether a message for setup `setupId`'s first version, which stopped, can
 * go out in the open chat:
 *
 * - `there`: it is the setup's, in its code part.
 * - `coming`: it is the setup's, and not in that part yet. A message sent now
 *   would go to the content part it is leaving.
 * - `left`: it is another chat. The person opened one.
 * - `over`: there is nothing to ask. The person dismissed it, or it goes on.
 */
export type SetupChat = "there" | "coming" | "left" | "over";

export function setupChatNow(setupId: string): SetupChat {
  const mode = setupModeNow();
  if (
    mode.kind !== "on" ||
    mode.setupId !== setupId ||
    mode.status !== "failed" ||
    mode.carryingOn
  ) {
    return "over";
  }
  if (conversationThread()?.setup.id !== setupId) return "left";
  return tab.chatPhase === "code" ? "there" : "coming";
}

/** It, once it is not `coming` any more; `coming` after `timeoutMs`. */
export function whenSetupChat(
  setupId: string,
  timeoutMs: number,
): Promise<SetupChat> {
  const now = setupChatNow(setupId);
  if (now !== "coming") return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = (chat: SetupChat) => {
      clearTimeout(timer);
      stop();
      resolve(chat);
    };
    const look = () => {
      const chat = setupChatNow(setupId);
      if (chat !== "coming") done(chat);
    };
    // Everything the answer is made of: it can be over by the preview too.
    const stop = subscribeSetupMode(look);
    const timer = setTimeout(() => done(setupChatNow(setupId)), timeoutMs);
  });
}

/**
 * Whether the brief has not gone and is not going to: the chat, which sends
 * it (`useThreadInChat`), left the setup's conversation, or has no code mode
 * to build it with. Try again takes the chat back there, and the brief goes.
 */
function isBriefStuck(thread: ConversationThread | null): boolean {
  if (thread === null || thread.segments.length > 0) return false;
  const { proposal, triedIn } = codeModeState();
  const codeModeOff =
    proposal !== null && !proposal.on && triedIn === proposal.name;
  if (conversationThread() !== null && !codeModeOff) return false;
  return thread.setup.brief.trim() !== "" && !briefSent(thread.setup.id);
}

let last: {
  setup: SetupForStudio | null;
  segments: ConversationThread["segments"] | null;
  arriving: string | null;
  here: string | null;
  tab: SetupTabState;
  built: boolean;
  updating: boolean;
  buildError: string | null;
  briefStuck: boolean;
  mode: SetupMode;
} | null = null;

/**
 * Whether the thread's setup was left on an earlier open: read once per
 * setup, since leaving it on this one is the tab's own (`left`).
 */
let known: { id: string; left: boolean } | null = null;

function leftBefore(id: string): boolean {
  if (known?.id !== id) known = { id, left: setupWasLeft(id) };
  return known.left;
}

/**
 * Setup mode now, from the stores it is made of: the thread, this tab, the
 * proposal's facts and code mode. The same object while it says the same,
 * so a reader renders only when its answer moves.
 */
export function setupModeNow(): SetupMode {
  // The tab's thread, not only the chat's: New chat does not end setup mode.
  const thread = threadOfTab();
  const setup = thread?.setup ?? null;
  const segments = thread?.segments ?? null;
  const arriving = arrivalSetupId();
  const here = codeModeState().proposal?.name ?? null;
  const proposal =
    setup === null || setup.firstVersion === null
      ? null
      : (setup.firstVersion.proposal ?? setupProposalName(setup));
  const now = proposal === null ? null : proposalFactsNow(proposal);
  const built = now?.facts != null && (now.facts.built || now.facts.published);
  const updating = now?.updating === true;
  const buildError = now?.buildError ?? null;
  const briefStuck = isBriefStuck(thread);
  if (
    last !== null &&
    last.setup === setup &&
    last.segments === segments &&
    last.arriving === arriving &&
    last.here === here &&
    last.tab === tab &&
    last.built === built &&
    last.updating === updating &&
    last.buildError === buildError &&
    last.briefStuck === briefStuck
  ) {
    return last.mode;
  }
  const next = setupModeOf({
    setup,
    here,
    tab,
    built,
    updating,
    buildError,
    leftBefore: setup !== null && leftBefore(setup.id),
    firstSession: segments?.[0]?.sessionId ?? null,
    sessions: segments?.map((segment) => segment.sessionId) ?? [],
    arrivingSetupId: arriving,
    briefStuck,
  });
  const mode =
    last !== null && sameSetupMode(last.mode, next) ? last.mode : next;
  last = {
    setup,
    segments,
    arriving,
    here,
    tab,
    built,
    updating,
    buildError,
    briefStuck,
    mode,
  };
  return mode;
}

function subscribeSetupMode(listener: () => void): () => void {
  // The setup's frame does not wait for ever: see `ARRIVAL_TIMEOUT_MS`.
  if (arrivalTimer === null && arrivalSetupId() !== null) {
    arrivalTimer = setTimeout(() => {
      if (!tab.arrivalTimedOut) set({ ...tab, arrivalTimedOut: true });
    }, ARRIVAL_TIMEOUT_MS);
  }
  const stops = [
    subscribeSetupTab(listener),
    subscribeConversationThread(listener),
    subscribeProposalFacts(listener),
    subscribeCodeMode(listener),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

/**
 * Setup mode, for whatever shows it: the shell, the prompt card, the chat.
 * Every store it reads moves at the pace of the build -- a step done, the
 * card closed, the proposal built -- never with a field write.
 */
export function useSetupMode(): SetupMode {
  return useSyncExternalStore(subscribeSetupMode, setupModeNow, setupModeNow);
}

/**
 * One fact of setup mode, for a reader that renders only when it moves --
 * the top bar's hook, which renders the whole Studio.
 */
export function useSetupModeFact<T extends string | number | boolean | null>(
  select: (mode: SetupMode) => T,
): T {
  const read = () => select(setupModeNow());
  return useSyncExternalStore(subscribeSetupMode, read, read);
}

/**
 * Whether "Your site is ready" is still to be said: this tab found it ready.
 * Ready by content's word alone is a setup that is over -- a reload, another
 * tab, another day -- and the Studio is an ordinary proposal's, whatever
 * content has of the card.
 */
export function announcesReady(mode: SetupMode): boolean {
  return (
    mode.kind === "on" &&
    mode.status === "ready" &&
    (mode.tellReady || mode.readyHere)
  );
}

/**
 * Whether the first version is being built here, and has not stopped. The
 * Studio is an ordinary one meanwhile: nothing is locked for it.
 */
export function firstVersionBuilding(mode: SetupMode): boolean {
  return mode.kind === "on" && mode.status === "building";
}

/**
 * Whether there is no first version yet, being built or stopped: what the
 * assistant does in its session is still about it.
 */
export function firstVersionUnfinished(mode: SetupMode): boolean {
  return mode.kind === "on" && mode.status !== "ready";
}

function sameSetupMode(a: SetupMode, b: SetupMode): boolean {
  if (a.kind !== "on" || b.kind !== "on") return a.kind === b.kind;
  // The picture by reference: it is the setup's, and can be large.
  return (
    a.picture === b.picture &&
    JSON.stringify({ ...a, picture: null }) ===
      JSON.stringify({ ...b, picture: null })
  );
}

/**
 * The assistant's build steps, as the person sees them: on the prompt card,
 * in the canvas's header and in the chat. Offered while the first version
 * is built, with {@link SETUP_BUILD_PROMPT_SECTION}.
 */
export const REPORT_BUILD_STEPS_TOOL: AITool = {
  name: "report_build_steps",
  description:
    "Show the person how far the first version of their site has come. " +
    'First call it with the plan: { "steps": [{ "id", "doing", "done", "detail"? }] }, three to six steps in the order you will do them. ' +
    'Then, as you finish each step, call it with { "done": "<id>", "detail"? }, in the same reply as that step\'s last change.',
  parameters: {
    type: "object",
    properties: {
      steps: {
        type: "array",
        description:
          "The plan, before any change. Each step is a section of a page's body, or a whole page: never the header, the footer or the navigation.",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "Short and unique: 'hero'." },
            doing: {
              type: "string",
              description:
                "What the person reads while you work on it: 'Writing the hero'.",
            },
            done: {
              type: "string",
              description: "What it became, once done: 'Hero'.",
            },
            detail: {
              type: "string",
              description:
                "Optional: a few quiet words about it, 'Your shop photo, warm colours'.",
            },
          },
          required: ["id", "doing", "done"],
        },
      },
      done: {
        type: "string",
        description: "The id of the step you just finished.",
      },
      detail: {
        type: "string",
        description:
          "Optional, with done: what you made, in a few words: '4 bakes with prices'.",
      },
    },
  },
};

/**
 * What the assistant is told while the first version is built: the brief
 * is a prompt for a new site, the person watches it take shape, and the
 * steps go through {@link REPORT_BUILD_STEPS_TOOL}.
 */
export const SETUP_BUILD_PROMPT_SECTION = `

## Building the first version
This conversation started on val.build. The person's first message is their prompt for a new site, and the site in this proposal is a pre-made starting point that was picked, named and coloured for it. Your first job is to make it the site they asked for: its first version. The person is watching it take shape, so build it in one go, without asking questions: where the prompt says nothing, choose what suits the site.
- Plan first. Before any change, call report_build_steps with the plan: three to six steps, in the order you will do them. Each step is a section of a page's body, or a whole page -- "Writing the hero", "Adding the menu", "Writing the wedding cakes page" -- never the header, the footer or the navigation, which the starting point has. \`doing\` is what the person reads while you work on it, \`done\` is what it became ("Hero"), and \`detail\` is a few quiet words about it.
- As you finish each step, call report_build_steps with { "done": "<id>" } in the same reply as the step's last change, with a \`detail\` that says what you made if it helps.
- When every step is done, end your turn with a short message: what the site has now, and that they can change anything by clicking it, or by asking you. The Studio updates the preview by itself when you are done, and nothing is live until they press Publish.
- The person can write while you build. What they ask is for after the first version, unless it changes what you are building: then build it in. They can also edit the site themselves meanwhile: keep what they changed.`;

/**
 * Whether there is no first version here yet: what the assistant is offered
 * and told, also when it is asked to carry on where it stopped.
 */
export function setupBuildingNow(): boolean {
  return firstVersionUnfinished(setupModeNow());
}
