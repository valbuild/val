/*
 * Building a proposal's staged files and serving the build at its address:
 * valbuild/home `docs/technical/proposals.md`, "Staged files". Val Build
 * builds every one (`docs/technical/builds.md`, "Server builds of
 * proposals"); the Studio asks from its proposals
 * bar, and home's upgrade page for an upgrade's. Each reaches content its own
 * way, so the client is the caller's.
 */

/** A proposal as content answers it, as far as a build reads it. */
export type BuiltProposal = {
  staged?: { inputs: string | null; buildRequired: boolean } | null;
  built?: { hash: string; inputs?: string | null } | null;
  /**
   * A build the platform was asked for and has not served
   * (`buildProposalOnServer`): `pending`, or `failed` with why. Absent from
   * content that does not build.
   */
  serverBuild?: {
    state: "pending" | "failed";
    inputs: string;
    error: string | null;
  } | null;
};

/** The HTTP status an error carries, if it is an answer at all. */
function statusOf(error: unknown): number | null {
  return typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
    ? error.status
    : null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What a build of the proposal came to. */
export type ProposalBuildOutcome<P> =
  | { status: "built"; hash: string | null; proposal: P }
  | { status: "nothing-staged" }
  | { status: "already-built"; hash: string | null }
  | {
      status: "failed";
      message: string;
      /**
       * Stopped by whoever started it (`signal`), not by anything wrong with
       * the build: nothing to fix, and nothing to show as an error.
       */
      cancelled?: true;
      /**
       * What it failed on, when that was a thrown error (a refused or
       * unanswered request): for whoever tells its causes apart, as the
       * assistant's tools do (`toolOutcome.ts` in `@valbuild/ui`).
       */
      cause?: unknown;
    };

/** What a cancelled build answers. */
export const BUILD_CANCELLED_MESSAGE = "The build was cancelled.";

/**
 * Why a build stopped early, as its outcome: `signal.reason` when it was
 * stopped with an `Error` of its own -- a watchdog saying where it stalled --
 * and otherwise a cancel.
 */
function abortedOutcome(signal: AbortSignal | undefined): {
  status: "failed";
  message: string;
  cancelled?: true;
} {
  const reason: unknown = signal?.reason;
  return reason instanceof Error && reason.name !== "AbortError"
    ? { status: "failed", message: reason.message }
    : { status: "failed", message: BUILD_CANCELLED_MESSAGE, cancelled: true };
}

const ABORTED = Symbol("aborted");

/**
 * `work`, or `ABORTED` as soon as `signal` is: a request that never answers
 * is not waited for once the build is stopped. The work itself is not
 * stopped by this -- the caller's `signal` does that where it can -- only no
 * longer waited for.
 */
function orAborted<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T | typeof ABORTED> {
  if (signal === undefined) return work;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise((resolve, reject) => {
    const onAbort = () => resolve(ABORTED);
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Files that never go into a build: lockfiles, at any depth. The same list as
 * content's `NEVER_SHIPPED` (valbuild/home `content/src/val/dependencyFiles.ts`).
 *
 * A merge builds from the site's source with the proposal's files over it,
 * without these (`shippedFiles` there). The proposal's own build has to be
 * made of the same files, or the two are named differently: a merge then
 * never finds the proposal's build held, and builds the whole site again --
 * which is every upgrade, since an upgrade stages a `pnpm-lock.yaml`.
 */
const NEVER_SHIPPED = new Set([
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
]);

export function withoutLockfiles<T>(
  files: Record<string, T>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(files).filter(
      ([path]) => !NEVER_SHIPPED.has(path.slice(path.lastIndexOf("/") + 1)),
    ),
  );
}

/**
 * Whether serving got no answer from content rather than a refusal: the
 * connection failed, or a gateway stopped waiting -- Cloudflare's 52x (524 is
 * "no answer in 100 seconds"), and the 502-504 of anything else in between.
 * Content goes on with the request either way, so the build may well be
 * served.
 */
function gatewayGaveUp(error: unknown): boolean {
  // No answer at all: `fetch` rejects with a TypeError when the connection
  // fails or is cut. Anything else is a failure with words of its own.
  if (error instanceof TypeError) return true;
  const status = statusOf(error);
  if (status === null) return false;
  return (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    (status >= 520 && status <= 527)
  );
}

/** What content answers, in `details.code`, for a project it does not build yet. */
export const SERVER_BUILDS_OFF = "server-builds-off";

/** How often the proposal is read while the platform builds it. */
export const SERVER_BUILD_POLL_MS = 1_000;

/**
 * How long a build by the platform is waited for. It is seconds
 * (valbuild/home `docs/technical/builds.md`, "Server builds of proposals");
 * this is for the platform not
 * answering, never for a build that is merely slow.
 */
export const SERVER_BUILD_WAIT_MS = 4 * 60_000;

/**
 * Where a build by the platform is (`buildProposalOnServer`): reading what is
 * staged, then Val Build building, rendering and serving it.
 */
export type ServerBuildStep =
  | { kind: "reading" }
  | {
      kind: "on-server";
      since: number;
      /** What Val Build says of it, when it says (`buildProgress`). */
      progress?: ServerBuildProgress | null;
    };

/**
 * How far the platform's build is (valbuild/home
 * `GET /proposals/:name/build-progress`): its place in the queue, the step
 * the builder says it is at, and `built` once the builder is done and the
 * build is being checked and served.
 */
export type ServerBuildProgress = {
  queued: number | null;
  step: { label: string; index: number; of: number } | null;
  built: boolean;
};

/** The calls a build by the platform makes. An error carries content's `status`. */
export type ServerBuildClient<P extends BuiltProposal> = {
  /** The proposal, as content answers it. */
  get(name: string): Promise<P>;
  /** Ask the platform to build the staged files `inputs` names: `/build` without a publish. */
  askBuild(name: string, inputs: string): Promise<P>;
  /**
   * How far the build of `inputs` is, or `null` when that cannot be told:
   * content from before it said, or a build of other files. Optional: a
   * client without it shows the build without progress.
   */
  buildProgress?(
    name: string,
    inputs: string,
  ): Promise<ServerBuildProgress | null>;
};

/**
 * Whether an error is content saying it does not build this project yet --
 * or not knowing the request: content from before it built anything refuses
 * a build without a publish as an invalid body (400). Either way nothing is
 * built: the caller says Val Build does not build the project.
 */
function serverBuildsOff(error: unknown): boolean {
  const status = statusOf(error);
  if (status === 400) return true;
  if (status !== 409) return false;
  const body: unknown =
    typeof error === "object" && error !== null && "body" in error
      ? error.body
      : null;
  const details: unknown =
    typeof body === "object" && body !== null && "details" in body
      ? body.details
      : null;
  return (
    typeof details === "object" &&
    details !== null &&
    "code" in details &&
    details.code === SERVER_BUILDS_OFF
  );
}

/**
 * Have the platform build the proposal's staged files and serve the build at
 * its address (valbuild/home `docs/technical/builds.md`, "Server builds of
 * proposals"): nothing is built
 * in this tab, so no bundler is loaded, no builder tab is opened, and a tab
 * that closes meanwhile loses nothing.
 *
 * Content answers at once and builds in a job; the proposal is read until it
 * says the build of these inputs is served, or why it is not. `off` when
 * content does not build this project: nothing builds it instead, and the
 * caller says so.
 *
 * A cancel stops the waiting, not the build: the platform finishes it, and
 * the proposal's address serves it when it renders.
 */
export async function buildProposalOnServer<P extends BuiltProposal>(deps: {
  name: string;
  client: ServerBuildClient<P>;
  onStep?: (step: ServerBuildStep) => void;
  signal?: AbortSignal;
  /** For tests: the clock, and waiting on it. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<ProposalBuildOutcome<P> | { status: "off" }> {
  const now = deps.now ?? Date.now;
  const sleep =
    deps.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const step = deps.onStep ?? (() => {});
  const signal = deps.signal;
  step({ kind: "reading" });
  // The proposal says what is staged: its files are not needed here
  let read;
  try {
    read = await orAborted(deps.client.get(deps.name), signal);
  } catch (error) {
    return { status: "failed", message: messageOf(error), cause: error };
  }
  if (read === ABORTED || signal?.aborted) return abortedOutcome(signal);
  const staged = read.staged;
  if (!staged || staged.inputs === null) return { status: "nothing-staged" };
  if (!staged.buildRequired) return { status: "already-built", hash: null };
  const inputs = staged.inputs;
  /** Where the proposal is: served, failed, replaced, or still being built. */
  const settled = (proposal: P): ProposalBuildOutcome<P> | null => {
    if (proposal.built?.inputs === inputs && proposal.built.hash) {
      return { status: "built", hash: proposal.built.hash, proposal };
    }
    if (
      proposal.serverBuild?.inputs === inputs &&
      proposal.serverBuild.state === "failed"
    ) {
      return {
        status: "failed",
        message: proposal.serverBuild.error ?? "Val Build could not build it.",
      };
    }
    // Staged again since (by anyone): this build is not the one to wait for
    if (proposal.staged && proposal.staged.inputs !== inputs) {
      return {
        status: "failed",
        message:
          "The proposal's files changed while it was being built. Build it again.",
      };
    }
    return null;
  };
  let asked;
  try {
    asked = await orAborted(deps.client.askBuild(deps.name, inputs), signal);
  } catch (error) {
    if (serverBuildsOff(error)) return { status: "off" };
    return { status: "failed", message: messageOf(error), cause: error };
  }
  if (asked === ABORTED) return abortedOutcome(signal);
  // Said only now: a project Val Build does not build never was building there
  const since = now();
  step({ kind: "on-server", since });
  const first = settled(asked);
  if (first !== null) return first;
  while (now() - since < SERVER_BUILD_WAIT_MS) {
    if ((await orAborted(sleep(SERVER_BUILD_POLL_MS), signal)) === ABORTED) {
      return abortedOutcome(signal);
    }
    let proposal;
    try {
      proposal = await orAborted(deps.client.get(deps.name), signal);
    } catch (error) {
      // A gateway that gave up, or no answer at all, is asked again: the
      // build goes on. Anything else (signed out, the proposal gone) is
      // content's answer, and the same next time.
      if (!gatewayGaveUp(error)) {
        return { status: "failed", message: messageOf(error), cause: error };
      }
      step({ kind: "on-server", since });
      continue;
    }
    if (proposal === ABORTED) return abortedOutcome(signal);
    const outcome = settled(proposal);
    if (outcome !== null) return outcome;
    // Said again, so a watchdog sees it waiting, not stalled -- with how far
    // it is, when Val Build says. Never a reason to stop waiting.
    const progress =
      deps.client.buildProgress === undefined
        ? null
        : await deps.client.buildProgress(deps.name, inputs).catch(() => null);
    step({ kind: "on-server", since, progress });
  }
  return {
    status: "failed",
    message: `Val Build did not finish the build in ${Math.round(SERVER_BUILD_WAIT_MS / 60_000)} minutes. Try again.`,
  };
}
