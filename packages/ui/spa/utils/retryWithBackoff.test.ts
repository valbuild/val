import { StudioPublishError } from "@valbuild/shared/publish";
import { ProposalsApiError } from "../proposals/proposalsClient";
import { retryableOf } from "../proposals/retryableOf";
import {
  isTransientError,
  retryWithBackoff,
  type RetryProgress,
} from "./retryWithBackoff";

/** Fails with each of `failures` in turn, then answers "ok". */
function flaky(failures: unknown[]) {
  let asked = 0;
  return {
    request: async () => {
      const failure = failures[asked++];
      if (failure !== undefined) throw failure;
      return "ok";
    },
    asked: () => asked,
  };
}
const down = (status = 503) =>
  new StudioPublishError(status, "Val Build is down", undefined);

describe("a request to Val Build", () => {
  test("that fails on an outage is asked again, waiting 1, 2, 4 and 8 seconds", async () => {
    const { request, asked } = flaky([down(), down(), down(), down()]);
    const waits: number[] = [];
    const told: RetryProgress[] = [];
    await expect(
      retryWithBackoff(request, {
        wait: async (ms) => {
          waits.push(ms);
        },
        onRetry: (progress) => told.push(progress),
      }),
    ).resolves.toBe("ok");
    expect(asked()).toBe(5);
    expect(waits).toEqual([1000, 2000, 4000, 8000]);
    expect(told).toEqual([2, 3, 4, 5].map((attempt) => ({ attempt, of: 5 })));
  });

  test("is asked at most five times, and the last failure is thrown", async () => {
    const last = down(502);
    const { request, asked } = flaky([down(), down(), down(), down(), last]);
    await expect(
      retryWithBackoff(request, { wait: async () => {} }),
    ).rejects.toBe(last);
    expect(asked()).toBe(5);
  });

  test("that Val Build refused is not asked again", async () => {
    const refused = down(403);
    const { request, asked } = flaky([refused]);
    await expect(
      retryWithBackoff(request, { wait: async () => {} }),
    ).rejects.toBe(refused);
    expect(asked()).toBe(1);
  });

  test("abandoned before it starts, or by being told it is retried, is not asked at all", async () => {
    const before = new AbortController();
    before.abort();
    const first = flaky([]);
    await expect(
      retryWithBackoff(first.request, { signal: before.signal }),
    ).rejects.toThrow("abandoned");
    expect(first.asked()).toBe(0);

    const during = new AbortController();
    const second = flaky([down()]);
    await expect(
      retryWithBackoff(second.request, {
        signal: during.signal,
        wait: async () => {},
        onRetry: () => during.abort(),
      }),
    ).rejects.toThrow("abandoned");
    expect(second.asked()).toBe(1);
  });

  test("abandoned while waiting is not asked again", async () => {
    const abort = new AbortController();
    const { request, asked } = flaky([down(), down()]);
    await expect(
      retryWithBackoff(request, {
        signal: abort.signal,
        wait: async () => abort.abort(),
      }),
    ).rejects.toBeInstanceOf(StudioPublishError);
    expect(asked()).toBe(1);
  });
});

describe("an outage", () => {
  test.each([
    ["no answer at all", new TypeError("Failed to fetch"), true],
    ["a gateway error", down(502), true],
    ["too many requests", down(429), true],
    ["a timeout", new ProposalsApiError(408, "timeout", undefined), true],
    ["a refusal", new ProposalsApiError(403, "no", undefined), false],
    ["not found", down(404), false],
    ["an answer that could not be read", new Error("bad shape"), false],
  ])("%s: %s", (_, error, transient) => {
    expect(isTransientError(error)).toBe(transient);
  });
});

describe("a typecheck that failed", () => {
  test("is offered again when content said it may pass, and not when it said it will not", () => {
    expect(
      retryableOf(
        new StudioPublishError(422, "x", {
          error: { message: "x", retryable: false },
        }),
      ),
    ).toBe(false);
    expect(
      retryableOf(
        new ProposalsApiError(422, "x", {
          error: { message: "x", retryable: true },
        }),
      ),
    ).toBe(true);
  });

  test("is offered again for an outage, and not for a refusal or a broken answer", () => {
    expect(retryableOf(down(503))).toBe(true);
    expect(retryableOf(down(404))).toBe(false);
    expect(retryableOf(new Error("pnpm-lock.yaml is not up to date"))).toBe(
      false,
    );
  });

  test("says of itself, when it can", () => {
    expect(retryableOf({ message: "x", retryable: true })).toBe(true);
  });
});
