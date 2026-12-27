import { useSyncExternalStore } from "react";
import type { AITranscriptEntry } from "@valbuild/shared/internal";
import {
  proposalBuildState,
  subscribeProposalBuild,
} from "../proposals/proposalBuildStore";
import { proposalBuildProgress } from "../proposals/proposalBuildProgress";
import {
  NO_PROGRESS,
  applyReport,
  doingStep,
  filledFraction,
  leadShare,
  type BuildProgress,
} from "./buildProgress";
import { threadOfTab, type SetupProgress } from "./conversationThread";
import {
  noteBuildAction,
  readBuildReport,
  replayBuildSteps,
  replaySetupSession,
  setupBuildingNow,
  setupEntriesRead,
  setupTabState,
  subscribeSetupTab,
  type SetupTranscript,
} from "./setupMode";
import { withSnapshot, type TurnSnapshot } from "./transcriptMessages";
import { randomUUID } from "../utils/randomUUID";
import type { AIServerMessage, AIWatchedMessage } from "./useAIWebSocket";
import { callPaths, callWords, firstSentence } from "./setupWords";

/**
 * What the assistant does while it builds the first version, one line per
 * thing: the small window in the prompt card, which is there so that a
 * person who waits can always see that something is going on
 * (`docs/plans/onboarding-setup-mode.md`).
 *
 * - **Made of what already arrives.** The turn's events on the assistant's
 *   socket, and the proposal's build. Nothing is asked for, and nothing is
 *   made up: a line is there because something happened.
 * - **One way in.** `useAI` turns a live event into a {@link SetupLogEvent},
 *   and a transcript read after a reload is turned into the same events and
 *   goes through the same reducer, so the window says the same after it.
 * - **Quiet.** Text and thinking arrive many times a second and change
 *   nothing until a line does, so a reader renders when a line does. When
 *   something last arrived is kept beside the log and is not told of
 *   (`lastHeardAt`): the card reads it on its own clock.
 */

/** Something that happened, live or from the transcript. */
export type SetupLogEvent =
  /** The assistant wrote some of its answer. */
  | { type: "text"; chunk: string }
  /** What it was writing is whole: it went on to something else. */
  | { type: "text-ended" }
  /** A call it is still writing (`ai_tool_call_progress`). */
  | { type: "call-writing"; id: string; name: string; paths: string[] }
  /** That call came to nothing. */
  | { type: "call-dropped"; id: string }
  | { type: "call"; id: string; name: string; arguments: unknown }
  | { type: "call-ended"; id: string; ok: boolean }
  | { type: "turn-ended"; ok: boolean };

export type SetupLogEntry =
  | {
      kind: "call";
      id: string;
      name: string;
      paths: string[];
      /** `stopped`: its turn ended before it did. */
      state: "running" | "done" | "failed" | "stopped";
      /** When it began here; `null` for one from the transcript. */
      since: number | null;
    }
  /** A sentence of the assistant's own. */
  | { kind: "said"; id: string; text: string }
  | { kind: "planned"; id: string; steps: number }
  /** A step of the plan done, in the plan's words: "Hero". */
  | { kind: "finished"; id: string; step: string; text: string };

export type SetupLog = {
  entries: SetupLogEntry[];
  /** When the last line came or changed; `null` when it is not known. */
  changedAt: number | null;
  /**
   * What the assistant is writing now, until its first sentence is whole;
   * `null` when that sentence is a line already, or nothing is written.
   */
  writing: string | null;
  /** The build's steps as the reports so far have them. */
  build: BuildProgress;
};

export const EMPTY_LOG: SetupLog = {
  entries: [],
  changedAt: null,
  writing: "",
  build: NO_PROGRESS,
};

