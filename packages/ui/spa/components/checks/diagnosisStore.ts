import { useSyncExternalStore } from "react";
import type { DiagnosisReport, DiagnosisWhere } from "./diagnose";

/**
 * Where each check's diagnosis is, for every surface that shows a failure:
 * one store, so the Checks view and anything else that shows the same
 * failure show the same diagnosis, and a second Diagnose does not start a
 * second session.
 */

export type DiagnosisStep = "read" | "run-again" | "think";

export type DiagnosisState =
  | { status: "idle" }
  | {
      status: "running";
      /** What it has done, in order, for "Diagnosing". */
      done: DiagnosisStep[];
      /** What it is doing now. */
      now: DiagnosisStep;
    }
  | {
      status: "done";
      report: DiagnosisReport;
      /** The assistant session that holds it: what Apply fix continues. */
      sessionId: string;
      /** It ran the check again on the way. */
      ranAgain: boolean;
    }
  /** It did not finish: the AI service, or the session, failed. */
  | { status: "failed"; message: string; details?: string };

/** One diagnosis per check, where it failed. */
export function diagnosisKey(where: DiagnosisWhere, checkName: string): string {
  return `${where.kind === "proposal" ? `proposal:${where.name}` : "site"}\u0000${checkName}`;
}

const IDLE: DiagnosisState = { status: "idle" };
const states = new Map<string, DiagnosisState>();
const listeners = new Set<() => void>();

export function diagnosisOf(key: string): DiagnosisState {
  return states.get(key) ?? IDLE;
}

export function setDiagnosis(key: string, state: DiagnosisState): void {
  states.set(key, state);
  for (const listener of listeners) listener();
}

/*
 * Which runs of a check its diagnosis is about: the failure it was asked
 * about, and the runs it made on the way. A later failure is another one,
 * which the report, and its fix, say nothing of.
 */
const about = new Map<string, Set<string>>();

/** A diagnosis of `run` starts: what was said of earlier runs is not of it. */
export function diagnosisIsAbout(key: string, run: string): void {
  about.set(key, new Set([run]));
}

export function diagnosisRanAgain(key: string, run: string): void {
  about.get(key)?.add(run);
}

/** The diagnosis to show under `run`: one that runs, or one about it. */
export function diagnosisUnder(key: string, run: string): DiagnosisState {
  const state = diagnosisOf(key);
  return state.status === "running" || about.get(key)?.has(run) === true
    ? state
    : IDLE;
}

export function subscribeDiagnoses(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests. */
export function resetDiagnoses(): void {
  states.clear();
  about.clear();
  for (const listener of listeners) listener();
}

export function useDiagnosisState(key: string, run: string): DiagnosisState {
  return useSyncExternalStore(
    subscribeDiagnoses,
    () => diagnosisUnder(key, run),
    () => IDLE,
  );
}

/*
 * The session each check's diagnosis lives in, kept in this browser. A
 * second diagnosis of the same check -- after Apply fix, still red -- goes
 * on in the same session, so the assistant has the first attempt, and the
 * fix it made, in its context. Keyed by the proposal: a proposal's checks
 * are diagnosed in its own conversation, never another's.
 */
const SESSIONS_KEY = "val:check-diagnoses";
/** Enough for any one person's diagnoses; the oldest go first. */
const KEPT = 100;

type SessionEntry = {
  key: string;
  sessionId: string;
  /** Apply fix was pressed on it: a next diagnosis is of a fix that did not work. */
  applied: boolean;
};

function readSessions(): SessionEntry[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(SESSIONS_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is SessionEntry =>
            typeof entry === "object" &&
            entry !== null &&
            typeof entry.key === "string" &&
            typeof entry.sessionId === "string" &&
            typeof entry.applied === "boolean",
        )
      : [];
  } catch {
    return [];
  }
}

function writeSession(entry: SessionEntry): void {
  try {
    localStorage.setItem(
      SESSIONS_KEY,
      JSON.stringify(
        [...readSessions().filter((e) => e.key !== entry.key), entry].slice(
          -KEPT,
        ),
      ),
    );
  } catch {
    // Storage off: a second diagnosis starts a session of its own.
  }
}

/** The session a check's earlier diagnosis is in, and whether its fix was applied. */
export function diagnosisSessionOf(
  key: string,
): { sessionId: string; applied: boolean } | null {
  const entry = readSessions().find((e) => e.key === key);
  return entry === undefined
    ? null
    : { sessionId: entry.sessionId, applied: entry.applied };
}

export function rememberDiagnosisSession(key: string, sessionId: string) {
  const earlier = diagnosisSessionOf(key);
  writeSession({
    key,
    sessionId,
    applied: earlier?.sessionId === sessionId ? earlier.applied : false,
  });
}

/** Apply fix was pressed on the diagnosis in `sessionId`. */
export function fixApplied(key: string, sessionId: string) {
  writeSession({ key, sessionId, applied: true });
}
