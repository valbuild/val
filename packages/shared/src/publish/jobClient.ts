import {
  parseBuildTarget,
  parseCancel,
  parseDiscard,
  parseJob,
  parseNewestCiRun,
  parsePress,
  parseRenew,
  parseRequestStatus,
  type BuildTargetResponse,
  type JobStepBody,
  type PressResponse,
  type PublishRequestStatus,
  type PublishTabJob,
} from "../internal";
import { z } from "zod";
import { callJson, publishApiOf } from "./publishClient";

/**
 * Publishing as a queued job, as a Studio tab speaks it.
 *
 * valbuild/home's docs/technical/publishing.md, "A publish job", is the
 * design: a press is a REQUEST that returns at once; the tab that pressed runs
 * the job it is given -- prepare, build, upload -- and content runs verify and
 * the seal. Everything goes through this deployment: the job routes through
 * the publish proxy, and the prepare through this server's own route, which is
 * the one place a job's sources can be computed.
 */
/**
 * How a merge goes past the site's checks (valbuild/home
 * `docs/plans/checks.md`, phase 3): `anyway`, Publish anyway over a check
 * that fails in the proposal, for those who hold Publish past failing
 * checks; `without-waiting`, "Publish without waiting for checks" while they
 * have not answered. Content records either, and refuses what the person may
 * not do.
 */
export type PastChecks = "anyway" | "without-waiting";

/** The merge's `anyway`: the person's choices, and Publish anyway over the checks. */
function anywayOf(
  anyway: "types"[] | undefined,
  pastChecks: PastChecks | undefined,
): { anyway?: ("types" | "checks")[] } {
  const over: ("types" | "checks")[] = [...(anyway ?? [])];
  if (pastChecks === "anyway") over.push("checks");
  return over.length > 0 ? { anyway: over } : {};
}

export type StudioJobClient = {
  /** A press of Publish. Idempotent on `requestId`. */
  press(requestId: string, tab: string): Promise<PressResponse>;
  /**
   * Publish in a proposal: press the merge of `proposal`. Idempotent on
   * `requestId`, as `press` is; the merge checks run first and may refuse it.
   * From the press on it is a request like any other.
   */
  pressMerge(
    proposal: string,
    requestId: string,
    tab: string,
    /**
     * The checks the person chose to publish over, having been told what
     * failed: `types`, an upgrade's new type errors (Publish anyway on home's
     * upgrade page). Content refuses it over anything else.
     */
    anyway?: "types"[],
    /**
     * The message of the commit Publish makes first, in a project connected
     * to git (the proposal's branch, before it merges): from the project's
     * `studio.commitMessage` setting. Absent: content's default.
     */
    commitMessage?: string,
    /** Past the site's checks: see {@link PastChecks}. */
    pastChecks?: PastChecks,
  ): Promise<PressResponse>;
  /** Try again: resume a paused queue and press anew. */
  tryAgain(requestId: string, tab: string): Promise<PressResponse>;
  /**
   * Where a press is. Asking is also how content knows the editor is still
   * there for a publish whose checks failed: it waits for them only while
   * their Studio asks.
   */
  requestStatus(requestId: string): Promise<PublishRequestStatus>;
  /** A free tab asking for queued work. */
  next(tab: string): Promise<PublishTabJob | null>;
  /** The job's prepare, by this server: its sources, and content's archive of them. */
  prepare(job: PublishTabJob, tab: string): Promise<PreparedJob>;
  /** The tab reports a step it ran. */
  step(jobId: string, body: JobStepBody): Promise<PublishTabJob | null>;
  /** The tab is still building. `false`: it no longer holds the job. */
  renew(jobId: string, tab: string): Promise<boolean>;
  cancel(jobId: string): Promise<boolean>;
  /** Discard a failed job's changes; answers what another job still holds. */
  discard(jobId: string): Promise<string[]>;
  /**
   * Connected: the newest CI run the branch's workflow reported -- where
   * "View run" goes for a build that failed. `null` when none was reported.
   */
  newestCiRun(): Promise<{
    status: "failed" | "succeeded";
    url: string | null;
  } | null>;
};

