import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "../proposals/proposalsClient";
import { codeModeOffMessage, codeModeRefusalOf } from "../proposals/codeMode";
import {
  describeFinished,
  finishedDetailsOf,
} from "../proposals/finishedProposal";
import { parsePlanRefusal } from "../utils/planRefusal";
import {
  PageNoAnswerError,
  PageRefusedError,
  PageReloadedError,
} from "../components/shell/canvas/canvasInteraction";
import {
  classifyBasicError,
  failure,
  type CallKind,
  type FailureCode,
  type ToolFailure,
} from "@valbuild/shared/codeTools";
/*
 * What an assistant tool came to, and its one serialisation, live in
 * `@valbuild/shared/codeTools`, where content's server runs the read tools
 * too. What is the Studio's own here: telling its clients' refusals apart.
 */
export {
  DeadlineError,
  failure,
  failureCodeOf,
  retryOf,
  success,
  toAnswer,
  type CallKind,
  type FailureCode,
  type Retry,
  type ToolAnswer,
  type ToolFailure,
  type ToolOutcome,
  type ToolSuccess,
} from "@valbuild/shared/codeTools";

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
  // The runner's deadline, no answer at all, or a fault of ours: as
  // anywhere the tools run (`classifyBasicError`).
  return classifyBasicError(error, kind);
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
    const finished = finishedDetailsOf(Reflect.get(Object(body), "details"));
    if (finished !== null) {
      return failure(
        "proposal-finished",
        `${describeFinished(finished)} Nothing was done. Do not try again here: tell the person, who can start a new proposal${finished.status === "closed" ? " or reopen this one" : ""}.`,
        { kind },
      );
    }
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
