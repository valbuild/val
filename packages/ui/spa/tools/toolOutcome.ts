import { Internal } from "@valbuild/core";
import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "../proposals/proposalsClient";
import { codeModeOffMessage, codeModeRefusalOf } from "../proposals/codeMode";
import { parsePlanRefusal } from "../utils/planRefusal";
import {
  PageNoAnswerError,
  PageRefusedError,
  PageReloadedError,
} from "../components/shell/canvas/canvasInteraction";

/**
 * What an assistant tool came to, typed: what it did, or one word for why
 * not and what the model should do about it. Every code-mode tool answers
 * one (`runTool.ts`), and `toAnswer` is the one place it becomes what the
 * model reads. See `docs/handoff/code-mode-tool-reliability-plan.md`.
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

/** What the model should do next. */
export type Retry =
  /** The same call again may work. */
  | "now"
  /** Not the same call: fix its arguments first. */
  | "change-args"
  /** Read again (the files, the page), then redo. */
  | "after-reading"
  /** Only the person can unblock it. */
  | "ask-person"
  /** Stop trying this. */
  | "never";

export type ToolFailure = {
  ok: false;
  code: FailureCode;
  /** For the model: what happened and what to do, in words. */
  message: string;
  retry: Retry;
  /** Structured extras: a 409's `details.code`, a status. */
  details?: Record<string, unknown>;
  /** Fields the answer carried before it had a code (a build's `steps`), kept where they were. */
  extra?: Record<string, unknown>;
};

export type ToolSuccess = {
  ok: true;
  value: Record<string, unknown>;
  /** Images for the model, by their keys as uploaded. */
  images?: string[];
  /** The first attempt failed with this, and the call was made again by itself. */
  retried?: FailureCode;
};

export type ToolOutcome = ToolSuccess | ToolFailure;

/** What the model is handed: the wire shape every tool has always answered. */
export type ToolAnswer = {
  result: unknown;
  isError: boolean;
  images?: string[];
};

/** Whether the call changes something: decides what `network` and `timeout` ask of the model. */
export type CallKind = "reads" | "writes";

/**
 * What a code asks of the model. A write that got no answer may have
 * landed, so it is read again first; a read is simply made again.
 */
export function retryOf(code: FailureCode, kind: CallKind): Retry {
  switch (code) {
    case "invalid-args":
    case "not-found":
    case "edit-no-match":
    case "edit-ambiguous":
    case "page-refused":
      return "change-args";
    case "code-mode-off":
    case "on-site":
    case "no-preview":
    case "signed-out":
    case "not-allowed":
    case "plan":
      return "ask-person";
    case "proposal-moved":
    case "someone-pushed":
      return "after-reading";
    case "network":
    case "timeout":
      return kind === "writes" ? "after-reading" : "now";
    case "inputs-moved":
    case "page-not-answering":
    case "page-reloaded":
    case "not-shown-yet":
    case "quick-preview-failed":
    case "build-cancelled":
    case "server-error":
    case "conflict":
      return "now";
    case "unknown-tool":
    case "read-only":
    case "quick-preview-off":
    case "build-failed":
    case "internal":
      return "never";
  }
}

/** A failure with the retry its code implies, unless the call says otherwise. */
export function failure(
  code: FailureCode,
  message: string,
  options: {
    kind?: CallKind;
    retry?: Retry;
    details?: Record<string, unknown>;
    extra?: Record<string, unknown>;
  } = {},
): ToolFailure {
  return {
    ok: false,
    code,
    message,
    retry: options.retry ?? retryOf(code, options.kind ?? "reads"),
    ...(options.details !== undefined ? { details: options.details } : {}),
    ...(options.extra !== undefined ? { extra: options.extra } : {}),
  };
}

export function success(
  value: Record<string, unknown>,
  images?: string[],
): ToolSuccess {
  return { ok: true, value, ...(images !== undefined ? { images } : {}) };
}

/** The runner's own deadline passed before the tool answered. */
export class DeadlineError extends Error {
  constructor(readonly ms: number) {
    super(
      `No answer within ${Math.round(ms / 1000)} seconds, so the call was given up.`,
    );
    this.name = "DeadlineError";
  }
}

export type ClassifyContext = {
  kind: CallKind;
  /**
   * What a 422 means here: what was sent cannot be made into anything --
   * code that does not build, for a build or a quick preview. The model
   * changes what it sent. `invalid-args` when not given.
   */
  unprocessable?: FailureCode;
  /** A person's name by profile id, for who turned code mode off. */
  nameOf?: (profileId: string) => string | null;
  now?: () => number;
};

/**
 * The one place a thrown thing gets a code. Anything it cannot place is
 * `internal`, and logged: that is a Studio bug, not the model's problem.
 */
