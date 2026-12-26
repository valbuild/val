import { z } from "zod";
import { fromError } from "zod-validation-error";
import {
  ContentPublishApi,
  PublishProblem,
  PublishRequestChecks,
  PublishRequestStatus,
  PublishState,
  PublishTabJob,
} from "./contentApi";

/**
 * Reading what content answers.
 *
 * Every type here comes from `contentApi.ts`, which is a copy of the
 * service's own `Api.ts` - so the shapes are not re-derived from what this end
 * wishes it received, and a copy brought up to date fails to compile wherever
 * this CLI has not caught up.
 *
 * The schemas are the runtime half, and they are needed as well as the types:
 * what arrives is JSON over HTTP from a service that versions separately, so a
 * type alone asserts a shape rather than checking one. Each schema is
 * annotated with the copied type it must produce (`z.ZodType<DeclareResponse>`
 * and so on), which is what ties the two halves together - a schema that drifts
 * from the copy does not compile, and an answer that drifts from the schema
 * does not parse. `ValOpsHttp` in `@valbuild/server` reads every other content
 * route the same way.
 *
 * Nothing here is laxer than the copy. An optional field is optional because
 * the service says so; making a required one optional here would hide exactly
 * the drift this file exists to catch.
 */

export type { PublishProblem, PublishState };

export type DeclareBody = ContentPublishApi["/publish"]["POST"]["body"];
export type DeclareResponse = ContentPublishApi["/publish"]["POST"]["res"];
export type ArtifactsResponse =
  ContentPublishApi["/publish/:publishId/artifacts"]["POST"]["res"];
export type VerifyResponse =
  ContentPublishApi["/publish/:publishId/verify"]["POST"]["res"];
export type PromoteResponse =
  ContentPublishApi["/publish/:publishId/promote"]["POST"]["res"];
export type StatusResponse =
  ContentPublishApi["/publish/:publishId"]["GET"]["res"];
export type PublishTokenResponse =
  ContentPublishApi["/publish-token"]["POST"]["res"];

/** An artifact, as it is declared: by key, by hash, by size. */
export type DeclaredArtifact = DeclareBody["artifacts"][number];
/** Permission to write one artifact's bytes to object storage. */
export type UploadSlot = DeclareResponse["uploads"][number];

const publishState: z.ZodType<PublishState> = z.enum([
  "awaiting-artifacts",
  "ready",
  "verified",
  "live",
  "failed",
  "expired",
]);

const publishProblem: z.ZodType<PublishProblem> = z.object({
  code: z.string(),
  message: z.string(),
  hint: z.string().optional(),
  keys: z.array(z.string()).optional(),
});

const uploadSlot: z.ZodType<UploadSlot> = z.object({
  key: z.string(),
  url: z.string(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});

const declareResponse: z.ZodType<DeclareResponse> = z.object({
  publishId: z.string(),
  state: publishState,
  project: z.object({
    publicProjectId: z.string(),
    siteUrl: z.string().nullable(),
  }),
  uploads: z.array(uploadSlot),
  have: z.array(z.string()),
});

const artifactsResponse: z.ZodType<ArtifactsResponse> = z.object({
  state: publishState,
  problems: z.array(publishProblem),
});

/** What content's verify and promote say each of their steps took. */
const stepTimings = z.array(z.object({ step: z.string(), ms: z.number() }));

const verifyResponse: z.ZodType<VerifyResponse> = z.object({
  state: publishState,
  ok: z.boolean(),
  previewUrl: z.string().nullable(),
  problems: z.array(publishProblem),
  timings: stepTimings.optional(),
});

const promoteResponse: z.ZodType<PromoteResponse> = z.object({
  state: publishState,
  url: z.string().nullable(),
  commit: z.string().nullable(),
  timings: stepTimings.optional(),
});

const statusResponse: z.ZodType<StatusResponse> = z.object({
  publishId: z.string(),
  state: publishState,
  buildHash: z.string(),
  missing: z.array(z.string()),
  problems: z.array(publishProblem),
});

const publishTokenResponse: z.ZodType<PublishTokenResponse> = z.object({
  token: z.string(),
  expiresAt: z.string().nullable(),
  publicProjectId: z.string(),
  productionUrl: z.string().nullable(),
});

/**
 * Content answered, and the answer was not one this CLI can act on.
 *
 * Separate from a refusal, which is content saying no in a sentence meant for
 * a person. This is two programs disagreeing - the copy in `contentApi.ts` and
 * the service that has moved on from it - and the two want opposite things
 * said about them.
 */
export class PublishProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublishProtocolError";
  }
}

export const parseDeclare = (body: unknown): DeclareResponse =>
  parse(declareResponse, body, "POST /v1/publish");

