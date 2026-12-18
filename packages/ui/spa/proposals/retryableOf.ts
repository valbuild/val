import { z } from "zod";
import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "./proposalsClient";
import { isTransientError } from "../utils/retryWithBackoff";

/**
 * Whether a failure can be got past by asking again: what it says of itself
 * (the typecheck's own errors), what content said of it in its answer
 * (`error.retryable`), or else whether it was an outage. A refusal or an
 * answer that could not be read is the same answer next time, and offering
 * Try again for it leads back here.
 */
export function retryableOf(error: unknown): boolean {
  if (
    typeof error === "object" &&
    error !== null &&
    "retryable" in error &&
    typeof error.retryable === "boolean"
  )
    return error.retryable;
  const body =
    error instanceof StudioPublishError
      ? error.body
      : error instanceof ProposalsApiError
        ? error.body
        : undefined;
  const said = z
    .object({ error: z.object({ retryable: z.boolean() }) })
    .safeParse(body);
  if (said.success) return said.data.error.retryable;
  return isTransientError(error);
}