export function classifyError(
  error: unknown,
  context: ClassifyContext,
): ToolFailure {
  const { kind } = context;
  const own = messageOf(error);
  if (error instanceof DeadlineError) {
    return failure(
      "timeout",
      kind === "writes"
        ? `${own} It may still have been done: read what it changes before trying again.`
        : `${own} Try again.`,
      { kind },
    );
  }
  if (error instanceof PageReloadedError) {
    return failure("page-reloaded", own, { kind });
  }
  if (error instanceof PageNoAnswerError) {
    return failure("page-not-answering", own, { kind });
  }
  if (error instanceof PageRefusedError) {
    return failure("page-refused", own, { kind });
  }
  if (error instanceof ProposalsApiError) {
    return httpFailure(error.status, error.body, own, error, context);
  }
  if (error instanceof StudioPublishError) {
    return httpFailure(error.statusCode, error.body, own, error, context);
  }
  if (isNetworkError(error)) {
    return failure(
      "network",
      kind === "writes"
        ? `Val's server could not be reached (${own}), so it is not known whether this was done. Read what it changes before trying again.`
        : `Val's server could not be reached (${own}). Try again.`,
      { kind },
    );
  }
  Internal.log.error(
    "An assistant tool failed in a way nobody expected:",
    error,
  );
  return failure(
    "internal",
    `The Studio failed doing this (${own}). That is a fault in the Studio, not in what you asked: say so to the person rather than trying again.`,
    { kind },
  );
}

function httpFailure(
  status: number,
  body: unknown,
  own: string,
  error: unknown,
  context: ClassifyContext,
): ToolFailure {
  const { kind } = context;
  const serverCode = detailsCodeOf(body);
  if (status === 401) {
    return failure(
      "signed-out",
      "The person's session has run out, so nothing was done. Ask them to sign in again, then try again.",
      { kind },
    );
  }
  if (status === 403) {
    const plan = parsePlanRefusal(body);
    if (plan !== null) {
      return failure(
        "plan",
        `The project's plan does not allow this now: ${plan.message ?? own}`,
        { kind },
      );
    }
    if (serverCode === "site-code-mode-off") {
      return failure(
        "code-mode-off",
        "The project has turned code mode off for the site, so its code cannot be changed here. Tell the person.",
        { kind },
      );
    }
    return failure(
      "not-allowed",
      `The person is not allowed to do this (${own}). Only the project's owners can change that.`,
      { kind },
    );
  }
  if (status === 409) {
    const off = codeModeRefusalOf(
      error,
      context.nameOf ?? (() => null),
      (context.now ?? Date.now)(),
    );
    if (off !== null) {
      return failure("code-mode-off", codeModeOffMessage(off), { kind });
    }
    if (serverCode === "inputs-moved") {
      return failure(
        "inputs-moved",
        `The staged files changed while this was on its way (${own}). Call it again: it takes what is staged now.`,
        { kind },
      );
    }
    if (serverCode === "file-moved") {
      return failure(
        "proposal-moved",
        `${own} Someone else changed it in the proposal since you read it; their change is kept.`,
        { kind, details: { paths: movedPathsOf(body) } },
      );
    }
    if (serverCode === "someone-pushed") {
      return failure("someone-pushed", own, { kind });
    }
    return failure("conflict", own, {
      kind,
      ...(serverCode !== null ? { details: { serverCode } } : {}),
    });
  }
  if (status === 422) {
    return failure(context.unprocessable ?? "invalid-args", own, {
      kind,
      retry: "change-args",
    });
  }
  if (status === 404) {
    return failure("not-found", own, { kind, retry: "never" });
  }
  return failure("server-error", `Val's server answered ${status}: ${own}`, {
    kind,
    details: { status },
  });
}

/**
 * `fetch` rejects with a `TypeError` when there is no answer: "Failed to
 * fetch" (Chromium), "Load failed" (Safari), "NetworkError when attempting
 * to fetch resource." (Firefox), "fetch failed" (Node). A `TypeError` with
 * any other message is a bug of ours.
 */
function isNetworkError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /fetch|load failed|network/i.test(error.message)
  );
}

/** The paths a `file-moved` refusal names. */
function movedPathsOf(body: unknown): string[] {
  if (typeof body !== "object" || body === null || !("details" in body)) {
    return [];
  }
  const details = body.details;
  if (
    typeof details !== "object" ||
    details === null ||
    !("paths" in details) ||
    !Array.isArray(details.paths)
  ) {
    return [];
  }
  return details.paths.filter(
    (path): path is string => typeof path === "string",
  );
}

function detailsCodeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("details" in body)) {
    return null;
  }
  const details = body.details;
  return typeof details === "object" &&
    details !== null &&
    "code" in details &&
    typeof details.code === "string"
    ? details.code
    : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The one serialisation of an outcome to what the model reads. */
export function toAnswer(outcome: ToolOutcome): ToolAnswer {
  if (outcome.ok) {
    return {
      result: {
        ...outcome.value,
        ...(outcome.retried !== undefined
          ? {
              retried: {
                code: outcome.retried,
                note: "The first attempt failed this way, and the call was made again by itself.",
              },
            }
          : {}),
      },
      isError: false,
      ...(outcome.images !== undefined ? { images: outcome.images } : {}),
    };
  }
  return {
    result: {
      success: false,
      code: outcome.code,
      retry: outcome.retry,
      error: outcome.message,
      ...(outcome.details !== undefined ? { details: outcome.details } : {}),
      ...outcome.extra,
    },
    isError: true,
  };
}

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
