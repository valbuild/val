/**
 * The codes a failed assistant tool answers with, and how to read one back
 * off an answer: apart from `toolOutcome.ts`, which reaches the Studio's
 * clients, so what only reads answers (`aiTurnTrace.ts`) stays light.
 */

/** Why a tool call did not do what it was asked: one per cause the model acts on differently. */
export type FailureCode =
  // The call itself: the model changes its arguments.
  | "invalid-args"
  | "not-found"
  | "edit-no-match"
  | "edit-ambiguous"
  | "unknown-tool"
  // Where it ran: the model asks the person, or changes approach.
  | "code-mode-off"
  | "on-site"
  | "no-preview"
  | "read-only"
  /**
   * The proposal was merged or closed: nothing more is made in it. The
   * person is told what happened and the way on; the model stops.
   */
  | "proposal-finished"
  // The proposal moved: read again, then redo.
  | "inputs-moved"
  | "proposal-moved"
  | "someone-pushed"
  // The page in the preview.
  | "page-not-answering"
  | "page-reloaded"
  | "page-refused"
  | "not-shown-yet"
  // Builds and previews.
  | "quick-preview-off"
  | "quick-preview-failed"
  | "build-failed"
  | "build-cancelled"
  // The connection and the session: the Studio's problem, not the model's.
  | "network"
  | "timeout"
  | "signed-out"
  | "not-allowed"
  | "plan"
  | "server-error"
  | "conflict"
  // Ours: an exception nobody classified.
  | "internal";

/** The failure code in an answer's result, if it carries one: what the turn trace counts. */
export function failureCodeOf(result: unknown): FailureCode | null {
  if (typeof result !== "object" || result === null) return null;
  if (!("success" in result) || result.success !== false) return null;
  if (!("code" in result) || typeof result.code !== "string") return null;
  return isFailureCode(result.code) ? result.code : null;
}

/** Every code, once: a code missing here, or one too many, does not compile. */
const FAILURE_CODES: Record<FailureCode, true> = {
  "invalid-args": true,
  "not-found": true,
  "edit-no-match": true,
  "edit-ambiguous": true,
  "unknown-tool": true,
  "code-mode-off": true,
  "on-site": true,
  "no-preview": true,
  "read-only": true,
  "proposal-finished": true,
  "inputs-moved": true,
  "proposal-moved": true,
  "someone-pushed": true,
  "page-not-answering": true,
  "page-reloaded": true,
  "page-refused": true,
  "not-shown-yet": true,
  "quick-preview-off": true,
  "quick-preview-failed": true,
  "build-failed": true,
  "build-cancelled": true,
  network: true,
  timeout: true,
  "signed-out": true,
  "not-allowed": true,
  plan: true,
  "server-error": true,
  conflict: true,
  internal: true,
};

function isFailureCode(code: string): code is FailureCode {
  return Object.prototype.hasOwnProperty.call(FAILURE_CODES, code);
}