export const parseArtifacts = (body: unknown): ArtifactsResponse =>
  parse(artifactsResponse, body, "POST /v1/publish/{id}/artifacts");

export const parseVerify = (body: unknown): VerifyResponse =>
  parse(verifyResponse, body, "POST /v1/publish/{id}/verify");

export const parsePromote = (body: unknown): PromoteResponse =>
  parse(promoteResponse, body, "POST /v1/publish/{id}/promote");

export const parseStatus = (body: unknown): StatusResponse =>
  parse(statusResponse, body, "GET /v1/publish/{id}");

export const parsePublishToken = (
  body: unknown,
  call: string,
): PublishTokenResponse => parse(publishTokenResponse, body, call);

/**
 * What a build targets, and the project's files, as the Studio asks for them.
 *
 * Both are read through `/publish-api` rather than fetched from the loader,
 * because a browser has neither the loader's address nor a credential it would
 * accept. `fetchBuildTarget` in `@valbuild/tanstack-build` is the other half --
 * same shape, a different caller, and it CASTS where this parses.
 *
 * Parsed rather than cast here because of what sits in between: a proxy, a
 * gateway and a service boundary. An HTML error page cast to `BuildTarget`
 * fails several layers down inside rolldown with a message about a module
 * specifier, and the publish that follows would label a build against a layer
 * that was never there.
 *
 * The TYPE is inferred from this schema instead of imported. `BuildTarget` is
 * declared in `@valbuild/tanstack-build`, which has no zod and deliberately
 * almost no dependencies -- it goes into a browser bundle -- and this package
 * is imported by everything. The declarations are kept honest at the one place
 * the value is used: it is passed straight into `buildUserApp({ target })`, so
 * a drift between them is a compile error at that call rather than a runtime
 * surprise.
 */
const buildTargetResponse = z.object({
  base: z.object({
    rev: z.string(),
    shellRev: z.string(),
    rscShellRev: z.string(),
    modules: z.record(z.string(), z.string()),
    rscModules: z.record(z.string(), z.string()),
    paths: z.object({
      baseFromProject: z.string(),
      projectVendorDir: z.string(),
      rscVendorBase: z.string(),
      rscRuntimeSpecifier: z.string(),
      rscRuntimePath: z.string(),
      flightServer: z.string(),
      serverFnBase: z.string(),
    }),
    /*
     * What the base layer is built from and what its chunks export, which
     * `val publish` checks a project's layer against (`BuildTarget.base` in
     * @valbuild/tanstack-build). Declared, because `z.object` DROPS a key it
     * does not name: left out, they never reached the build, and every
     * publish skipped both checks while saying the platform had not sent them.
     * Optional, for a platform that predates them.
     */
    pins: z.record(z.string(), z.string()).optional(),
    exports: z
      .object({
        worker: z.record(z.string(), z.array(z.string())),
        browser: z.record(z.string(), z.array(z.string())),
      })
      .optional(),
    /*
     * Whether the platform serves the Studio's files itself, so the layer is
     * built without the copy `@valbuild/ui/server` embeds (`studioAssets.ts`
     * in @valbuild/tanstack-build). Dropped by this schema until it was named
     * here, every `val publish` built a layer carrying the whole Studio -- some
     * 80 MB of a hosted isolate's 128 MB -- so the site was started again on
     * nearly every request, and the platform now refuses such a layer.
     */
    buildAssets: z.boolean().optional(),
  }),
  project: z.object({
    rev: z.string().nullable(),
    rsc: z.boolean(),
    modules: z.record(z.string(), z.string()),
    css: z.record(z.string(), z.string()),
    workerOnly: z.array(z.string()),
    /*
     * What this layer was built from (`layerInputKey` in
     * @valbuild/tanstack-build), as the publish that sent it declared: a
     * publisher with the same inputs names the layer instead of building it.
     * Null when no publish said, and absent from a content service that
     * predates it -- both mean "build it".
     */
    inputKey: z.string().nullable().optional(),
  }),
  /**
   * The project's branch: what a build is wired at, so its Val saves where
   * publishes commit. Optional, for a content service that predates it.
   */
  branch: z.string().optional(),
});

export type BuildTargetResponse = z.infer<typeof buildTargetResponse>;

/**
 * `null` files is a real answer: a project that has never published.
 *
 * Distinguished from an empty record, which would be a project that published
 * nothing -- and which a build would take as "no entry point" rather than as
 * "there is nothing here yet".
 */
