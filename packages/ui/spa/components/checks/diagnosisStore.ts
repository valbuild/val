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

export function subscribeDiagnoses(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests. */
export function resetDiagnoses(): void {
  states.clear();
  for (const listener of listeners) listener();
}

export function useDiagnosisState(key: string): DiagnosisState {
  return useSyncExternalStore(
    subscribeDiagnoses,
    () => diagnosisOf(key),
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

function readSessions(): [string, string][] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(SESSIONS_KEY) ?? "[]",
    );
    return Array.isArray(parsed)
      ? parsed.filter(
          (entry): entry is [string, string] =>
            Array.isArray(entry) &&
            entry.length === 2 &&
            typeof entry[0] === "string" &&
            typeof entry[1] === "string",
        )
      : [];
  } catch {
    return [];
  }
}

export function diagnosisSessionOf(key: string): string | null {
  return readSessions().find(([k]) => k === key)?.[1] ?? null;
}

export function rememberDiagnosisSession(key: string, sessionId: string) {
  try {
    localStorage.setItem(
      SESSIONS_KEY,
      JSON.stringify(
        [...readSessions().filter(([k]) => k !== key), [key, sessionId]].slice(
          -KEPT,
        ),
      ),
    );
  } catch {
    // Storage off: a second diagnosis starts a session of its own.
  }
}