/** What the tab builds a job from: `/api/val/publish-job-prepare`'s answer. */
export type PreparedJob = {
  job: PublishTabJob | null;
  sourceFiles: Record<string, string | null>;
  binaryFiles: Record<string, string>;
  binaryFilesUnread: string[];
  branch: string | null;
  /** Can this tab build the job from these sources? See the route's `buildable`. */
  buildable: boolean;
  /**
   * What to build against, when it is not the site's: a merge of a proposal
   * that changed its dependencies builds on the proposal's own framework and
   * layer (valbuild/home `docs/technical/builds.md`, "The proposal's layer").
   * Absent, the deploy asks
   * the site's, as it always did.
   */
  target?: BuildTargetResponse;
};

export function createStudioJobClient(
  options: (
    | { api: string }
    | {
        /** Content's publish API itself: see `PublishApiAt`. */
        publishApi: string;
        /** The project's proposals on content, `<content>/v1/<org>/<project>/proposals`. */
        proposalsApi: string;
      }
  ) & { fetchImpl?: typeof fetch },
): StudioJobClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const publishApi = publishApiOf(options);
  const proposalsApi =
    "proposalsApi" in options
      ? options.proposalsApi.replace(/\/+$/, "")
      : `${options.api.replace(/\/+$/, "")}/proposals-api`;
  const proxy = (path: string, method: "GET" | "POST", body?: unknown) =>
    callJson(fetchImpl, `${publishApi}${path}`, method, body);
  const job = (jobId: string, step: string) =>
    `/publish-jobs/${encodeURIComponent(jobId)}/${step}`;

  return {
    press: async (requestId, tab) =>
      parsePress(
        await proxy("/publish-requests", "POST", { requestId, tab }),
        "POST /v1/publish-requests",
      ),
    pressMerge: async (
      proposal,
      requestId,
      tab,
      anyway,
      commitMessage,
      pastChecks,
    ) =>
      parsePress(
        /*
         * Through the proposals proxy, not the publish one: the merge is
         * pressed by a person, who content records as having asked for it.
         */
        await callJson(
          fetchImpl,
          `${proposalsApi}/${encodeURIComponent(proposal)}/merge`,
          "POST",
          {
            requestId,
            tab,
            ...anywayOf(anyway, pastChecks),
            ...(pastChecks === "without-waiting"
              ? { withoutWaiting: true }
              : {}),
            ...(commitMessage !== undefined && commitMessage.trim() !== ""
              ? { commitMessage }
              : {}),
          },
        ),
        "POST /v1/proposals/{name}/merge",
      ),
    tryAgain: async (requestId, tab) =>
      parsePress(
        await proxy("/publish-requests/try-again", "POST", { requestId, tab }),
        "POST /v1/publish-requests/try-again",
      ),
    requestStatus: async (requestId) => {
      const answer = parseRequestStatus(
        await proxy(
          `/publish-requests/${encodeURIComponent(requestId)}`,
          "GET",
        ),
      );
      /*
       * Its checks before the seal (valbuild/home `docs/plans/checks.md`,
       * decision 13), carried on the status they belong to: only a publish
       * still publishing has any.
       */
      return answer.request.kind === "publishing" && answer.checks
        ? { ...answer.request, checks: answer.checks }
        : answer.request;
    },
    next: async (tab) =>
      parseJob(
        await proxy("/publish-jobs/next", "POST", { tab }),
        "POST /v1/publish-jobs/next",
      ).job,
    prepare: async (tabJob, tab) => {
      /*
       * A merge's job is prepared by content, from the proposal's last save
       * (`/publish-jobs/:id/merge-prepare`): this server's prepare knows the
       * site's pending changes, and `merge:<name>` is none of them. Here,
       * rather than only where Publish was pressed in the proposal, so any
       * tab that is handed the merge can build it: the builder tab a page
       * that cannot build opens, or a free tab taking queued work.
       */
      if (tabJob.patches.some(isMergeChange)) {
        const merged = MergePrepareAnswer.parse(
          await proxy(job(tabJob.id, "merge-prepare"), "POST", { tab }),
        );
        return {
          job: merged.job,
          sourceFiles: merged.sourceFiles,
          binaryFiles: {},
          binaryFilesUnread: [],
          branch: null,
          buildable: true,
          ...(merged.target !== undefined
            ? { target: parseBuildTarget(merged.target) }
            : {}),
        };
      }
      // A site change's job is prepared by Val's server, which has the
      // site's schemas; only the Studio's, through its own origin, runs one.
      if (!("api" in options)) {
        throw new Error(
          "Only a merge's job can be run here: a site change's job needs the Studio.",
        );
      }
      const answer = await callJson(
        fetchImpl,
        `${options.api.replace(/\/+$/, "")}/publish-job-prepare`,
        "POST",
        { jobId: tabJob.id, tab, patchIds: tabJob.patches },
      );
      return parsePreparedJob(answer);
    },
    step: async (jobId, body) =>
      parseJob(
        await proxy(job(jobId, "steps"), "POST", body),
        "POST /v1/publish-jobs/{id}/steps",
      ).job,
    renew: async (jobId, tab) =>
      parseRenew(await proxy(job(jobId, "renew"), "POST", { tab })).renewed,
    cancel: async (jobId) =>
      parseCancel(await proxy(job(jobId, "cancel"), "POST", {})).cancelled,
    discard: async (jobId) =>
      parseDiscard(await proxy(job(jobId, "discard"), "POST", {})).stillHeld,
    newestCiRun: async () =>
      parseNewestCiRun(await proxy("/ci-runs/newest", "GET")).run,
  };
}