const projectSourceResponse = z.object({
  files: z.record(z.string(), z.string()).nullable(),
  /**
   * The live build's `public/*` artifacts, by hash -- what a publisher with no
   * checkout carries into its build so the site keeps its favicon and images.
   *
   * The loader stores public files PER BUILD, so a build that names none
   * serves none. A publisher with a checkout has them on disk; the Studio has
   * this. Re-declaring one costs nothing: content holds the bytes for the
   * project already and asks for no upload.
   *
   * `null` when content cannot say -- the live build was not published through
   * it -- and absent from a content service that predates it. A publisher
   * must treat both as "unknown", never as "none": publishing on that guess
   * deletes every public file the site has.
   */
  publicFiles: z
    .array(
      z.object({
        key: z.string(),
        sha256: z.string(),
        bytes: z.number().int().nonnegative(),
      }),
    )
    .nullable()
    .optional(),
  /**
   * The URL paths the live build serves from `public/`, as the loader has
   * them -- without the bytes' hashes.
   *
   * The fallback for when `publicFiles` is `null`: a build content has no
   * record of, which is every project cloned from a template seed. A publisher
   * running on the site's own origin can fetch these and build with them;
   * after that publish content holds their hashes and `publicFiles` answers.
   * `null` when the loader serves no build or does not say.
   */
  publicPaths: z.array(z.string()).nullable().optional(),
});

export type ProjectSourceResponse = z.infer<typeof projectSourceResponse>;

/**
 * Whether a managed project can be updated onto its template's current seed,
 * and -- when it is asked with `POST`, the press -- what to build against.
 *
 * An update rebuilds the site as it is on newer dependencies. The loader
 * decides whether there is one; content adds whether the project is managed at
 * all, and the branch head the rebuild is wired at, because an update
 * publishes no content of its own.
 *
 * `target` is a `/build-target` answer whose project half is the SEED's
 * dependency layer, already copied into the project so a publish can name it.
 * Only a `POST` carries it.
 */
const dependencyChange = z.object({
  name: z.string(),
  section: z.enum(["dependencies", "devDependencies"]),
  /** `null` for a dependency the template added. */
  from: z.string().nullable(),
  /** `null` for a dependency the template dropped: it leaves `package.json`. */
  to: z.string().nullable(),
});

const updateTargetResponse = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("current"),
    template: z.string(),
    layerRev: z.string(),
  }),
  z.object({
    status: z.literal("available"),
    template: z.string(),
    /** Empty when only the dependency layer moved, and no version did. */
    changes: z.array(dependencyChange),
    layerRev: z.object({ from: z.string().nullable(), to: z.string() }),
    /** The project's `package.json`, rewritten to the seed's versions. */
    packageJson: z.string(),
    /** The branch head to build at; `null` for a project with no commits. */
    commit: z.string().nullable(),
    branch: z.string(),
    target: buildTargetResponse.optional(),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.string(),
    message: z.string(),
  }),
]);

export type UpdateTargetResponse = z.infer<typeof updateTargetResponse>;
export type DependencyChange = z.infer<typeof dependencyChange>;

export const parseUpdateTarget = (body: unknown): UpdateTargetResponse =>
  parse(updateTargetResponse, body, "/v1/update-target");

export const parseBuildTarget = (body: unknown): BuildTargetResponse =>
  parse(buildTargetResponse, body, "GET /v1/build-target");

export const parseProjectSource = (body: unknown): ProjectSourceResponse =>
  parse(projectSourceResponse, body, "GET /v1/project-source");

// ------------------------------------------------------ publish jobs

/*
 * Publishing as a queued job (valbuild/home docs/technical/publishing.md, "A
 * publish job"): a press is a request, the tab builds and uploads the job it is
 * given, and content runs verify and the seal. Each parser is typed against
 * the copy in `contentApi.ts`, so a copy brought up to date fails to compile
 * here until these follow it.
 */
export type { PublishRequestChecks, PublishRequestStatus, PublishTabJob };

export type PressResponse =
  ContentPublishApi["/publish-requests"]["POST"]["res"];
export type RequestStatusResponse =
  ContentPublishApi["/publish-requests/:requestId"]["GET"]["res"];
export type NextJobResponse =
  ContentPublishApi["/publish-jobs/next"]["POST"]["res"];
export type JobPrepareBody =
  ContentPublishApi["/publish-jobs/:jobId/prepare"]["POST"]["body"];
export type JobStepBody =
  ContentPublishApi["/publish-jobs/:jobId/steps"]["POST"]["body"];
export type JobStepResponse =
  ContentPublishApi["/publish-jobs/:jobId/steps"]["POST"]["res"];
export type JobRenewResponse =
  ContentPublishApi["/publish-jobs/:jobId/renew"]["POST"]["res"];
