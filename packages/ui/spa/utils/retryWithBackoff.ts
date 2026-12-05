import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "../proposals/proposalsClient";

/*
 * Val Build down, restarting or slow for a moment is not something to show
 * in red: the request is asked again, waiting longer each time, and only a
 * failure that outlasts every attempt reaches the person -- with Try again.
 */

/** How many times a request is made in all, the first included. */
export const RETRY_ATTEMPTS = 5;

/** How long to wait before attempt `attempt` (2 and up): 1s, 2s, 4s, 8s. */
export function backoffDelayMs(attempt: number): number {
  return 1000 * 2 ** (attempt - 2);
}

/**
 * Whether asking again could get past `error`: no answer at all (the request
 * never got through), or one that means "not now" -- a timeout, too many
 * requests, a server or gateway error. Any other answer is Val Build
 * answering, and the same request gets it again; an answer that could not be
 * read is ours, and so is anything else thrown.
 */
export function isTransientError(error: unknown): boolean {
  const status =
    error instanceof StudioPublishError
      ? error.statusCode
      : error instanceof ProposalsApiError
        ? error.status
        : null;
  if (status !== null) return status >= 500 || status === 408 || status === 429;
  // What `fetch` throws when there was no answer.
  return error instanceof TypeError;
}

/** Where a retrying request is: what the person sees while it waits. */
export type RetryProgress = { attempt: number; of: number };

/**
 * `request`, asked again while it fails on something that passes, up to
 * {@link RETRY_ATTEMPTS} times in all. `onRetry` is told before each attempt
 * after the first, so a caller can say it is trying again. The last error is
 * thrown as it was.
 */
export async function retryWithBackoff<T>(
  request: () => Promise<T>,
  options: {
    onRetry?: (progress: RetryProgress) => void;
    isTransient?: (error: unknown) => boolean;
    /** For tests: waits without a clock. */
    wait?: (ms: number) => Promise<void>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const isTransient = options.isTransient ?? isTransientError;
  const wait =
    options.wait ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const abandoned = () =>
    new DOMException("The request was abandoned.", "AbortError");
  for (let attempt = 1; ; attempt++) {
    // Abandoned before this attempt -- before the first, or by `onRetry`:
    // no request is started for it.
    if (options.signal?.aborted) throw abandoned();
    try {
      return await request();
    } catch (error) {
      if (
        attempt >= RETRY_ATTEMPTS ||
        options.signal?.aborted ||
        !isTransient(error)
      ) {
        throw error;
      }
      await wait(backoffDelayMs(attempt + 1));
      if (options.signal?.aborted) throw error;
      options.onRetry?.({ attempt: attempt + 1, of: RETRY_ATTEMPTS });
    }
  }
}