/** One event, applied. The same `entries` when no line changed. */
export function logged(
  log: SetupLog,
  event: SetupLogEvent,
  now: number | null,
): SetupLog {
  switch (event.type) {
    case "text": {
      if (log.writing === null) return log;
      return said({ ...log, writing: log.writing + event.chunk }, false, now);
    }
    case "text-ended":
      return ended(log, now);
    case "call-writing": {
      // A step being reported is no line: the whole call says which.
      if (event.name === "report_build_steps") return ended(log, now);
      const at = log.entries.findIndex((entry) => isCall(entry, event.id));
      const before = at === -1 ? undefined : log.entries[at];
      if (before === undefined) {
        return withLine(ended(log, now), now, {
          kind: "call",
          id: event.id,
          name: event.name,
          paths: event.paths,
          state: "running",
          since: now,
        });
      }
      if (before.kind !== "call" || before.state !== "running") return log;
      if (event.paths.length === 0 || same(before.paths, event.paths)) {
        return log;
      }
      return withEntryAt(log, at, { ...before, paths: event.paths }, now);
    }
    case "call-dropped": {
      const entries = log.entries.filter((entry) => !isCall(entry, event.id));
      return entries.length === log.entries.length
        ? log
        : { ...log, entries, changedAt: now };
    }
    case "call": {
      const base = ended(log, now);
      if (event.name === "report_build_steps") {
        return reported(base, event.id, event.arguments, now);
      }
      const at = base.entries.findIndex((entry) => isCall(entry, event.id));
      const before = at === -1 ? undefined : base.entries[at];
      const paths = callPaths(event.arguments);
      if (before !== undefined && before.kind === "call") {
        // Seen written: it becomes the call, where it stands.
        return paths.length === 0 || same(before.paths, paths)
          ? base
          : withEntryAt(base, at, { ...before, paths }, now);
      }
      return withLine(base, now, {
        kind: "call",
        id: event.id,
        name: event.name,
        paths,
        state: "running",
        since: now,
      });
    }
    case "call-ended": {
      const at = log.entries.findIndex((entry) => isCall(entry, event.id));
      const before = at === -1 ? undefined : log.entries[at];
      if (before === undefined || before.kind !== "call") return log;
      const state = event.ok ? "done" : "failed";
      return before.state === state
        ? log
        : withEntryAt(log, at, { ...before, state }, now);
    }
    case "turn-ended": {
      const base = ended(log, now);
      if (!base.entries.some(isRunning)) return base;
      return {
        ...base,
        changedAt: now,
        entries: base.entries.map((entry) =>
          entry.kind === "call" && entry.state === "running"
            ? { ...entry, state: event.ok ? "done" : "stopped" }
            : entry,
        ),
      };
    }
  }
}

function isCall(entry: SetupLogEntry, id: string): boolean {
  return entry.kind === "call" && entry.id === id;
}