/** A job's change that merges a proposal: `merge:<name>` (content's `mergeChange`). */
export function isMergeChange(change: string): boolean {
  return change.startsWith("merge:");
}

/** `/publish-jobs/:id/merge-prepare`'s answer: the merge's files, from content. */
export const MergePrepareAnswer = z.object({
  job: z
    .object({
      id: z.string(),
      step: z.enum(["prepare", "build", "upload"]).nullable(),
      base: z.string().nullable(),
      patches: z.array(z.string()),
      /*
       * A merge that changes only content goes live on the live build, and this
       * tab builds nothing (valbuild/home `docs/technical/proposals.md`, "How
       * the merge job is built"). Dropped by an object that did not name it,
       * and the tab then read a job nobody builds as one it had lost.
       */
      contentOnly: z.literal(true).optional(),
    })
    .nullable(),
  sourceFiles: z.record(z.string(), z.string().nullable()),
  /*
   * The proposal's own build target, when it changed the dependencies. Read
   * by `parseBuildTarget`, the one reading of a build target there is.
   */
  target: z.unknown().optional(),
});

/** `/api/val/publish-job-prepare`'s answer, checked: it crossed a network. */
const preparedJob = z.object({
  sourceFiles: z.record(z.string(), z.string().nullable()),
  binaryFiles: z.record(z.string(), z.string()),
  binaryFilesUnread: z.array(z.string()),
  branch: z.string().nullable(),
  buildable: z.boolean().optional(),
});

function parsePreparedJob(body: unknown): PreparedJob {
  const job = parseJob(body, "POST /api/val/publish-job-prepare").job;
  const parsed = preparedJob.safeParse(body);
  if (!parsed.success)
    throw new Error(
      "The server's publish prepare answered with something this Studio cannot read.",
    );
  const { buildable, ...rest } = parsed.data;
  return { job, ...rest, buildable: buildable ?? true };
}
