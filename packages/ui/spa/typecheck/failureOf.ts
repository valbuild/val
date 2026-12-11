import {
  SourceError,
  LockfileError,
  UnsupportedLayoutError,
} from "@valbuild/shared/typecheck";
import type { TypecheckFailure } from "./typecheckProtocol";

/**
 * An error from opening or checking a project, as plain data: an `Error`
 * loses its fields on the way through `postMessage`. For the typecheck's
 * worker and the code intelligence worker alike.
 */
export function failureOf(error: unknown): TypecheckFailure {
  if (error instanceof SourceError) {
    return {
      message: error.message,
      code: error.code,
      retryable: error.retryable,
      status: error.status,
    };
  }
  // A lockfile or a workspace setting this cannot read: the same project
  // gets the same answer.
  if (
    error instanceof LockfileError ||
    error instanceof UnsupportedLayoutError
  ) {
    return {
      message: error.message,
      code: "unsupported-project",
      retryable: false,
      status: null,
    };
  }
  return {
    message: error instanceof Error ? error.message : String(error),
    code: "typecheck-failed",
    retryable: false,
    status: null,
  };
}