export type JobCancelResponse =
  ContentPublishApi["/publish-jobs/:jobId/cancel"]["POST"]["res"];
export type JobDiscardResponse =
  ContentPublishApi["/publish-jobs/:jobId/discard"]["POST"]["res"];

const publishRequestChecks: z.ZodType<PublishRequestChecks> = z.object({
  job: z.string(),
  state: z.enum(["checking", "waiting"]),
});

const requestStatus: z.ZodType<PublishRequestStatus> = z.union([
  z.object({ kind: z.literal("queued") }),
  z.object({
    kind: z.literal("publishing"),
    checks: publishRequestChecks.optional(),
  }),
  z.object({ kind: z.literal("live"), commit: z.string() }),
  z.object({
    kind: z.literal("failed"),
    message: z.string(),
    actions: z.array(z.enum(["try-again", "discard", "re-run-build"])),
    job: z.string(),
    movedTo: z
      .object({
        proposal: z.string(),
        displayName: z.string(),
        changes: z.number(),
      })
      .optional(),
    blocked: z.literal(true).optional(),
  }),
  z.object({ kind: z.literal("cancelled") }),
  z.object({ kind: z.literal("nothing-to-publish") }),
]);

const tabJob: z.ZodType<PublishTabJob> = z.object({
  id: z.string(),
  step: z.enum(["prepare", "build", "upload"]).nullable(),
  base: z.string().nullable(),
  patches: z.array(z.string()),
  contentOnly: z.literal(true).optional(),
});

const pressResponse: z.ZodType<PressResponse> = z.object({
  request: requestStatus,
  job: tabJob.nullable(),
});
const requestStatusResponse: z.ZodType<RequestStatusResponse> = z.object({
  request: requestStatus,
  // A state this Studio does not know is no checks to show.
  checks: publishRequestChecks.nullable().optional().catch(undefined),
});
// `/next`, `/prepare` and `/steps` all answer with the job as it now is.
const jobResponse: z.ZodType<JobStepResponse> = z.object({
  job: tabJob.nullable(),
});
const renewResponse: z.ZodType<JobRenewResponse> = z.object({
  renewed: z.boolean(),
});
const cancelResponse: z.ZodType<JobCancelResponse> = z.object({
  cancelled: z.boolean(),
});
const discardResponse: z.ZodType<JobDiscardResponse> = z.object({
  stillHeld: z.array(z.string()),
});

export const parsePress = (body: unknown, call: string): PressResponse =>
  parse(pressResponse, body, call);
export const parseRequestStatus = (body: unknown): RequestStatusResponse =>
  parse(requestStatusResponse, body, "GET /v1/publish-requests/{id}");
export const parseJob = (body: unknown, call: string): JobStepResponse =>
  parse(jobResponse, body, call);
export const parseRenew = (body: unknown): JobRenewResponse =>
  parse(renewResponse, body, "POST /v1/publish-jobs/{id}/renew");
export const parseCancel = (body: unknown): JobCancelResponse =>
  parse(cancelResponse, body, "POST /v1/publish-jobs/{id}/cancel");
export const parseDiscard = (body: unknown): JobDiscardResponse =>
  parse(discardResponse, body, "POST /v1/publish-jobs/{id}/discard");

export type CiRunReportBody = ContentPublishApi["/ci-runs"]["POST"]["body"];
export type NewestCiRunResponse =
  ContentPublishApi["/ci-runs/newest"]["GET"]["res"];

const newestCiRunResponse: z.ZodType<NewestCiRunResponse> = z.object({
  run: z
    .object({
      commit: z.string(),
      status: z.enum(["failed", "succeeded"]),
      url: z.string().nullable(),
    })
    .nullable(),
});
export const parseNewestCiRun = (body: unknown): NewestCiRunResponse =>
  parse(newestCiRunResponse, body, "GET /v1/ci-runs/newest");

/**
 * The `details` of a refusal, when it carries a list of problems.
 *
 * Every non-2xx is `{ statusCode, message, details? }`, and the publish routes
 * put `PublishProblem[]` in `details` - a declaration is answered with EVERY
 * problem rather than the first, because finding them one round trip at a time
 * is how a publish takes six attempts. Anything else in there is somebody
 * else's `details` and is left to the caller's own message.
 */
export function parseProblems(details: unknown): PublishProblem[] {
  const parsed = z.array(publishProblem).safeParse(details);
  return parsed.success ? parsed.data : [];
}

function parse<T>(schema: z.ZodType<T>, body: unknown, call: string): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new PublishProtocolError(
      `${call} answered with something this publisher cannot read: ${fromError(
        parsed.error,
      ).toString()}`,
    );
  }
  return parsed.data;
}