function isRunning(entry: SetupLogEntry): boolean {
  return entry.kind === "call" && entry.state === "running";
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function withLine(
  log: SetupLog,
  now: number | null,
  entry: SetupLogEntry,
): SetupLog {
  return { ...log, entries: [...log.entries, entry], changedAt: now };
}

function withEntryAt(
  log: SetupLog,
  at: number,
  entry: SetupLogEntry,
  now: number | null,
): SetupLog {
  const entries = [...log.entries];
  entries[at] = entry;
  return { ...log, entries, changedAt: now };
}

/** The sentence being written, as a line once it is whole. */
function said(log: SetupLog, whole: boolean, now: number | null): SetupLog {
  if (log.writing === null) return log;
  const text = firstSentence(log.writing, whole);
  if (text === null) return log;
  const next = { ...log, writing: null };
  const id = `said:${text}`;
  // Said before, or read again after a reload: one line.
  return next.entries.some((entry) => entry.id === id)
    ? next
    : withLine(next, now, { kind: "said", id, text });
}

/** The assistant went on: what it wrote is whole, and the next starts anew. */
function ended(log: SetupLog, now: number | null): SetupLog {
  if (log.writing === "") return log;
  return { ...said(log, true, now), writing: "" };
}

/**
 * A `report_build_steps` call: the plan, or a step done, as a line. One the
 * tool refuses changed nothing, and is no line.
 */
function reported(
  log: SetupLog,
  id: string,
  args: unknown,
  now: number | null,
): SetupLog {
  // Read twice -- live, and in the transcript: one line.
  if (log.entries.some((entry) => entry.id === id)) return log;
  const report = readBuildReport(args);
  if (report === null) return log;
  const { progress: build } = applyReport(log.build, report);
  const next = { ...log, build };
  if ("steps" in report) {
    return withLine(next, now, {
      kind: "planned",
      id,
      steps: report.steps.length,
    });
  }
  const text = build.plan?.find((step) => step.id === report.done)?.done;
  // A step reported twice is done once.
  if (
    text === undefined ||
    log.entries.some((e) => e.kind === "finished" && e.step === report.done)
  ) {
    return next;
  }
  return withLine(next, now, { kind: "finished", id, step: report.done, text });
}

/** The events a transcript's entries are, in order. */
export function eventsOfTranscript(
  entries: readonly AITranscriptEntry[],
): SetupLogEvent[] {
  return entries.flatMap((entry): SetupLogEvent[] => {
    switch (entry.kind) {
      case "text":
        return [{ type: "text-ended" }, { type: "text", chunk: entry.text }];
      case "tool_call":
        return [
          {
            type: "call",
            id: entry.toolCallId,
            name: entry.name,
            arguments: entry.arguments,
          },
        ];
      case "tool_result":
        return [
          { type: "call-ended", id: entry.toolCallId, ok: !entry.isError },
        ];
      case "turn_ended":
        return [
          {
            type: "turn-ended",
            ok: entry.reason === "done",
          },
        ];
      case "user":
      case "thinking":
        return [];
    }
  });
}

/**
 * A transcript read, onto what this tab shows: its lines first, in order,
 * and after them those only this tab has -- the transcript is written as
 * things happen, so it can be behind. A line both have is the further of
 * the two. It only adds.
 */
export function replayedLog(
  current: SetupLog,
  events: readonly SetupLogEvent[],
): SetupLog {
  const read = events.reduce(
    (log, event) => logged(log, event, null),
    EMPTY_LOG,
  );
  const here = new Map(current.entries.map((entry) => [entry.id, entry]));
  const entries = read.entries.map((entry) => {
    const mine = here.get(entry.id);
    return mine !== undefined && !(isRunning(mine) && !isRunning(entry))
      ? mine
      : entry;
  });
  const inRead = new Set(read.entries.map((entry) => entry.id));
  const finished = new Set(
    read.entries.flatMap((e) => (e.kind === "finished" ? [e.step] : [])),
  );
  const only = current.entries.filter(
    (entry) =>
      !inRead.has(entry.id) &&
      !(entry.kind === "finished" && finished.has(entry.step)),
  );
  return {
    entries: [...entries, ...only],
    changedAt: current.changedAt,
    writing: current.writing === "" ? read.writing : current.writing,
    // The newer of the two: more plans, or more of the same one done.
    build:
      read.build.plans > current.build.plans ||
      (read.build.plans === current.build.plans &&
        read.build.finished.size > current.build.finished.size)
        ? read.build
        : current.build,
  };
}

/* ---- The log of this tab ------------------------------------------- */

let log: SetupLog = EMPTY_LOG;
let heardAt: number | null = null;
let connected = true;
const listeners = new Set<() => void>();

function set(next: SetupLog): void {
  const told = next.entries !== log.entries;
  log = next;
  if (!told) return;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The lines so far, for code outside React. */
export function setupLogEntriesNow(): SetupLogEntry[] {
  return log.entries;
}

/** The lines so far. Renders its reader when a line does. */
export function useSetupLogEntries(): SetupLogEntry[] {
  return useSyncExternalStore(
    subscribe,
    setupLogEntriesNow,
    setupLogEntriesNow,
  );
}

/** When the last line came or changed, for the seconds on the next. */
export function setupLogChangedAt(): number | null {
  return log.changedAt;
}

/** When the assistant was last heard from at all; `null` before it was. */
export function lastHeardAt(): number | null {
  return heardAt;
}

/** Whether the assistant's socket is up, once it has been: `useAI`. */
export function reportAssistantConnected(up: boolean): void {
  if (connected === up) return;
  connected = up;
  for (const listener of listeners) listener();
}

const connectedNow = () => connected;

/** Whether the assistant can be heard now. */
export function useAssistantConnected(): boolean {
  return useSyncExternalStore(subscribe, connectedNow, connectedNow);
}

/** For tests and stories: forget the log. */
export function resetSetupLog(): void {
  heardAt = null;
  connected = true;
  previewShown = 0;
  previewBuild = NO_BUILD;
  set(EMPTY_LOG);
}

/**
 * Whether a session is one the log is of: a part of the setup's conversation
 * -- the first one, or where Try again runs. The first message sent links its
 * session before anything comes back, so before that no session is.
 */
function buildsTheFirstVersion(sessionId: string | null): boolean {
  const parts = threadOfTab()?.segments ?? [];
  return (
    sessionId === null || parts.some((part) => part.sessionId === sessionId)
  );
}

/**
 * Something the assistant did, live: `useAI`, for every event of a turn it
 * shows. Only while the first version is built, and only in its session.
 */
export function noteSetupEvent(
  event: SetupLogEvent,
  sessionId: string | null,
): void {
  if (!noteSetupHeard(sessionId)) return;
  if (event.type === "call-ended") {
    // Once a call, however often it is told of. Reporting a step is no
    // entry (`reported`): it moves the bar itself.
    const entry = log.entries.find((e) => isCall(e, event.id));
    if (entry?.kind === "call" && entry.state === "running") noteBuildAction();
  }
  set(logged(log, event, Date.now()));
}

/**
 * One message of a turn on the assistant's socket, this tab's own or one it
 * watches: what the window has to say of it. The calls this tab runs itself
 * end where they are answered (`useAI`'s `sendToolResult`).
 */
export function noteSetupMessage(
  message: AIServerMessage | AIWatchedMessage["event"],
  sessionId: string | null,
): void {
  switch (message.type) {
    case "ai_streaming":
      noteSetupEvent({ type: "text", chunk: message.chunk }, sessionId);
      return;
    case "ai_tool_call_progress":
      if (message.status === "dropped") {
        noteSetupEvent(
          { type: "call-dropped", id: message.toolCallId },
          sessionId,
        );
      } else if (message.status === "writing") {
        noteSetupEvent(
          {
            type: "call-writing",
            id: message.toolCallId,
            name: message.name,
            paths: writingPaths(message),
          },
          sessionId,
        );
      }
      return;
    case "ai_tool_call":
      noteSetupEvent(
        {
          type: "call",
          id: message.toolCallId,
          name: message.name,
          arguments: message.arguments,
        },
        sessionId,
      );
      return;
    case "ai_tool_activity":
      noteSetupEvent(
        message.status === "pending"
          ? {
              type: "call",
              id: message.toolCallId,
              name: message.name,
              arguments: message.arguments,
            }
          : {
              type: "call-ended",
              id: message.toolCallId,
              ok: message.status === "complete",
            },
        sessionId,
      );
      return;
    case "ai_response":
    case "ai_error":
    case "ai_cancelled":
      noteSetupEvent(
        { type: "turn-ended", ok: message.type === "ai_response" },
        sessionId,
      );
      return;
    case "ai_thinking":
    case "ai_usage":
      noteSetupHeard(sessionId);
      return;
    case "ai_web_search": {
      // The provider ran it: there is no call, and it is done.
      // A line, and no part of the bar: the transcript does not have it, so
      // after a reload the bar would be further back than it was.
      if (!noteSetupHeard(sessionId)) return;
      const id = `web_search:${randomUUID()}`;
      const now = Date.now();
      const begun = logged(
        log,
        { type: "call", id, name: "web_search", arguments: undefined },
        now,
      );
      set(logged(begun, { type: "call-ended", id, ok: true }, now));
      return;
    }
    default:
      return;
  }
}

/** What a call being written is about, as far as the content service saw. */
function writingPaths(progress: {
  arguments?: Record<string, string>;
  keys?: Record<string, string[]>;
}): string[] {
  const path = progress.arguments?.path ?? progress.arguments?.module_file_path;
  return path ? [path] : (progress.keys?.files ?? []);
}

/**
 * The assistant is there -- it thinks, or counts tokens -- with nothing to
 * tell of it. Returns whether it is the first version's turn.
 */
export function noteSetupHeard(sessionId: string | null): boolean {
  if (!setupBuildingNow() || !buildsTheFirstVersion(sessionId)) return false;
  heardAt = Date.now();
  return true;
}

/**
 * A session was read, after a reload or as its turn was taken over (`useAI`).
 * A part of the setup's conversation has its steps, how its turn went and its
 * lines again; another chat says nothing of the first version.
 */
export function replaySetup(
  sessionId: string,
  /** `null` where content keeps none. */
  transcript: SetupTranscript | null,
  /** `setupTurnsSeen()`, read before the transcript was asked for. */
  turnsSeen: number,
  /** The running turn, as it was taken over: what follows it comes live. */
  snapshot?: TurnSnapshot,
): void {
  const all = replaySetupSession(
    sessionId,
    snapshot === undefined || transcript === null
      ? transcript
      : { ...transcript, entries: withSnapshot(transcript.entries, snapshot) },
    turnsSeen,
  );
  if (all === null) return;
  if (snapshot !== undefined) {
    replayTakenOver(all, snapshot);
    return;
  }
  // What it has is written whole: what comes live next is something else.
  const events = eventsOfTranscript(all);
  set(replayedLog(log, [...events, { type: "text-ended" }]));
}

/**
 * A running turn was taken over, and its chat's transcript could not be read:
 * what the snapshot has of it, after what this tab had read before.
 */
export function replaySetupSnapshot(
  sessionId: string,
  snapshot: TurnSnapshot,
): void {
  const parts = threadOfTab()?.segments ?? [];
  if (!parts.some((part) => part.sessionId === sessionId)) return;
  const read = setupEntriesRead();
  replayBuildSteps(withSnapshot(read, snapshot));
  replayTakenOver(read, snapshot);
}

/** A running turn taken over: what the log has of it from before. */
export type SetupTakeover = {
  /** The chat's transcript came; `null` for one that could not be read. */
  read: (transcript: SetupTranscript | null, turnsSeen: number) => void;
  /** The turn's events go on now, whether it came or not. */
  goOn: () => void;
  /**
   * The events that waited have been told of. The transcript can have more
   * than they do: how the turn ended, when that was between the snapshot and
   * the transcript, and nothing came of it here.
   */
  played: () => void;
};

/**
 * The turn's events go on from where the snapshot was, once: with the
 * transcript, or from the snapshot alone when that takes too long. One that
 * comes after that only adds what came before, as any other read of the chat:
 * put back to the snapshot, the log would lose what was written since.
 */
export function setupTakeover(
  sessionId: string,
  snapshot: TurnSnapshot,
  /** Its events wait for the snapshot; false for one that came too late. */
  held: boolean,
): SetupTakeover {
  let waiting = held;
  /** What was read in time: only its part up to the snapshot is counted. */
  let cut: { transcript: SetupTranscript; turnsSeen: number } | null = null;
  return {
    read: (transcript, turnsSeen) => {
      const inTime = waiting;
      waiting = false;
      if (transcript !== null) {
        if (inTime) cut = { transcript, turnsSeen };
        replaySetup(
          sessionId,
          transcript,
          turnsSeen,
          inTime ? snapshot : undefined,
        );
      } else if (inTime) {
        replaySetupSnapshot(sessionId, snapshot);
      }
    },
    goOn: () => {
      if (waiting) replaySetupSnapshot(sessionId, snapshot);
      waiting = false;
    },
    played: () => {
      if (cut === null) return;
      replaySetupSession(sessionId, cut.transcript, cut.turnsSeen);
      cut = null;
    },
  };
}

/**
 * The lines up to where a running turn was taken over, and what it was
 * writing then: the events held meanwhile go on from there. A transcript read
 * later than the snapshot was taken has some of those already, so what it has
 * of the turn after the snapshot is left to them.
 */
function replayTakenOver(
  read: readonly AITranscriptEntry[],
  snapshot: TurnSnapshot,
): void {
  const events = eventsOfTranscript(withSnapshot(read, snapshot));
  events.push(
    { type: "text-ended" },
    { type: "text", chunk: snapshot.streaming.text },
  );
  set(replayedLog({ ...log, writing: "" }, events));
}

/* ---- The bar ------------------------------------------------------- */

/** The bar's parts: before the plan, its steps, and the preview's build. */
export const BAR_START = 0.04;
export const BAR_PREVIEW = 0.1;
export const BAR_STEPS = 1 - BAR_START - BAR_PREVIEW;

/**
 * How much of each part of the bar is full, 0 to 1. Only what happened
 * moves it, and never back.
 */
export type SetupBar = {
  /** Until the plan is made. */
  start: number;
  /** What was full when a plan came and no step of it has: see `leadShare`. */
  lead: number;
  /** Of the step being worked on. */
  within: number;
  /** The preview's build, once every step is done. */
  preview: number;
  /** The whole bar. */
  all: number;
};

/** The furthest the preview's build was seen: a second one starts over. */
let previewShown = 0;

/** How far the preview's build is, by the steps Val Build says it is on. */
function previewFill(): number {
  const { building, step } = proposalBuildState();
  if (!building) return 0;
  const percent = proposalBuildProgress(step).percent;
  // Started, though nothing says how far: that much is true.
  return Math.max(0.1, Math.min(FULLEST_PREVIEW, (percent ?? 0) / 100));
}
const FULLEST_PREVIEW = 0.95;

let bar: SetupBar | null = null;

/** The bar now: the same object while it is the same. */
export function setupBarNow(): SetupBar {
  const { build } = setupTabState();
  const planned = build.plan !== null;
  const allDone = planned && doingStep(build) === null;
  if (allDone) previewShown = Math.max(previewShown, previewFill());
  const start = planned ? 1 : build.within;
  const preview = previewShown;
  const next: SetupBar = {
    start,
    lead: leadShare(build),
    within: planned ? build.within : 0,
    preview,
    all:
      BAR_START * start +
      BAR_STEPS * filledFraction(build) +
      BAR_PREVIEW * preview,
  };
  if (
    bar === null ||
    bar.start !== next.start ||
    bar.lead !== next.lead ||
    bar.within !== next.within ||
    bar.preview !== next.preview ||
    bar.all !== next.all
  ) {
    bar = next;
  }
  return bar;
}

function subscribeBar(listener: () => void): () => void {
  const stops = [subscribeSetupTab(listener), subscribeProposalBuild(listener)];
  return () => {
    for (const stop of stops) stop();
  };
}

/** The bar, for whatever draws it: renders when it moves. */
export function useSetupBar(): SetupBar {
  return useSyncExternalStore(subscribeBar, setupBarNow, setupBarNow);
}

/* ---- The preview's build -------------------------------------------- */

/** The preview's build as the window shows it: what it did, and does. */
export type PreviewBuild = {
  /** What Val Build has done of it, as far as this tab heard. */
  done: string[];
  /** What it does now: "Building the site (3 of 4)"; `null`: nothing runs. */
  doing: string | null;
  since: number | null;
  /** Where the last one failed; `null` when it did not. */
  failed: string | null;
};

const NO_BUILD: PreviewBuild = {
  done: [],
  doing: null,
  since: null,
  failed: null,
};
let previewBuild: PreviewBuild & { build?: number | null; label?: string } =
  NO_BUILD;

/** The build now: the same object while it says the same. */
export function previewBuildNow(): PreviewBuild {
  const { building, step, startedAt, error } = proposalBuildState();
  if (!building) {
    if (previewBuild.doing !== null) {
      // Kept, so what stopped can say how far it came.
      previewBuild = {
        ...previewBuild,
        doing: null,
        failed: error !== null ? previewBuild.doing : null,
      };
    }
    return previewBuild;
  }
  const { label } = proposalBuildProgress(step);
  const at = step?.kind === "on-server" ? step.progress?.step : null;
  const doing =
    at !== null && at !== undefined && label === at.label
      ? `${label} (${at.index} of ${at.of})`
      : label;
  const started = previewBuild.build !== startedAt;
  if (!started && previewBuild.doing === doing) return previewBuild;
  const last = started ? undefined : previewBuild.label;
  const done = started ? [] : previewBuild.done;
  previewBuild = {
    build: startedAt,
    label,
    // Waiting its turn is not something that was done.
    done:
      last === undefined || last === label || isWaiting(last)
        ? done
        : [...done.filter((before) => before !== last), last],
    doing,
    since: last === label ? previewBuild.since : Date.now(),
    failed: null,
  };
  return previewBuild;
}

function isWaiting(label: string): boolean {
  return label.startsWith("Waiting") || label.startsWith("Building on");
}

export function usePreviewBuild(): PreviewBuild {
  return useSyncExternalStore(
    subscribeProposalBuild,
    previewBuildNow,
    previewBuildNow,
  );
}

/* ---- The lines, as they are read ----------------------------------- */

/** A line of the window. */
export type SetupLogLine = {
  id: string;
  state: "done" | "running" | "failed" | "said";
  text: string;
  /** When it began, for its seconds; `null` when that is not known. */
  since: number | null;
  /** Colours it is about (the setup's look). */
  swatches: string[];
};

function line(
  id: string,
  state: SetupLogLine["state"],
  text: string,
  since: number | null = null,
): SetupLogLine {
  return { id, state, text, since, swatches: [] };
}

/**
 * The lines so far, and -- when a call runs -- the one that runs, last.
 *
 * Calls of one kind in a row are one line, counted: an assistant reads
 * twenty files before it writes one, and twenty lines of it say less than
 * "Read 20 files". A call that failed is not shown: the assistant sees why,
 * and does it again. One its turn's end stopped is, crossed.
 */
export function linesOf(entries: readonly SetupLogEntry[]): SetupLogLine[] {
  const lines: SetupLogLine[] = [];
  let group: { group: string; files: Set<string>; words: string } | null = null;
  let running: SetupLogLine | null = null;
  for (const entry of entries) {
    if (entry.kind !== "call") {
      group = null;
      switch (entry.kind) {
        case "said":
          lines.push(line(entry.id, "said", entry.text));
          break;
        case "planned":
          lines.push(
            line(
              entry.id,
              "done",
              `Planned ${entry.steps} ${entry.steps === 1 ? "step" : "steps"}`,
            ),
          );
          break;
        case "finished":
          lines.push(line(entry.id, "done", `Finished: ${entry.text}`));
          break;
      }
      continue;
    }
    const words = callWords(entry.name, entry.paths);
    if (words === null) continue;
    if (entry.state === "running") {
      running = line(entry.id, "running", words.doing, entry.since);
      continue;
    }
    if (entry.state === "stopped") {
      group = null;
      lines.push(line(entry.id, "failed", words.doing));
      continue;
    }
    if (entry.state === "failed" || words.done === null) continue;
    if (
      group !== null &&
      group.group === words.group &&
      (words.group === "read" || group.words === words.done)
    ) {
      if (entry.name === "read_file") {
        for (const path of entry.paths) group.files.add(path);
      }
      if (words.group === "read") {
        lines[lines.length - 1] = {
          ...lines[lines.length - 1],
          text: readWords(group.files.size, words.done),
        };
      }
      continue;
    }
    group = {
      group: words.group,
      files: new Set(entry.name === "read_file" ? entry.paths : []),
      words: words.done,
    };
    lines.push(line(entry.id, "done", words.done));
  }
  return running === null ? lines : [...lines, running];
}

/** Reads in a row: how many files, or that it looked. */
function readWords(files: number, one: string): string {
  return files <= 1 ? one : `Read ${files} files`;
}

/** The line that says the prompt was read: the assistant has begun. */
export const READ_PROMPT = "read-prompt";

/** What the window is made of. */
export type SetupWindowInput = {
  /** What val.build chose before the Studio opened. */
  choices: readonly SetupProgress[];
  entries: readonly SetupLogEntry[];
  /** When the last line came or changed. */
  changedAt: number | null;
  status: "building" | "failed";
  /** The plan is made, and every step of it is done. */
  planned: boolean;
  allDone: boolean;
  /** The assistant works on it, or is about to: its turn has not ended. */
  working: boolean;
  /** The assistant can be heard, or is not waited for any more. */
  connected: boolean;
  build: PreviewBuild;
  /** Packages being worked out or installed, when a change needs new ones. */
  packages: { title: string; since: number } | null;
};

/** The line while the assistant is not connected. */
export const RECONNECTING = "reconnecting";

/**
 * Every line of the window, oldest first. While it builds the last one is
 * always what happens now: a person who looks at it is never told nothing.
 */
export function windowLines(input: SetupWindowInput): SetupLogLine[] {
  const { entries, changedAt } = input;
  const lines = input.choices.flatMap((choice, index): SetupLogLine[] => {
    // The build has lines of its own here, and a choice that was not made
    // is told of in the chat, where it can be made.
    if (choice.kind === "building") return [];
    if ("applied" in choice && !choice.applied) return [];
    return [
      {
        ...line(`choice:${index}`, "done", choice.text),
        swatches: choice.kind === "look" ? choice.swatches : [],
      },
    ];
  });
  const read = input.planned || entries.length > 0;
  if (read) lines.push(line(READ_PROMPT, "done", "Read your prompt"));
  const told = linesOf(entries);
  const running = told.at(-1)?.state === "running" ? told.at(-1) : undefined;
  lines.push(...told.filter((one) => one !== running));
  if (input.build.done.length > 0 && input.allDone) {
    lines.push(
      ...input.build.done.map((label) => line(`build:${label}`, "done", label)),
    );
  }
  if (input.build.failed !== null && input.allDone) {
    lines.push(line("build:failed", "failed", input.build.failed));
  }
  if (input.status === "failed") return lines;
  const now = (text: string, since: number | null) =>
    line("now", "running", text, since);
  if (!input.connected) {
    // Timed from when it is shown: what came before was not reconnecting.
    return [
      ...lines,
      line(RECONNECTING, "running", "Reconnecting to the assistant", null),
    ];
  }
  if (running !== undefined) return [...lines, running];
  if (input.packages !== null) {
    return [...lines, now(input.packages.title, input.packages.since)];
  }
  if (input.build.doing !== null) {
    return [...lines, now(input.build.doing, input.build.since)];
  }
  if (!read) return [...lines, now("Reading your prompt", changedAt)];
  return [
    ...lines,
    now(
      !input.working
        ? "Updating the preview"
        : !input.planned
          ? "Planning the pages"
          : input.allDone
            ? "Finishing up"
            : "Working out what to do next",
      changedAt,
    ),
  ];
}
