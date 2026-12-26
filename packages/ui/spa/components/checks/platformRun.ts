import { VAL_STUDIO_HEADER } from "@valbuild/shared/internal";
import type { PlatformSuiteJson, ValClient } from "@valbuild/shared/internal";

/**
 * A run of checks on Val's platform, from start to answer: what Run now and
 * Run again in the Checks view do, and what the assistant's `run_check`
 * tool does (`diagnose.ts`) -- one path, so a run the AI makes is a run like
 * any other, counted the same.
 *
 * Starts the run (`/checks/platform/run`, answered at once with the suite,
 * `running`), then reads the suite (`/checks/platform/suite`) until it has
 * answered or {@link GIVE_UP_MS} has passed.
 */

export const POLL_MS = 1_500;
/** A free suite stops at 3 minutes; past this the waiting stops and says so. */
export const GIVE_UP_MS = 6 * 60_000;

export type PlatformRunOutcome =
  /** Val's server or Val Build would not start it: `message` says why. */
  | { status: "could-not-start"; message: string }
  /** It answered: `suite.state` is `done` or `could-not-run`. */
  | { status: "answered"; suite: PlatformSuiteJson }
  /** Still running at {@link GIVE_UP_MS}: the last read of it. */
  | { status: "gave-up"; suite: PlatformSuiteJson }
  /** `stopped()` said to stop waiting (the view went away). */
  | { status: "stopped" };

/**
 * The two requests a run makes, to this app's Val server: the edge, so a
 * test can answer them.
 */
export type PlatformRunClient = {
  start(input: {
    names: string[] | null;
    again: boolean;
    /** For a proposal's Publish: the suite its `checks` merge check waits for. */
    publish?: boolean;
  }): Promise<
    { ok: true; suite: PlatformSuiteJson } | { ok: false; message: string }
  >;
  /** The suite as it is now; `null` when it could not be read this time. */
  read(id: string): Promise<PlatformSuiteJson | null>;
};

/** {@link PlatformRunClient} over this app's Val server. */
export function platformRunClient(client: ValClient): PlatformRunClient {
  return {
    async start(input) {
      let res;
      try {
        res = await client("/checks/platform/run", "POST", {
          body: {
            ...(input.names !== null ? { names: input.names } : {}),
            again: input.again,
            ...(input.publish === true ? { publish: true } : {}),
          },
          headers: { [VAL_STUDIO_HEADER]: "1" },
        });
      } catch {
        return {
          ok: false,
          message:
            "This app's Val server did not answer, so the checks did not start.",
        };
      }
      if (res.status !== 200) return { ok: false, message: res.json.message };
      return { ok: true, suite: res.json.suite };
    },
    async read(id) {
      const read = await client("/checks/platform/suite", "GET", {
        query: { id },
        headers: { [VAL_STUDIO_HEADER]: "1" },
      }).catch(() => null);
      return read !== null && read.status === 200 ? read.json.suite : null;
    },
  };
}

export async function runChecksOnPlatform(
  client: PlatformRunClient,
  input: {
    /** These checks, or every one (`null`). */
    names: string[] | null;
    /** A person's (or the assistant's) Run again: always runs. */
    again: boolean;
  },
  options: {
    /** Each read of the suite while it runs, the first included. */
    onSuite?: (suite: PlatformSuiteJson) => void;
    /** Whether to stop waiting. */
    stopped?: () => boolean;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  } = {},
): Promise<PlatformRunOutcome> {
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const stopped = options.stopped ?? (() => false);
  const started = await client.start(input);
  if (!started.ok) {
    return { status: "could-not-start", message: started.message };
  }
  let suite = started.suite;
  options.onSuite?.(suite);
  const gaveUpAt = now() + GIVE_UP_MS;
  // Queued: waiting for a browser of Val's free pool, so still to answer.
  while (suite.state === "queued" || suite.state === "running") {
    if (now() >= gaveUpAt) return { status: "gave-up", suite };
    await sleep(POLL_MS);
    if (stopped()) return { status: "stopped" };
    const read = await client.read(suite.id);
    if (stopped()) return { status: "stopped" };
    if (read !== null) {
      suite = read;
      options.onSuite?.(suite);
    }
  }
  return { status: "answered", suite };
}
