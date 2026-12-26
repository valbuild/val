import type {
  ExternalBinding,
  ExternalCallOpts,
  ExternalRegistry,
} from "./externalRegistry";
import type { ExternalIssue } from "./externalRecords";
import { STORE_ONLY } from "./externalReads";
import {
  alreadyLive,
  planExternalPublish,
  type ExternalStep,
} from "./externalPublish";
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  utf8ToBytes,
} from "./bytes";
import type { ValContentVersion, ValProposal } from "./proposal";
/* eslint-disable @typescript-eslint/no-unused-vars */
import {
  commitCarriesFiles,
  commitCarriesRemoteFiles,
} from "./commitCarriesRemoteFiles";
import {
  ValModules,
  PatchId,
  ModuleFilePath,
  Json,
  SourcePath,
  ValidationError,
  SerializedSchema,
  ValConfig,
  Internal,
  FileSource,
  MediaSource,
  Schema,
  SelectorSource,
  hasRemoteFileSchema,
} from "@valbuild/core";
import { ReifiedPreview, extractValModules } from "@valbuild/core";
import { ProposalCodeModeRead } from "./proposalCodeMode";
import {
  Api,
  ParentRef,
  Patch,
  ServerOf,
  VAL_ENABLE_COOKIE_NAME,
  VAL_SESSION_COOKIE,
  VAL_STATE_COOKIE,
  VAL_STUDIO_HEADER,
  ValCookies,
  ValServerError,
  ValServerErrorStatus,
  parseJob,
  AnalyticsBeacon,
  AIToolCallSummaries,
  AITranscriptEntry,
  type ModuleVersion,
  type ProjectVersion,
  type ManifestJsonT,
  type StatManifestT,
  type Problem,
} from "@valbuild/shared/internal";
import type { JwtFailureReason, JwtResult } from "./jwt";
import { clientConfig, historyBranchOf } from "./clientConfig";
import { z } from "zod";
import { parseRangeHeader } from "./httpRange";
import { isPublicFilePath, isSafePatchId } from "./safeFilePath";
import {
  isHlsPlaylistPath,
  rewriteDraftPlaylist,
} from "./rewriteDraftPlaylist";
import { readCommittedBinaryFiles } from "./readCommittedBinaryFiles";
import { splitJobPrepare } from "./jobPrepare";
import { computePatchesToDrop, DroppedPatch } from "./computePatchesToDrop";
import {
  AuthorId,
  BaseSha,
  CommitSha,
  draftOverlay,
  formatPatchSourceError,
  OrderedPatches,
  SchemaSha,
  SourcesSha,
  ValOps,
  type GenericErrorMessage,
  type PatchSourceError,
  type PreparedCommit,
  bufferReader,
} from "./ValOps";
import { fromError } from "zod-validation-error";
import type { StudioCheckInput } from "./studioValidation";
import type { ValOpsHttp } from "./ValOpsHttp";
import type { ValPatchStore } from "./ValOpsMemory";
import { isFsOps, isHttpOps, isMemoryOps } from "./opsKind";
import { checksPagesConfig, pageRouterKeys } from "./checksPages";
import { resolveCheckPages } from "@valbuild/checks";
import type { ValServerPlatform } from "./platform";
import {
  IntegratedServerJwtPayload,
  sessionAuth,
  sessionErrorMessage,
  type SessionAuth,
} from "./sessionAuth";
import { setSessionReader } from "./readOnlySession";
import { result } from "@valbuild/core/fp";
import type { HistoryError } from "./history/HistoryError";
import { historyErrorMessage } from "./history/HistoryError";
import { getHistoricalPatchSet } from "./history/getHistoricalPatchSet";
import { getModuleAtCommit } from "./history/getModuleAtCommit";
import { getSettings } from "./getSettings";
import {
  forwardToStudioApi,
  type AdminProxyResult,
  type ValBuildCredential,
} from "./adminProxy";
import type { RemoteFileAuth } from "./valServerConfig";
import { VERSION as SERVER_VERSION } from "./version";
import {
  getErrorMessageFromUnknownJson,
  newestCommitSha,
} from "@valbuild/shared/internal";
import { createSketchpadRoutes } from "./sketchpads/sketchpadRoutes";
import {
  DEFAULT_ANALYTICS_INGEST_URL,
  forwardAnalyticsBeacon,
  prepareAnalyticsForward,
  warnAnalyticsUnauthorizedOnce,
} from "./analyticsForward";
import { VAL_CLIENT_HEADERS } from "./valClient";
import { fetchFresh } from "./crossRequest";
import { moduleFilePathOfRoute } from "./routePath";
import { isLastingAnswer } from "./head";
import {
  readPlatformChecks,
  readPlatformScreenshot,
  readPlatformSuite,
  startPlatformChecks,
  type PlatformCredential,
} from "./platformChecks";

export type ValServerOptions = {
  route: string;
  valEnableRedirectUrl?: string;
  valDisableRedirectUrl?: string;
  formatter?: (code: string, filePath: string) => string | Promise<string>;
  valBuildUrl?: string;
  valContentUrl: string;
  /**
   * Where a self-hosted site's content analytics beacons are forwarded, in
   * `http` mode. `initHandlerOptions` resolves it (the `valAnalyticsIngestUrl`
   * option, then `VAL_ANALYTICS_INGEST_URL`); absent is
   * {@link DEFAULT_ANALYTICS_INGEST_URL}.
   */
  valAnalyticsIngestUrl?: string;
  valSecret?: string;
  apiKey?: string;
  project?: string;
  config: ValConfig;
  /** The project's external-record adapters; see `externalRegistryOf`. */
  external?: ExternalRegistry;
  /**
   * The framework binding this server runs under, and its version: shown in
   * the Studio's version list (`/versions`) and nowhere else. Absent where no
   * binding said -- the demo, a test -- and the list then names no framework.
   */
  framework?: { name: "next" | "tanstack"; version: string };
  /**
   * Called after a save has applied its patches, with the files it produced.
   *
   * EXPERIMENTAL. The seam a host needs when "commit" does not mean "write to
   * the working tree and let git take it from here". `patchedSourceFiles` is
   * already path -> content (null = delete), which is what such a host
   * publishes, so this hands over the thing that already exists rather than
   * inventing a format.
   *
   * It runs AFTER the files are saved, not instead: the save is what makes the
   * patches consumed, and a host that also wants them elsewhere is adding a
   * destination, not replacing one. Throwing here fails the save.
   */
  commitPrepared?: (commit: {
    patchedSourceFiles: Record<string, string | null>;
  }) => Promise<void>;
  /**
   * What a publish DOES, in `http` mode.
   *
   * EXPERIMENTAL. By default a publish there is a git commit through the
   * content API — the content service holds the patches, and publishing means
   * turning them into a commit on the project's repository. A host whose
   * "publish" is something else entirely (this one builds the site and flips a
   * pointer) has no way to say so.
   *
   * The default is handed over as {@link CommitContext.commitToGit} rather than
   * simply skipped, and that is the whole point: it lets a host REPLACE the
   * commit (never call it) or ADD to it (call it, then do its own work with the
   * files). Those are two genuinely different products — one where the
   * repository is the source of truth and one where the build is — and this
   * seam should not decide which.
   *
   * Return what the route should report. Throwing fails the publish, with the
   * patches left where they were.
   */
  publishOverride?: (context: CommitContext) => Promise<CommitResult>;
};

/** What {@link ValServerOptions.publishOverride} is given. */
export type CommitContext = {
  /** The files this commit produced: `path -> content`, `null` = delete. */
  patchedSourceFiles: Record<string, string | null>;
  /** Everything else the commit knows, for a host that needs more. */
  preparedCommit: PreparedCommit;
  message: string;
  authorId: AuthorId;
  /**
   * The default: a git commit through the content API.
   *
   * Call it to publish to the repository as well, or leave it alone to replace
   * that step. Not calling it means the patches are NOT marked published by the
   * content API, so a host that replaces the commit owns that too.
   */
  commitToGit: () => Promise<CommitResult>;
};

/** What a publish reports back, in either shape. */
export type CommitResult =
  | {
      isNotFastForward?: boolean;
      updatedFiles: string[];
      commit: CommitSha;
      /**
       * The commit this one was built on.
       *
       * Optional because it is only as available as the content service is
       * willing to say: a service that predates this field sends nothing, and
       * `undefined` there means "not reported", never "this commit has no
       * parent". A host that needs it has to handle its absence rather than
       * treat it as a root commit.
       *
       * What it is FOR: a host that keeps its own record of what each commit
       * changed -- a build cache, an incremental publisher -- can only tell
       * whether its record is complete by chaining the commits it holds back to
       * the one it last built. Without a parent the record is a set of
       * snapshots with no way to notice a gap, and a commit made by somebody
       * else in between is silently absent rather than detected.
       *
       * Not `CommitSha`-typed for the same reason it is optional: it is
       * reported by a remote service and validated on arrival, and a branded
       * type here would suggest this end had checked it.
       */
      parent?: string;
      /**
       * The git tree this commit points at.
       *
       * Optional for the same reason as {@link parent}. A tree hash identifies
       * the CONTENT of a commit rather than the commit itself, so two commits
       * with the same tree are the same source -- which is what lets a host
       * recognise that a commit it is being asked to build is one it has built
       * already, under a different sha, and skip the work.
       */
      tree?: string;
      branch: string;
      /**
       * The chain version the publish moved the branch to, where the content
       * service versions its chain and the publish applied anything. Passed
       * on to the Studio, so a `/stat` read before the publish is dropped.
       */
      headVersion?: number;
      error?: undefined;
    }
  | { isNotFastForward?: boolean; error: GenericErrorMessage };

export type ValServerConfig = ValServerOptions &
  (
    | {
        mode: "fs";
        cwd: string;
        config: ValConfig;
      }
    | {
        mode: "http";
        apiKey: string;
        project: string;
        /**
         * The repository this project's commits are mirrored into, if any.
         *
         * Absent is a project whose content service is the store of record --
         * which is every project that has not attached a repository, and the
         * normal case. See `git` on {@link ValApiOptions}.
         */
        git?: { commit: string; branch: string };
        root?: string;
        /** See `projectSource` on {@link ValApiOptions}. */
        projectSource?: Record<string, string>;
        /** See `moduleDependencies` on {@link ValApiOptions}. */
        moduleDependencies?: Record<string, string[]>;
        /** See `publishJob` on {@link ValApiOptions}. */
        publishJob?: string;
        /** See `publishBuild` on {@link ValApiOptions}. */
        publishBuild?: string;
        /** See `proposal` on {@link ValApiOptions}. */
        proposal?: ValProposal;
        /** See `contentVersion` on {@link ValApiOptions}. */
        contentVersion?: ValContentVersion;
        config: ValConfig;
      }
    /**
     * EXPERIMENTAL -- a host that holds the project's source itself.
     *
     * Neither of the other two fits a host that builds and publishes its own
     * output: `fs` assumes a working tree it can watch and write, and `http`
     * assumes Val's content service owns the patch chain and that a commit is a
     * git commit. See {@link ValOpsMemory}, and `commitPrepared` above for
     * where the publish goes.
     */
    | {
        mode: "memory";
        /** The project's source, by path. */
        sourceFiles: Record<string, string>;
        /** Where pending patches live. Defaults to memory; see ValPatchStore. */
        patchStore?: ValPatchStore;
        /** See ValServerOverrides. Off by default; memory mode authenticates. */
        unsafelyAllowUnauthenticated?: boolean;
        config: ValConfig;
      }
  );

export type ValServer = ServerOf<Api>;

/** What `/save` answers: see `saveChanges`. */
type SaveAnswer = Awaited<ReturnType<ValServer["/save"]["POST"]>>;

/**
 * Where a local file a publish commits is written. Fixed: it was configurable
 * (`files.directory` in val.config.ts), nobody configured it, and the schemas
 * have their own `dir` for any collection that wants somewhere else.
 */
const FILES_DIRECTORY = "/public/val";

const NO_PUBLISH_JOB =
  "This deployment cannot prepare a publish job for this project.";

/**
 * `/validate` and `/validate/fix` on a platform without the full check (a
 * server in a browser tab). 501: nothing the caller does makes it available,
 * so the Studio offers no Try again.
 */
const studioValidationUnavailable: {
  status: 501;
  json: { message: string };
} = {
  status: 501,
  json: {
    message:
      "Checking everything needs the project's files and Val's file hosts, and this Studio runs without them.",
  },
};

const checksUnavailable: { status: 501; json: { message: string } } = {
  status: 501,
  json: {
    message:
      "Checks run in local development (fs mode), on your own machine: run `npx val check`, or open the Studio of `pnpm dev`. Running them on Val's platform comes in a later release.",
  },
};

const checksNeedStudioHeader: { status: 403; json: { message: string } } = {
  status: 403,
  json: { message: `Running checks needs the ${VAL_STUDIO_HEADER} header.` },
};

/**
 * The site's own address, from the request that asked for a run: checks run
 * against the app that serves this Studio. A request whose `Origin` is not
 * this host is refused (null): a page elsewhere must not point a browser on
 * this machine at an address of its choosing.
 */
export function checksSiteUrl(headers: {
  host?: string;
  origin?: string;
  "x-forwarded-proto"?: string;
}): string | null {
  const host = headers.host;
  if (!host) return null;
  if (headers.origin !== undefined) {
    try {
      const origin = new URL(headers.origin);
      return origin.host === host ? origin.origin : null;
    } catch {
      return null;
    }
  }
  const proto =
    headers["x-forwarded-proto"]?.split(",")[0]?.trim() === "https"
      ? "https"
      : "http";
  return `${proto}://${host}`;
}

const valServerParts = (
  valModules: ValModules,
  options: ValServerConfig,
  callbacks: ValServerCallbacks,
  /**
   * The Node-only parts, passed in. `createValServer` passes `nodePlatform`;
   * the demo passes the browser one. See {@link ValServerPlatform}.
   */
  platform: ValServerPlatform,
): {
  routes: ServerOf<Api>;
  proposalsApiAs: (profileId: AuthorId) => ValServerProposalsApi;
} => {
  const { decodeJwtWithoutVerifying, encodeJwt, getExpire, verifyJwt } =
    platform.jwt;
  const AIContentBlock = z.union([
    z.object({
      type: z.literal("text"),
      text: z.string(),
    }),
    z.object({
      type: z.literal("image_url"),
      url: z.string(),
    }),
  ]);
  const AIMessageContent = z.union([z.string(), z.array(AIContentBlock)]);
  const ProfilesResponse = z.object({
    profiles: z.array(
      z.object({
        profileId: z.string(),
        fullName: z.string(),
        email: z.string().optional(),
        avatar: z
          .object({
            url: z.string(),
          })
          .nullable(),
      }),
    ),
  });
  const serverOps = platform.createOps(valModules, options);
  /**
   * Val's platform, as a hosted app's Studio reaches it for checks: the app's
   * key, with the signed-in editor named. Null outside proxy mode, or for
   * someone not signed in (the reason, for a 401).
   */
  const checksPlatform = (
    cookies: Partial<Record<"val_session", string>>,
  ):
    | {
        status: "ok";
        contentUrl: string;
        project: string;
        credential: PlatformCredential;
        target: { kind: "site" } | { kind: "proposal"; name: string };
      }
    | { status: 401 | 501; message: string } => {
    if (options.mode !== "http") {
      return {
        status: 501,
        message:
          "Checks run on Val's platform for a hosted app. Here they run on this machine: the Checks view's local runs.",
      };
    }
    const auth = getAuth(cookies);
    if (auth.error || !("id" in auth) || auth.id === null) {
      return {
        status: 401,
        message: auth.error ?? "Sign in to run the site's checks.",
      };
    }
    return {
      status: "ok",
      contentUrl: options.valContentUrl,
      project: options.project,
      credential: { apiKey: options.apiKey, profileId: auth.id },
      target: options.proposal
        ? { kind: "proposal", name: options.proposal.name }
        : { kind: "site" },
    };
  };
  /** For `checks.pages`: the page routers' keys, from the modules. */
  const checksPageRouters = async () => {
    const extracted = await extractValModules(valModules);
    return pageRouterKeys(extracted.serializedSchemas, extracted.sources);
  };
  /**
   * A read of the chain, with the project version it was read at: the
   * store's own `seq` taken BEFORE the read (fs, memory), so the answer is
   * never behind the `seq` it carries, or the content service's
   * `headVersion` from the read itself (http).
   */
  const readAtVersion = async <T extends { headVersion?: number }>(
    read: () => Promise<T>,
  ): Promise<[T, ProjectVersion]> => {
    const before = await serverOps.projectVersion();
    const value = await read();
    return [
      value,
      value.headVersion !== undefined
        ? { build: before.build, seq: value.headVersion }
        : before,
    ];
  };
  const getAuthorizeUrl = (publicValApiRe: string, token: string): string => {
    if (!options.project) {
      throw new Error("Project is not set");
    }
    if (!options.valBuildUrl) {
      throw new Error("Val build url is not set");
    }
    const url = new URL(`/authorize`, options.valBuildUrl);
    url.searchParams.set(
      "redirect_uri",
      encodeURIComponent(`${publicValApiRe}/callback`),
    );
    url.searchParams.set("state", token);
    return url.toString();
  };
  const commit =
    options.mode === "http"
      ? (options.git?.commit as CommitSha | undefined)
      : undefined;

  const getAppErrorUrl = (error: string): string => {
    if (!options.project) {
      throw new Error("Project is not set");
    }
    if (!options.valBuildUrl) {
      throw new Error("Val build url is not set");
    }
    const url = new URL(`/authorize`, options.valBuildUrl);
    url.searchParams.set("error", encodeURIComponent(error));
    return url.toString();
  };

  const consumeCode = async (
    code: string,
  ): Promise<{
    sub: string;
    exp: number;
    org: string;
    project: string;
    token: string;
  } | null> => {
    if (!options.project) {
      throw new Error("Project is not set");
    }
    if (!options.valBuildUrl) {
      throw new Error("Val build url is not set");
    }
    const url = new URL(`/api/val/auth/token`, options.valBuildUrl);
    url.searchParams.set("code", encodeURIComponent(code));
    if (!options.apiKey) {
      return null;
    }
    return fetchFresh(url, {
      method: "POST",
      headers: getAuthHeaders(options.apiKey, "application/json"), // NOTE: we use apiKey as auth on this endpoint (we do not have a token yet)
    })
      .then(async (res) => {
        if (res.status === 200) {
          const token = await res.text();
          // NOTE: this token is signed by val.build with a key we do not
          // hold, so we cannot verify it. What stands in for a signature check
          // is where it came from: the POST above, authenticated with the
          // project's api key, to the configured `valBuildUrl`. It is not user
          // input - but it is only as trustworthy as that host and that
          // channel, and `valBuildUrl` is overridable (`opts.valBuildUrl`,
          // `VAL_BUILD_URL`) and not required to be https. Point it at a plain
          // http host and this payload - which is re-signed into the session
          // cookie below - is whatever the network says it is.
          const decoded = decodeJwtWithoutVerifying(token);
          if (!decoded.success) {
            return null;
          }
          const verification = ValAppJwtPayload.safeParse(decoded.data);
          if (!verification.success) {
            return null;
          }
          return {
            ...verification.data,
            token,
          };
        } else {
          Internal.log.debug("Failed to get data from code: ", res.status);
          return null;
        }
      })
      .catch((err) => {
        Internal.log.debug("Failed to get user from code: ", err);
        return null;
      });
  };

  /**
   * `/admin/proxy/*`, for Val Build's web components in the Studio: forwarded
   * to the Studio API on the content server. See `adminProxy.ts` for what is
   * forwarded and why.
   *
   * Three refusals before anything leaves this server, and the `code`s are
   * the ones the components act on:
   * - no `x-val-studio` header: 403, since a cross-site request cannot set it;
   * - no Val Build behind this Studio (no `valBuildUrl`, or fs mode without
   *   a `val login`): 404 `not-connected`, which the component shows as such
   *   rather than as an outage — though `/admin/status` keeps the Studio from
   *   mounting it at all in that case;
   * - a deployed Studio without a valid session: 401 `unauthenticated`, which
   *   the component answers by asking the Studio to sign in.
   */
  const adminProxy = async (
    method: "GET" | "POST" | "PUT" | "DELETE",
    req: {
      path: string;
      rawQuery: string;
      body: unknown;
      headers: Partial<Record<typeof VAL_STUDIO_HEADER, string>>;
      cookies: Partial<Record<typeof VAL_SESSION_COOKIE, string>>;
    },
  ): Promise<AdminProxyResult> => {
    if (req.headers[VAL_STUDIO_HEADER] !== "1") {
      return {
        status: 403,
        json: {
          code: "forbidden",
          message: `Requests to the Val Build proxy need the ${VAL_STUDIO_HEADER} header.`,
        },
      };
    }
    const credential = await getValBuildCredential(req.cookies);
    if (credential.status !== "ok" || !options.valBuildUrl) {
      if (!serverOps.requiresAuth || !options.valBuildUrl) {
        return {
          status: 404,
          json: {
            code: "not-connected",
            message: "This Studio is not connected to Val Build.",
          },
        };
      }
      return {
        status: 401,
        json: {
          code: "unauthenticated",
          message:
            credential.status === "invalid"
              ? credential.message
              : "Sign in to Val Build.",
        },
      };
    }
    // To the content server, which serves the Studio API: Val Build's sign-in
    // (`valBuildUrl`) is what makes the credential, the content server is
    // what the components' data comes from.
    return forwardToStudioApi({
      method,
      path: req.path,
      rawQuery: req.rawQuery,
      body: req.body,
      credential: credential.credential,
      contentUrl: options.valContentUrl,
    });
  };

  /**
   * What this Studio can act on Val Build with, for the editor in front of it:
   *
   * - the session's token, in a deployed Studio (and in a local one where
   *   someone signed in through the Studio anyway);
   * - otherwise, in fs mode, the developer's own `val login` token from
   *   `.val/pat.json` — the same file `val validate --fix` reads.
   *
   * An api key is never one of them: it is the project, not a person, and
   * these requests are answered with a person's projects.
   */
  const getValBuildCredential = async (
    cookies: Partial<Record<typeof VAL_SESSION_COOKIE, string>>,
  ): Promise<
    | { status: "ok"; credential: ValBuildCredential }
    | { status: "none" }
    | { status: "invalid"; message: string }
  > => {
    const session = getSessionToken(cookies);
    if (session.status === "ok") {
      return { status: "ok", credential: { bearer: session.token } };
    }
    if (options.mode === "fs") {
      const pat = await platform.readValLoginToken(options);
      if (pat !== null) {
        return { status: "ok", credential: { pat } };
      }
      return { status: "none" };
    }
    return session;
  };

  /** The editor's Val Build token, from inside their session cookie. */
  const getSessionToken = (
    cookies: Partial<Record<typeof VAL_SESSION_COOKIE, string>>,
  ):
    | { status: "ok"; token: string }
    | { status: "none" }
    | { status: "invalid"; message: string } => {
    const cookie = cookies[VAL_SESSION_COOKIE];
    if (typeof cookie !== "string" || !options.valSecret) {
      return { status: "none" };
    }
    const verified = verifyJwt(cookie, options.valSecret);
    if (!verified.success) {
      return {
        status: "invalid",
        message: sessionErrorMessage(verified.reason),
      };
    }
    const payload = IntegratedServerJwtPayload.safeParse(verified.data);
    if (!payload.success) {
      return {
        status: "invalid",
        message: "Session invalid. You will need to login again.",
      };
    }
    return { status: "ok", token: payload.data.token };
  };

  const getAuth = (
    cookies: Partial<Record<"val_session", string>>,
  ): SessionAuth =>
    /*
     * `requiresAuth`, not `patchesAreLocal`: the anonymous success this can
     * answer is right for fs mode, a developer's own machine with no
     * credential to require. A local patch store is about publishing, not
     * about who may write, and memory mode is local AND deployed. The same
     * rule the draft readers ask (`ValRuntime.authorize`).
     */
    sessionAuth(cookies[VAL_SESSION_COOKIE], {
      valSecret: options.valSecret,
      requiresAuth: serverOps.requiresAuth,
      verifyJwt,
    });

  /**
   * The session check and the binding every `/external/*` request needs.
   * Session-checked like `/json`: a store read is a draft read, and a
   * visitor's page never asks for one over HTTP.
   */
  const externalRequest = (
    cookies: Partial<Record<"val_session", string>>,
    path: string,
  ):
    | { binding: ExternalBinding; opts: ExternalCallOpts }
    | { response: { status: 401 | 404; json: { message: string } } } => {
    const auth = getAuth(cookies);
    if (auth.error) {
      return { response: { status: 401, json: { message: auth.error } } };
    }
    if (isHttpOps(serverOps) && !("id" in auth && auth.id !== null)) {
      return { response: { status: 401, json: { message: "Unauthorized" } } };
    }
    const binding = serverOps.externalBinding(path as ModuleFilePath);
    if (binding === null) {
      return {
        response: {
          status: 404,
          json: {
            message: `'${path}' is not an external record with an adapter.`,
          },
        },
      };
    }
    return {
      binding,
      opts: externalOptsOf(auth),
    };
  };

  /** Who an adapter is called for. */
  const externalOptsOf = (
    auth: ReturnType<typeof getAuth>,
  ): ExternalCallOpts =>
    "id" in auth && typeof auth.id === "string"
      ? { author: { id: auth.id } }
      : {};

  /**
   * An adapter that could not answer, in the editor's terms: it is the app's
   * own store, so neither Val's outage nor the editor's mistake. Whether
   * Try again is offered is the adapter's call (`retryable`); the store's own
   * words go under details.
   */
  const externalError = (
    binding: ExternalBinding,
    what: "list" | "read" | "count" | "search",
    issue: ExternalIssue,
  ) => {
    const verb =
      what === "list"
        ? "list the entries of"
        : what === "read"
          ? "read entries of"
          : what === "count"
            ? "count the entries of"
            : "search";
    return {
      status: 502 as const,
      json: {
        message: `Could not ${verb} '${binding.label}': the app's store for it did not answer.`,
        retryable: issue.retryable === true,
        details: issue.message,
      },
    };
  };

  const authorize = async (redirectTo: string) => {
    const token = crypto.randomUUID();
    const redirectUrl = new URL(redirectTo);
    const appAuthorizeUrl = getAuthorizeUrl(
      `${redirectUrl.origin}${options.route}`,
      token,
    );
    // Draft mode is NOT turned on here: nobody has signed in yet, and this
    // is reachable by anyone. `/callback` turns it on, once they have.
    return {
      cookies: {
        [VAL_ENABLE_COOKIE_NAME]: ENABLE_COOKIE_VALUE,
        [VAL_STATE_COOKIE]: {
          value: createStateCookie({
            redirect_to: redirectTo,
            token,
          }),
          options: {
            httpOnly: true,
            sameSite: "lax",
            expires: new Date(Date.now() + 1000 * 60 * 60), // 1 hour
          },
        },
      } as const,
      status: 302 as const,
      redirectTo: appAuthorizeUrl,
    };
  };

  let remoteFileAuth: RemoteFileAuth | null = null;
  /**
   * The credential for remote-file work, memoised for the life of the server.
   *
   * The rule itself is `resolveRemoteFileAuth` in `valServerConfig`, shared with
   * the MCP image tool — what is left here is the memoisation and the shape the
   * api routes answer in. Memoised because in fs mode it reads a file off disk,
   * and every remote image in a gallery would otherwise read it again.
   */
  const getRemoteFileAuth = async (): Promise<
    | {
        status: 200;
        json: { remoteFileAuth: RemoteFileAuth };
      }
    | {
        status: 400;
        json: {
          errorCode: "project-not-configured" | "pat-error" | "api-key-missing";
          message: string;
        };
      }
  > => {
    if (remoteFileAuth) {
      return { status: 200, json: { remoteFileAuth } };
    }
    const resolved = await platform.resolveRemoteFileAuth(options);
    if (resolved.status === "error") {
      return {
        status: 400,
        json: { errorCode: resolved.errorCode, message: resolved.message },
      };
    }
    remoteFileAuth = resolved.auth;
    return { status: 200, json: { remoteFileAuth } };
  };

  /**
   * Hand one publish-API write to content and carry the answer back, as
   * `carriedPublishAnswer` says.
   */
  const proxyPublishApi = async (
    path: string | undefined,
    body?: string,
  ): Promise<{
    status: number;
    json: unknown;
    headers?: Record<string, string>;
  }> =>
    carriedPublishAnswer(
      await serverOps.publishApi(path ?? "", {
        method: "POST",
        ...(body === undefined ? {} : { body }),
      }),
    );

  /**
   * A publish-API READ, carried BY VERSION when content names its answer
   * (`/project-source`): the browser's `If-None-Match` goes to content, and
   * content's `ETag` comes back -- with its 304 and no body -- so the
   * Studio's code tools can ask on every call and be sent the site's whole
   * source only when it changed.
   */
  const readPublishApi = async (
    path: string | undefined,
    ifNoneMatch: string | undefined,
  ): Promise<
    | { status: number; json: unknown; headers?: Record<string, string> }
    | { status: 304; headers?: Record<string, string> }
  > => {
    const answer = await serverOps.publishApi(path ?? "", {
      method: "GET",
      ...(ifNoneMatch === undefined ? {} : { ifNoneMatch }),
    });
    if (answer.status === 304) {
      const headers = versionHeaders(answer.etag);
      return { status: 304, ...(headers !== undefined ? { headers } : {}) };
    }
    return carriedPublishAnswer(answer);
  };

  /** The person a session names, or `null` for an anonymous one. */
  const profileOf = (auth: ReturnType<typeof getAuth>): string | null =>
    "id" in auth && auth.id ? auth.id : null;

  /** One proposals-API call, carried as `proxyPublishApi` carries one. */
  const proxyProposalsApi = async (
    path: string | undefined,
    method: "GET" | "POST" | "PATCH",
    profileId: string | null,
    body?: string,
  ): Promise<{ status: number; json: unknown }> => {
    const answer = await serverOps.proposalsApi(
      path ?? "",
      { method, ...(body === undefined ? {} : { body }) },
      profileId,
    );
    try {
      return { status: answer.status, json: JSON.parse(answer.body) };
    } catch {
      return {
        status: answer.status,
        json: {
          message:
            answer.body.trim() === ""
              ? `The proposals API answered ${answer.status} with no body.`
              : `The proposals API answered ${answer.status}: ${answer.body.slice(0, 300)}`,
        },
      };
    }
  };

  /** Why this deployment cannot prepare a publish job, or `null`. */
  const publishJobRefusal = async (): Promise<string | null> => {
    // A fresh isolate's server has heard nothing yet: ask, rather than refuse.
    if (isHttpOps(serverOps)) {
      await serverOps.learnProjectExpectation();
    }
    if (
      !isHttpOps(serverOps) ||
      !serverOps.publishesAsJobs() ||
      (serverOps.sourceMode() === "managed" && !serverOps.embedsSource())
    ) {
      return NO_PUBLISH_JOB;
    }
    return serverOps.publishRefusal()?.message ?? null;
  };

  /** The label of an external record one of these patches changes, or `null`. */
  const externalAmong = async (
    patchIds: readonly PatchId[],
  ): Promise<string | null> => {
    if (serverOps.external === null) return null;
    const among = new Set(patchIds);
    const chain = await serverOps.fetchPatches({ excludePatchOps: true });
    for (const patch of chain.patches) {
      if (!among.has(patch.patchId)) continue;
      const binding = serverOps.externalBinding(patch.path);
      if (binding !== null) return binding.label;
    }
    return null;
  };

  /**
   * `/save`: the patches named (every pending one when `patchIds` is not
   * given) applied and committed -- to the working tree in fs mode, to the
   * site or to the proposal this address serves in http mode.
   *
   * A function rather than the route's own body because the proposals proxy
   * saves too: turning code mode on, and before each code write in code mode
   * (`saveBeforeCode`), so content and code are never in two places when
   * code changes (`docs/plans/one-content-model.md`, "Code mode").
   */
  const saveChanges = async (
    auth: SessionAuth,
    body: {
      patchIds?: PatchId[] | undefined;
      message?: string | undefined;
      expectedHeadCommitSha?: string | undefined;
    },
  ): Promise<SaveAnswer> => {
    if (auth.error) {
      return {
        status: 401,
        json: {
          message: auth.error,
        },
      };
    }
    const PostSaveBody = z.object({
      // Absent: every pending patch (the proposals proxy's saves).
      patchIds: z
        .array(
          z.string().refine(
            (id): id is PatchId => true, // TODO:
          ),
        )
        .optional(),
    });
    const bodyRes = PostSaveBody.safeParse(body);
    if (!bodyRes.success) {
      return {
        status: 400,
        json: {
          message: "Invalid body: " + fromError(bodyRes.error).toString(),
          details: bodyRes.error.issues,
        },
      };
    }
    const { patchIds } = bodyRes.data;
    const requested = await serverOps.fetchPatches({
      patchIds,
      excludePatchOps: false,
    });
    /*
     * Can this deployment publish this project AT ALL?
     *
     * After the fetch above, deliberately: that call is what tells the
     * data layer what the project expects, and asking before it would be
     * asking a question nothing has answered yet. It is still before
     * anything is written, which is the part that matters.
     *
     * The Studio already knows -- `/stat` carries the same refusal, so the
     * action is disabled with the reason shown. This is the second half of
     * that: a stat can be stale by a poll, and nothing may reach `prepare`
     * on a project it cannot mirror.
     */
    const refusal = serverOps.publishRefusal();
    if (refusal) {
      return {
        status: 409,
        json: {
          message: refusal.message,
          publishRefusal: refusal,
        },
      };
    }
    /*
     * The edits to external records are not part of the commit: their entries
     * are in the app's own store. See `externalPublish.ts` for the order.
     */
    const external = await planExternalPublish(
      serverOps,
      requested.patches,
      externalOptsOf(auth),
    );
    /*
     * Locally, a change to a store that cannot be published stays pending and
     * the rest is saved: a database that is down must not stop every other
     * edit from reaching its file. Everywhere else a publish is one thing.
     */
    const { failures } = external.plan;
    const [cannot] = failures;
    if (cannot !== undefined && !serverOps.patchesAreLocal) {
      return { status: 400, json: { message: cannot.message, details: [] } };
    }
    const patches = { ...requested, patches: external.content };
    /*
     * Exactly the patches this request consumes, and the ONLY ones it may
     * delete afterwards.
     *
     * Taken from what was fetched rather than from what was asked for, and
     * held across everything below, because the store keeps accepting writes
     * while this runs. A change typed during a save is not in this list, is
     * not applied, and must still be here when the save finishes — that is
     * the whole contract, and `deleteAllPatches` broke it by removing the
     * store wholesale.
     */
    const consumed = patches.patches.map((patch) => patch.patchId);
    /*
     * Has somebody else published since this was decided?
     *
     * The client names the newest commit it knew about; anything newer here
     * means the review screen it acted on described a world that has moved.
     * The answer is "look again" rather than "your commit was rejected".
     *
     * Git's own not-fast-forward guard cannot see this: the chain is
     * fetched and committed fresh at this point, so the parent commit sent
     * is always the server's current one.
     *
     * Checked HERE, before `analyzePatches` and `prepare`, rather than just
     * before the commit: a publish that is going to be refused should not
     * first pay to apply every patch in it. And compared against the
     * commits `fetchPatches` just returned — `applicable/patches` filters
     * its PATCHES by the requested ids and never its commits, so the second
     * whole-chain fetch this used to make asked for a list it already had.
     *
     * Only when the client sends a head. One that does not publishes
     * exactly as it did before, and this cannot start refusing publishes for
     * a field it never sets.
     */
    if (isHttpOps(serverOps)) {
      const expectedHead = body.expectedHeadCommitSha;
      if (expectedHead !== undefined) {
        const serverHead = newestCommitSha(patches.commits);
        if (serverHead !== null && serverHead !== expectedHead) {
          return {
            status: 409,
            json: {
              message:
                "Someone else published while you were reviewing. Nothing was published — open Review again to see what changed.",
              headMoved: true,
            },
          };
        }
      }
    }
    const analysis = serverOps.analyzePatches(
      patches.patches,
      patches.commits,
      commit,
    );
    let preparedCommit = await serverOps.prepare({
      ...analysis,
      ...patches,
    });
    /*
     * In `fs` mode a change that cannot be applied is removed rather than
     * blocking the save.
     *
     * Refusing the whole commit is right for a git commit — it is one
     * atomic thing, and the content api owns its own patches. It is wrong
     * for auto-save: the editor keeps typing, every save fails on the same
     * patch, and nothing is ever written again. So the failing change and
     * the rest of its module's chain go, the rest is written, and the person
     * editing is told what was thrown away.
     */
    let removed: DroppedPatch[] = [];
    if (preparedCommit.hasErrors && serverOps.patchesAreLocal) {
      removed = computePatchesToDrop(preparedCommit);
      /*
       * Nothing to drop means nothing a second `prepare` could do better.
       *
       * `hasErrors` covers failures no patch is to blame for — a binary file
       * that could not be written, a module that could not be formatted, a
       * `.val.ts` that could not be read at all. Re-preparing every module
       * with an unchanged patch set would fail identically, and logging
       * "removed unpublished changes []" on the way would say something
       * untrue. It falls through to the 400 instead, which is the honest
       * answer: this save did not happen and the changes are still here.
       */
      if (removed.length > 0) {
        const doomed = new Set(removed.map((entry) => entry.patchId));
        const survivors = patches.patches.filter(
          (patch) => !doomed.has(patch.patchId),
        );
        const survivingPatches = { ...patches, patches: survivors };
        // One retry is enough: what is left of each module is the prefix
        // that already applied, and `prepare` walks modules independently,
        // so nothing new can fail.
        preparedCommit = await serverOps.prepare({
          ...serverOps.analyzePatches(survivors, patches.commits, commit),
          ...survivingPatches,
        });
        Internal.log.error(
          "removed unpublished changes that could not be applied",
          removed,
        );
      }
    }
    if (preparedCommit.hasErrors) {
      /*
       * The content service explained the failure for a person -- the
       * repository could not be read at all, say, so no change can be
       * published until someone fixes it. Said as that, with the way there,
       * rather than as a list of files that "could not be found": the files
       * are fine, and the person reading this can do nothing about any of
       * them.
       */
      const problem = firstProblem(preparedCommit.sourceFilePatchErrors);
      if (problem !== null) {
        Internal.log.error("Cannot publish:", problem.message);
        return {
          status: 400,
          json: { message: problem.message, problem },
        };
      }
      Internal.log.error(
        "Failed to create commit",
        JSON.stringify(
          {
            sourceFilePatchErrors: preparedCommit.sourceFilePatchErrors,
            binaryFilePatchErrors: preparedCommit.binaryFilePatchErrors,
          },
          null,
          2,
        ),
      );
      return {
        status: 400,
        json: {
          message: "Failed to create commit",
          details: {
            sourceFilePatchErrors: Object.fromEntries(
              Object.entries(preparedCommit.sourceFilePatchErrors).map(
                ([key, errors]) => [
                  key,
                  errors.map((e) => ({
                    message: formatPatchSourceError(e),
                  })),
                ],
              ),
            ),
            binaryFilePatchErrors: preparedCommit.binaryFilePatchErrors,
            // Attributed to the patch that caused it, so the studio can
            // name the offending change and offer to remove it instead of
            // leaving the editor with "Failed to publish changes".
            unappliablePatches: preparedCommit.unappliablePatches,
          },
        },
      };
    }
    const content = { ...analysis, ...patches };
    const referenced = await external.plan.stillReferenced(content);
    if (referenced.length > 0 && !serverOps.patchesAreLocal) {
      return {
        status: 400,
        json: {
          message: `${referenced[0].message} Nothing was published.`,
          details: [],
        },
      };
    }
    // Local: what is saved is what runs, so nothing waits for a deploy.
    const waiting = serverOps.patchesAreLocal
      ? referenced
      : await external.plan.waitForDeploy();
    // Step 1 of 3. The commit is step 2, and the removals step 3.
    const written = await external.plan.write(!serverOps.patchesAreLocal);
    const stored = written.step;
    const unwritten = [...failures, ...written.failures];
    const stops = serverOps.patchesAreLocal
      ? // Except what the rest needs: it would point at an entry nobody has.
        await external.plan.neededBy(content, unwritten)
      : unwritten[0];
    if (stops) {
      return { status: 500, json: { message: stops.message } };
    }
    /** For a failure from here on: the store was written, and says so. */
    const live = alreadyLive(stored.published.length > 0);
    /** What the answer says of the external records, once they are done. */
    const storedAnswer = (removed: ExternalStep) => {
      const published = [...stored.published, ...removed.published];
      const kept = [
        ...unwritten.map(({ patchIds, message }) => ({ patchIds, message })),
        ...waiting,
        ...stored.kept,
        ...removed.kept,
      ];
      return {
        ...(published.length > 0 ? { externalPublished: published } : {}),
        ...(kept.length > 0 ? { kept } : {}),
      };
    };
    if (serverOps.patchesAreLocal) {
      /*
       * Writing the files is the one step that is not shared.
       *
       * Everything around it is: applying the patches, telling the ops the
       * sources moved, handing the result to the host, dropping the patches
       * this request consumed. Only the destination differs -- `fs` mode has
       * a working tree to write into and remote binaries to push, and a host
       * that holds its own source has neither. So this branch is on the
       * store that CAN write files rather than on "is this local", which is
       * what the rest of the flow asks.
       */
      /*
       * Remote binary files, which publish separately from the source.
       *
       * Val uploads a remote file at PUBLISH rather than when it is added:
       * until then the bytes are a pending change like any other. So a
       * local store has to push them before the source that references them
       * goes live, or the new build ships a URL that 404s. `ValOpsFS` does
       * this inside `saveOrUploadFiles`, alongside writing its working
       * tree; a store with no working tree does only the push.
       */
      if (isMemoryOps(serverOps)) {
        /*
         * A commit with no files uploads nothing and needs no credentials;
         * see `commitCarriesRemoteFiles`. One with a LOCAL file still goes
         * through `uploadRemoteFiles` where the project is remote, because
         * that is where a local file is refused rather than dropped.
         */
        const isRemoteRequired =
          commitCarriesRemoteFiles(preparedCommit) ||
          (commitCarriesFiles(preparedCommit) &&
            getIsRemoteRequired(await serverOps.getSchemas()));
        if (isRemoteRequired) {
          const authRes = await getRemoteFileAuth();
          if (authRes.status !== 200) {
            return authRes;
          }
          const uploadRes = await serverOps.uploadRemoteFiles(
            preparedCommit,
            authRes.json.remoteFileAuth,
          );
          if (Object.keys(uploadRes.errors).length > 0) {
            Internal.log.error(
              "Failed to upload remote files",
              uploadRes.errors,
            );
            return {
              status: 400,
              json: {
                message: "Failed to save files" + live,
                details: Object.entries(uploadRes.errors).map(
                  ([ref, error]) => ({
                    message: `Got error: ${error.message} in ${ref}`,
                  }),
                ),
              },
            };
          }
        }
      }
      if (isFsOps(serverOps)) {
        // Credentials when THIS save uploads a remote file, not whenever
        // the project has a remote schema. See `commitCarriesRemoteFiles`.
        const isRemoteRequired = commitCarriesRemoteFiles(preparedCommit);
        let mode: "skip-remote" | "upload-remote";
        let remoteFileAuthRes:
          | undefined
          | Awaited<ReturnType<typeof getRemoteFileAuth>>;
        if (isRemoteRequired) {
          mode = "upload-remote";
          remoteFileAuthRes = await getRemoteFileAuth();
        } else {
          mode = "skip-remote";
        }
        if (remoteFileAuthRes && remoteFileAuthRes.status !== 200) {
          return remoteFileAuthRes;
        }
        const remoteFileAuth = remoteFileAuthRes?.json?.remoteFileAuth;
        const saveRes = await serverOps.saveOrUploadFiles(
          preparedCommit,
          mode,
          remoteFileAuth,
        );
        if (Object.keys(saveRes.errors).length > 0) {
          Internal.log.error("Failed to save files", saveRes.errors);
          return {
            status: 400,
            json: {
              message: "Failed to save files" + live,
              details: Object.entries(saveRes.errors).map(([key, error]) => {
                return {
                  message: `Got error: ${error} in ${key}`,
                };
              }),
            },
          };
        }
      }
      /*
       * The host's destination, after the store's own.
       *
       * Ordered this way so a store that writes has already succeeded by
       * the time the host is told: `commitPrepared` throwing fails the save,
       * and a host that publishes what it was handed should not be handed
       * files the store could not write.
       */
      if (options.commitPrepared && patches.patches.length > 0) {
        await options.commitPrepared({
          patchedSourceFiles: preparedCommit.patchedSourceFiles,
        });
      }
      /*
       * The files on disk are the committed content now, so say so here too.
       *
       * Nothing else will: the sources are memoised per `ValOps` instance
       * and are re-read by awaiting each module's `def`, which is the app's
       * own `import()` — that resolves from the module registry, not from
       * the file this save just rewrote. So until the host rebuilds its
       * module graph, every read of committed content answers with what was
       * there before the save. A page rendering draft content sees exactly
       * that once the patches below are gone: `getJsonEntry` resolves the
       * committed entry and has no patches left to replay over it.
       *
       * Before `deletePatches`, because it needs the patches it is adopting
       * the result of. See `ValOps.promoteCommittedSources` for why the SHAs
       * move with them.
       */
      await serverOps.adoptCommittedSources(
        { ...analysis, ...patches },
        preparedCommit,
      );
      /*
       * Only what this request consumed.
       *
       * This used to be `deleteAllPatches()`, which renamed the whole store
       * aside and deleted it. Anything typed while the save was in flight
       * went with it — never applied, and indistinguishable on the client
       * from having been published, because both look like "the patch is
       * gone and the base moved". A visible edit that exists nowhere on
       * disk, with nothing reporting a problem.
       */
      const deleteRes = await serverOps.deletePatches(consumed);
      if ("error" in deleteRes && deleteRes.error !== undefined) {
        Internal.log.error(
          `got an error while cleaning up patches after publish: ${deleteRes.error.message}`,
        );
      } else if ("errors" in deleteRes && deleteRes.errors !== undefined) {
        // Per patch, and not fatal: the files are written, so the save
        // succeeded. A patch left behind is announced again on the next
        // stat, applies to a base that already contains it, and is removed
        // then.
        Internal.log.error(
          "could not clean up some patches after publish",
          deleteRes.errors,
        );
      }
      return {
        status: 200,
        json: {
          ...(removed.length > 0 ? { removed } : {}),
          ...storedAnswer(await external.plan.remove()),
        },
      };
    } else if (isHttpOps(serverOps)) {
      if (auth.error === undefined && auth.id) {
        if (patches.patches.length === 0 && external.plan.any) {
          // Nothing of the project's own: no commit.
          const removedNow = await external.plan.remove();
          const headVersion = removedNow.headVersion ?? stored.headVersion;
          return {
            status: 200,
            json: {
              ...storedAnswer(removedNow),
              ...(headVersion !== undefined ? { headVersion } : {}),
            },
          };
        }
        const message =
          body.message ||
          "Val CMS update (" +
            Object.keys(analysis.patchesByModule).length +
            " files changed)";
        /*
         * Before the commit, because after it the files are no longer the
         * patch's to read. See `binaryFiles` on the route.
         */
        const managedBranch =
          serverOps.sourceMode() === "managed"
            ? serverOps.projectBranch()
            : null;
        const committedBinaries =
          serverOps.sourceMode() === "managed"
            ? await readCommittedBinaryFiles(
                serverOps,
                preparedCommit.patchedBinaryFilesDescriptors,
                platform.bytesToBase64,
              )
            : null;
        const commitToGit = () =>
          serverOps.commit(
            preparedCommit,
            message,
            auth.id as AuthorId,
            FILES_DIRECTORY,
            undefined,
          );
        /*
         * A host may publish somewhere other than the repository.
         *
         * See `publishOverride`. It is handed `commitToGit` rather than
         * having it skipped, so it can replace the commit or add to it --
         * and it is the host, not this route, that knows which.
         */
        const commitRes = options.publishOverride
          ? await options.publishOverride({
              patchedSourceFiles: preparedCommit.patchedSourceFiles,
              preparedCommit,
              message,
              authorId: auth.id as AuthorId,
              commitToGit,
            })
          : await commitToGit();
        if (commitRes.error) {
          Internal.log.error("Failed to commit", commitRes.error);
          if ("isNotFastForward" in commitRes && commitRes.isNotFastForward) {
            return {
              status: 409,
              json: {
                isNotFastForward: true,
                message:
                  "Cannot commit: this is not the latest version of this branch" +
                  live,
              },
            };
          }
          return {
            status: 400,
            json: {
              message: commitRes.error.message + live,
              details: [],
            },
          };
        }
        // TODO: serverOps.markApplied(patchIds);
        const removedNow = await external.plan.remove();
        // The newest: the commit moved the chain, and then so did these.
        const headVersion =
          removedNow.headVersion ?? commitRes.headVersion ?? stored.headVersion;
        /*
         * The new head, back to the client that made it.
         *
         * Nothing else tells it in time: `headCommitSha` moves on a `/stat`
         * response, so until the next poll the client still believes the
         * pre-publish head — and its next publish sent that as
         * `expectedHeadCommitSha`, hit the check above against the commit it
         * had itself just made, and was told somebody else had published.
         */
        return {
          status: 200,
          json: {
            commitSha: commitRes.commit,
            /*
             * For the Studio to BUILD, when it is the deployer. See
             * `sourceFiles` on the route: the build must contain the text
             * this commit wrote, and only this handler has it.
             */
            ...(serverOps.sourceMode() === "managed"
              ? { sourceFiles: preparedCommit.patchedSourceFiles }
              : {}),
            ...(managedBranch !== null ? { branch: managedBranch } : {}),
            ...storedAnswer(removedNow),
            ...(headVersion !== undefined ? { headVersion } : {}),
            ...(committedBinaries !== null
              ? {
                  binaryFiles: committedBinaries.files,
                  ...(committedBinaries.unread.length > 0
                    ? { binaryFilesUnread: committedBinaries.unread }
                    : {}),
                }
              : {}),
          },
        };
      }
      return {
        status: 401,
        json: {
          message: "Unauthorized",
        },
      };
    } else {
      throw new Error("Invalid server ops");
    }
  };

  /**
   * Code mode, at a proposal's own address (`docs/plans/one-content-model.md`,
   * "Code mode"): content and code are never in two places when code
   * changes. Turning code mode on saves every pending change first, and so
   * does each code write while it is on (`POST /<name>/files`, the
   * assistant's `write_files`, `format_files` and `lint`'s fixes) -- here, in
   * the server's write path, so every writer gets it. A write while code mode
   * is off is refused, naming who turned it off. A save here commits invalid
   * content too: a proposal is not the site, and its errors stay shown.
   * Building on somebody's push to the proposal's branch (`take-push`) saves
   * first too, whether code mode is on or not.
   *
   * `null`: go on and hand the call to content. Anything else is the answer.
   */
  const beforeProposalCodeWrite = async (
    auth: SessionAuth,
    path: string,
    body: unknown,
    profileId: string | null,
  ): Promise<{ status: number; json: unknown } | null> => {
    const write = /^\/([0-9a-f]{20})\/(code-mode|files|take-push)$/.exec(path);
    if (write === null) return null;
    const [, name, kind] = write;
    // Only the proposal's own address holds its pending changes.
    if (serverOps.currentProposal()?.name !== name) return null;
    /*
     * Build on their push (valbuild/home's take-push contract): their files
     * come in where the proposal did not change them, and the proposal's
     * version is kept where it did -- so "the proposal's version" has to be
     * everything the person sees, saved first. Code mode or not: their push
     * is a developer's code, not the assistant's.
     */
    if (kind === "take-push") {
      const saved = await saveBeforeCode(
        auth,
        "Saved before their push was brought in",
      );
      return saved === null
        ? null
        : {
            status: saved.status,
            json: {
              message: `Their push was not brought in, because the changes waiting to be saved could not be saved first: ${saved.message}`,
              details: { code: "save-failed" },
            },
          };
    }
    if (kind === "code-mode") {
      const turning = z.object({ on: z.literal(true) }).safeParse(body);
      if (!turning.success) return null;
      const saved = await saveBeforeCode(
        auth,
        "Saved before code mode was turned on",
      );
      return saved === null
        ? null
        : {
            status: saved.status,
            json: {
              message: `Code mode was not turned on, because the changes waiting to be saved could not be saved first: ${saved.message}`,
              details: { code: "save-failed" },
            },
          };
    }
    const read = await proxyProposalsApi(`/${name}`, "GET", profileId);
    if (read.status !== 200) return read;
    const mode = ProposalCodeModeRead.safeParse(read.json);
    /*
     * Content that keeps no code mode (older than code mode) has no switch
     * to turn: the write goes on, saved first all the same.
     */
    const codeMode = mode.success ? mode.data.proposal.codeMode : undefined;
    if (codeMode !== undefined && !codeMode.on) {
      return {
        status: 409,
        json: {
          // Who and when go in `details`: names are the Studio's to read.
          message:
            "Code mode is off in this proposal, so its code is not changed. Turn it on with the </> beside the proposal's name.",
          details: {
            code: "code-mode-off",
            changedBy: codeMode.changedBy,
            changedAt: codeMode.changedAt,
          },
        },
      };
    }
    const saved = await saveBeforeCodeOutcome(
      auth,
      "Saved before the code was changed",
    );
    if ("saved" in saved) {
      const savedFirst = saved.saved;
      const staged = await proxyProposalsApi(
        path,
        "POST",
        profileId,
        JSON.stringify(body ?? {}),
      );
      /*
       * `savedFirst` goes with content's answer: the tab that staged holds
       * the proposal's files (`projectSnapshot.ts` in `@valbuild/ui`), and a
       * save made here wrote `.val.ts` files it did not write itself.
       */
      return staged.status === 200 && isJsonObject(staged.json)
        ? { status: 200, json: { ...staged.json, savedFirst } }
        : staged;
    }
    return {
      status: saved.status,
      json: {
        message: `The code was not changed, because the changes waiting to be saved could not be saved first: ${saved.message}`,
        details: { code: "save-failed" },
      },
    };
  };

  /**
   * Save every pending change at this proposal's address, as `/save` does:
   * `null` when there was nothing to save or it was saved, otherwise why not.
   */
  const saveBeforeCode = async (
    auth: SessionAuth,
    message: string,
  ): Promise<{ status: number; message: string } | null> => {
    const outcome = await saveBeforeCodeOutcome(auth, message);
    return "saved" in outcome ? null : outcome;
  };

  /**
   * {@link saveBeforeCode}, saying whether anything was saved: `saved: false`
   * when nothing was pending. What a staging's answer tells the tab
   * (`savedFirst`), which holds the proposal's files and has to know whether
   * a save changed a `.val.ts` under them.
   */
  const saveBeforeCodeOutcome = async (
    auth: SessionAuth,
    message: string,
  ): Promise<{ saved: boolean } | { status: number; message: string }> => {
    const chain = await serverOps.fetchPatches({ excludePatchOps: true });
    if (chain.error) {
      return { status: 502, message: chain.error.message };
    }
    const pending = chain.patches
      .filter((patch) => patch.appliedAt === null)
      .map((patch) => patch.patchId);
    if (pending.length === 0) return { saved: false };
    const saved = await saveChanges(auth, { patchIds: pending, message });
    if (saved.status === 200) return { saved: true };
    const said =
      "message" in saved.json && typeof saved.json.message === "string"
        ? saved.json.message
        : `the save answered ${saved.status}`;
    /*
     * Why, in the words of each module that could not be saved: "Failed to
     * create commit" alone tells the assistant nothing it can act on, and a
     * module held until the proposal is built says what to do (build).
     */
    const why = sourceFilePatchErrorsOf(saved.json);
    return {
      status: saved.status === 401 ? 401 : 409,
      message: why.length > 0 ? `${said}: ${why.join("; ")}` : said,
    };
  };

  /**
   * What `GET /manifest` answers, and what `/stat` carries when the Studio
   * says which manifest it holds: ONE function, so the two cannot disagree
   * about a delta. `held` is the ETag the client holds and `since` the `seq`
   * it was answered at; a delta is relative to exactly that one.
   */
  const manifestAnswer = async (
    held: string | undefined,
    since: number | undefined,
  ): Promise<
    | { type: "error"; unauthorized: boolean; message: string }
    | { type: "unchanged"; tag: string; seq: number }
    | { type: "manifest"; tag: string; json: ManifestJsonT }
  > => {
    // Through the head: "has the chain moved?" is its cheap `seq`
    // (`ValOps.chainSeq`), and the chain is read only when it moved --
    // in http mode one small read of the content service, not the
    // whole chain on every poll of every Studio. The NEWEST build's
    // head where the store keeps one chain for every build (fs,
    // memory): a previous build still answering would name its own,
    // older bases (S26, `ValOps.newestOps`).
    const ops = serverOps.newestOps();
    const synced = await ops.head.sync();
    if ("error" in synced) {
      return {
        type: "error",
        unauthorized: synced.error.unauthorized === true,
        message: synced.error.message,
      };
    }
    const { project, versions: modules } = synced.ok;
    /*
     * A previous build still answering in http mode (S26): its versions
     * are right for its own bases, and the site serves another build's.
     * Said, so a Studio does not move to them; it asks again, and is
     * answered by the live build soon.
     */
    const superseded = synced.ok.fetched.superseded === true;
    /*
     * Where this build's code is, for a Studio opened on another build
     * (phase 9): it imports it and reloads in place. The answering
     * build's, not the newest's: in http mode a previous build says it
     * is superseded and its manifest is not adopted at all, and in fs
     * and memory mode there is no entry -- HMR brings the code.
     */
    const registry = serverOps.buildRegistry();
    const tag = await ops.manifestTag(project);
    if (held === tag) {
      return { type: "unchanged", tag, seq: project.seq };
    }
    ops.rememberManifest(tag, project, modules);
    const extra = {
      ...(superseded ? { superseded } : {}),
      ...(registry !== null ? { registry } : {}),
    };
    /*
     * "Since seq N": the modules that moved since the manifest the
     * client holds -- the one its ETag names, answered at N -- when this
     * instance answered it. Otherwise whole, which is always correct.
     */
    if (
      held !== undefined &&
      since !== undefined &&
      Number.isSafeInteger(since)
    ) {
      const moved = ops.manifestSince(held, since, project, modules);
      if (moved !== null) {
        return {
          type: "manifest",
          tag,
          json: { project, modules: moved, tag, since, ...extra },
        };
      }
    }
    return {
      type: "manifest",
      tag,
      json: { project, modules, tag, ...extra },
    };
  };

  /**
   * {@link manifestAnswer} as `/stat` carries it (`StatManifest`), for a stat
   * answered at `seq`.
   *
   * Not read at all while `seq` is the one the held manifest was answered at:
   * a Studio reads a manifest only for a stat whose `seq` moved, and reading
   * it is a request to the content service in http mode -- on every poll of
   * every Studio, for an answer nobody reads. `unchanged` then hands the held
   * one back, so the next request names it again.
   */
  const statManifestOf = async (
    held: { tag: string; seq: number } | null,
    seq: number,
  ): Promise<StatManifestT | undefined> => {
    if (held !== null && held.seq === seq) {
      return { unchanged: true, tag: held.tag, seq: held.seq };
    }
    const answer = await manifestAnswer(held?.tag, held?.seq);
    if (answer.type === "error") {
      return undefined;
    }
    if (answer.type === "unchanged") {
      return { unchanged: true, tag: answer.tag, seq: answer.seq };
    }
    return held !== null && answer.json.since !== undefined
      ? { ...answer.json, sinceTag: held.tag }
      : answer.json;
  };

  /**
   * What the Studio's full check reads: base plus the patches the caller is
   * showing, as `/sources/~` resolves an explicit `patch_id` list -- including
   * `draftOverlay`, so a module changed by a publish after this build is
   * checked as the caller sees it, not as this build has it.
   */
  const studioCheckInput = async (
    cookies: Parameters<typeof getAuth>[0],
    moduleFilePath: ModuleFilePath,
    patchIds: PatchId[] | undefined,
  ): Promise<
    | { status: "ok"; input: StudioCheckInput }
    | { status: 401 | 500; json: { message: string } }
  > => {
    const auth = getAuth(cookies);
    if (auth.error) {
      return { status: 401, json: { message: auth.error } };
    }
    if (isHttpOps(serverOps) && !("id" in auth)) {
      return { status: 401, json: { message: "Unauthorized" } };
    }
    const moduleErrors = await serverOps.getModuleErrors();
    if (moduleErrors?.length > 0) {
      return {
        status: 500,
        json: {
          message:
            "Val could not load this project's modules, so nothing can be checked. Check val.modules.",
        },
      };
    }
    // An EXPLICITLY empty list is base, never "everything": `fetchPatches`
    // reads an empty filter as no filter (see `/sources/~`).
    let patchOps: OrderedPatches =
      patchIds !== undefined && patchIds.length === 0
        ? { patches: [] }
        : await serverOps.fetchPatches({ patchIds, excludePatchOps: false });
    if ("error" in patchOps && patchOps.error) {
      return "unauthorized" in patchOps && patchOps.unauthorized
        ? { status: 401, json: { message: "Unauthorized" } }
        : {
            status: 500,
            json: {
              message:
                "The unpublished changes could not be read, so nothing was checked.",
            },
          };
    }
    patchOps = {
      ...patchOps,
      patches: draftOverlay(patchOps.patches, patchOps.commits),
    };
    const analysis = serverOps.analyzePatches(patchOps.patches);
    const { sources } = await serverOps.getSourcesWithPatchesApplied({
      ...analysis,
      ...patchOps,
    });
    return {
      status: "ok",
      input: {
        moduleFilePath,
        schemas: await serverOps.getSchemas(),
        sources,
        fileLastUpdatedByPatchId: analysis.fileLastUpdatedByPatchId,
        // The same chain `sources` was made from, for `.jsonValues()`
        // entries: not the newest, which a save since may have moved.
        chain: patchOps.patches,
        external: externalOptsOf(auth),
      },
    };
  };

  /**
   * A POST to the proposals API by a person already established -- the
   * Studio's session (`/proposals-api`), or an MCP caller's verified access
   * token (`valServerProposalsApi`) -- and the one place such a write is
   * made: in code mode it is saved first or refused
   * (`beforeProposalCodeWrite`), then carried to content.
   */
  const proposalsApiPost = async (
    auth: SessionAuth,
    path: string,
    body: unknown,
  ): Promise<{ status: number; json: unknown }> => {
    // Code mode: saved first, or refused. See `beforeProposalCodeWrite`.
    const before = await beforeProposalCodeWrite(
      auth,
      path,
      body,
      profileOf(auth),
    );
    if (before !== null) return before;
    return proxyProposalsApi(
      path,
      "POST",
      profileOf(auth),
      JSON.stringify(body ?? {}),
    );
  };

  /**
   * The proposals API for one established person: see
   * {@link ValServerProposalsApi}.
   */
  const proposalsApiAs = (profileId: AuthorId): ValServerProposalsApi => {
    const auth: SessionAuth = { id: profileId };
    return {
      get: (path) => proxyProposalsApi(path, "GET", profileId),
      post: (path, body) => proposalsApiPost(auth, path, body),
      patch: (path, body) =>
        proxyProposalsApi(path, "PATCH", profileId, JSON.stringify(body ?? {})),
    };
  };

  const routes: ServerOf<Api> = {
    ...createSketchpadRoutes({
      store: () => serverOps.sketchpads,
      getAuth,
      profileOf,
    }),
    "/draft/enable": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        const query = req.query;
        const redirectToRes = getRedirectUrl(
          query,
          options.valEnableRedirectUrl,
        );
        if (typeof redirectToRes !== "string") {
          return redirectToRes;
        }
        await callbacks.onEnable(true, enableOptionsFor(auth));
        return {
          status: 302,
          redirectTo: redirectToRes,
        };
      },
    },
    "/draft/disable": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        const query = req.query;
        const redirectToRes = getRedirectUrl(
          query,
          options.valDisableRedirectUrl,
        );
        if (typeof redirectToRes !== "string") {
          return redirectToRes;
        }
        await callbacks.onDisable(true);
        return {
          status: 302,
          redirectTo: redirectToRes,
        };
      },
    },
    /**
     * Content analytics beacons, outside the hosted platform.
     *
     * On a site Val hosts, the platform's loader answers this route before a
     * request reaches the app, and counts.
     *
     * A SELF-HOSTED site in http mode has the project's api key, and hands
     * each beacon on to Val's ingest, which counts it (`analyticsForward.ts`).
     * For that the site needs `VAL_API_KEY` and `VAL_PROJECT` (which http
     * mode needs anyway), the script started -- `VAL_ANALYTICS`, read by the
     * layout and passed to `<ValProvider analytics>` -- and analytics switched
     * on for the project in Val's admin. While it is off there, the ingest
     * answers 410, which is passed on, and the script stops.
     *
     * Everywhere else -- fs mode, memory mode -- nothing counts: this checks
     * the beacon and answers, so a site with analytics on does not fill its
     * visitors' consoles with 404s. In local dev it also logs a line per
     * beacon, which is how the showcase shows analytics working.
     */
    "/analytics": {
      POST: async (req) => {
        const parsed = AnalyticsBeacon.safeParse(req.body);
        if (!parsed.success) {
          const body = req.body;
          const version =
            typeof body === "object" && body !== null && "v" in body
              ? body.v
              : undefined;
          if (typeof version === "number" && version !== 1) {
            // A newer format than this server knows: not an error.
            return { status: 200, json: { counted: false } };
          }
          return {
            status: 400,
            json: { message: "Not a valid Val analytics beacon" },
          };
        }
        if (options.mode === "fs") {
          const beacon = parsed.data;
          const count = (paths: Record<string, string[]>) =>
            Object.values(paths).reduce((n, list) => n + list.length, 0);
          Internal.log.debug(
            `analytics: ${beacon.route}${beacon.view ? " (page view)" : ""}: ${count(beacon.rendered)} rendered, ${count(beacon.viewed)} viewed`,
          );
        }
        if (options.mode !== "http") {
          return { status: 200, json: { counted: false } };
        }
        const body = JSON.stringify(parsed.data);
        const plan = prepareAnalyticsForward(req.headers, body);
        if (!plan.ok) {
          Internal.log.debug(`analytics: not forwarded (${plan.reason})`);
          return { status: 200, json: { counted: false } };
        }
        const ingestStatus = await forwardAnalyticsBeacon({
          ingestUrl:
            options.valAnalyticsIngestUrl ?? DEFAULT_ANALYTICS_INGEST_URL,
          apiKey: options.apiKey,
          project: options.project,
          body,
          userAgent: plan.userAgent,
          country: plan.country,
        });
        if (ingestStatus === 410) {
          // Off for this project: the script stops on a 410, so it is passed
          // on rather than answered as "not counted", which it would retry.
          return {
            status: 410,
            json: {
              message: "Content analytics is switched off for this project.",
            },
          };
        }
        if (ingestStatus === 401) {
          warnAnalyticsUnauthorizedOnce(options.project);
        } else if (ingestStatus !== null && ingestStatus !== 204) {
          Internal.log.debug(
            `analytics: the ingest answered ${ingestStatus} to a beacon`,
          );
        }
        return { status: 200, json: { counted: ingestStatus === 204 } };
      },
    },
    "/draft/stat": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        return {
          status: 200,
          json: {
            draftMode: await callbacks.isEnabled(),
          },
        };
      },
    },
    "/enable": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        const query = req.query;
        const redirectToRes = getRedirectUrl(
          query,
          options.valEnableRedirectUrl,
        );
        if (auth.error) {
          if (typeof redirectToRes === "string") {
            return authorize(redirectToRes);
          }
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (typeof redirectToRes !== "string") {
          return redirectToRes;
        }
        await callbacks.onEnable(true, enableOptionsFor(auth));
        return {
          cookies: {
            [VAL_ENABLE_COOKIE_NAME]: enableCookieUntil(
              enableOptionsFor(auth).expires,
            ),
          },
          status: 302,
          redirectTo: redirectToRes,
        };
      },
    },

    "/disable": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        const query = req.query;
        const redirectToRes = getRedirectUrl(
          query,
          options.valDisableRedirectUrl,
        );
        if (typeof redirectToRes !== "string") {
          return redirectToRes;
        }
        await callbacks.onDisable(true);
        return {
          cookies: {
            [VAL_ENABLE_COOKIE_NAME]: {
              value: "false",
            },
          },
          status: 302,
          redirectTo: redirectToRes,
        };
      },
    },
    //#region auth
    "/authorize": {
      GET: async (req) => {
        const query = req.query;
        if (typeof query.redirect_to !== "string") {
          return {
            status: 400,
            json: {
              message: "Missing redirect_to query param",
            },
          };
        }
        const redirectTo = query.redirect_to;
        return authorize(redirectTo);
      },
    },

    "/callback": {
      GET: async (req) => {
        const cookies = req.cookies;
        const query = req.query;
        if (!options.project) {
          return {
            status: 302,
            cookies: {
              [VAL_STATE_COOKIE]: {
                value: null,
              },
            },
            redirectTo: getAppErrorUrl("Project is not set"),
          };
        }
        if (!options.valSecret) {
          return {
            status: 302,
            cookies: {
              [VAL_STATE_COOKIE]: {
                value: null,
              },
            },
            redirectTo: getAppErrorUrl("Secret is not set"),
          };
        }
        const { success: callbackReqSuccess, error: callbackReqError } =
          verifyCallbackReq(cookies[VAL_STATE_COOKIE], query);

        if (callbackReqError !== null) {
          return {
            status: 302,
            cookies: {
              [VAL_STATE_COOKIE]: {
                value: null,
              },
            },
            redirectTo: getAppErrorUrl(
              `Authorization callback failed. Details: ${callbackReqError}`,
            ),
          };
        }

        const data = await consumeCode(callbackReqSuccess.code);
        if (data === null) {
          return {
            status: 302,
            cookies: {
              [VAL_STATE_COOKIE]: {
                value: null,
              },
            },
            redirectTo: getAppErrorUrl(
              "Failed to exchange code for token - check that API Key and project are correct",
            ),
          };
        }
        const exp = getExpire();
        const valSecret = options.valSecret;
        if (!valSecret) {
          return {
            status: 302,
            cookies: {
              [VAL_STATE_COOKIE]: {
                value: null,
              },
            },
            redirectTo: getAppErrorUrl(
              "Setup is not correct: secret is missing",
            ),
          };
        }
        const cookie = encodeJwt(
          {
            ...data,
            exp, // this is the client side exp
          },
          valSecret,
        );
        // Signed in: now draft mode, which `/authorize` used to turn on for
        // whoever asked.
        const sessionExpires = new Date(exp * 1000);
        await callbacks.onEnable(true, { expires: sessionExpires });

        return {
          status: 302,
          cookies: {
            [VAL_STATE_COOKIE]: {
              value: null,
            },
            [VAL_ENABLE_COOKIE_NAME]: enableCookieUntil(sessionExpires),
            [VAL_SESSION_COOKIE]: {
              value: cookie,
              options: {
                httpOnly: true,
                sameSite: "strict",
                path: "/",
                secure: true,
                expires: new Date(exp * 1000), // NOTE: this is not used for authorization, only for authentication
              },
            },
          },
          redirectTo: callbackReqSuccess.redirect_uri || "/",
        };
      },
    },

    "/logout": {
      GET: async (req) => {
        const query = req.query;
        const redirectTo = query.redirect_to;
        if (redirectTo) {
          return {
            status: 302,
            redirectTo: redirectTo,
            cookies: {
              [VAL_SESSION_COOKIE]: {
                value: "empty",
                options: {
                  httpOnly: true,
                  sameSite: "strict",
                  path: "/",
                  secure: true,
                  expires: new Date(0),
                },
              },
              [VAL_STATE_COOKIE]: {
                value: "empty",
                options: {
                  httpOnly: true,
                  sameSite: "strict",
                  path: "/",
                  secure: true,
                  expires: new Date(0),
                },
              },
            },
          };
        }
        return {
          status: 200,
          cookies: {
            [VAL_SESSION_COOKIE]: {
              value: "empty",
              options: {
                httpOnly: true,
                sameSite: "strict",
                path: "/",
                secure: true,
                expires: new Date(0),
              },
            },
            [VAL_STATE_COOKIE]: {
              value: "empty",
              options: {
                httpOnly: true,
                sameSite: "strict",
                path: "/",
                secure: true,
                expires: new Date(0),
              },
            },
          },
        };
      },
    },

    "/remote/settings": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              errorCode: "unauthorized",
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              errorCode: "unauthorized",
              message: "Unauthorized",
            },
          };
        }

        if (!options.project) {
          return {
            status: 400,
            json: {
              errorCode: "project-not-configured",
              message:
                "Project is not configured. Update your val.config file with a valid remote project",
            },
          };
        }
        const remoteFileAuthRes = await getRemoteFileAuth();
        if (remoteFileAuthRes.status !== 200) {
          return remoteFileAuthRes;
        }
        const remoteFileAuth = remoteFileAuthRes.json.remoteFileAuth;

        // The content url this server was CONFIGURED with, not whatever was in
        // the environment when @valbuild/server was built. See getSettings.
        const settingsRes = await getSettings(
          options.project,
          remoteFileAuth,
          options.valContentUrl,
        );
        if (!settingsRes.success) {
          Internal.log.warn(
            "Could not get remote files settings: " + settingsRes.message,
          );
          return {
            status: 400,
            json: {
              errorCode: "error-could-not-get-settings",
              message: `Could not get remote files settings: ${settingsRes.message}`,
            },
          };
        }

        return {
          status: 200,
          json: {
            publicProjectId: settingsRes.data.publicProjectId,
            remoteFileBuckets: settingsRes.data.remoteFileBuckets,
            coreVersion: Internal.VERSION.core || "unknown",
            ...(settingsRes.data.remoteHost !== undefined
              ? { remoteHost: settingsRes.data.remoteHost }
              : {}),
          },
        };
      },
    },

    /*
     * The versions of Val's packages on the server, for the list at the foot
     * of the Studio's account panel. Behind the same sign-in as everything
     * else: a version is a small thing to give away, but it says which
     * advisories a site is open to.
     */
    "/versions": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return {
            status: 401,
            json: { message: auth.error },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: { message: "Unauthorized" },
          };
        }
        return {
          status: 200,
          json: {
            framework: options.framework ?? null,
            core: Internal.VERSION.core,
            server: SERVER_VERSION,
          },
        };
      },
    },

    //#region manifest
    /*
     * What each module is, right now. Every version in it was kept as
     * content changed, so answering hashes nothing; the ETag is the build,
     * the base fold, `seq` and the chain fold's epoch, concatenated. Read
     * through `readAtVersion`, like every answer that carries the chain.
     * With `?since=N`, a delta from the manifest the client holds, when
     * this instance answered it (`ValOps.manifestSince`).
     */
    "/manifest": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return { status: 401, json: { message: "Unauthorized" } };
        }
        const since =
          req.query.since !== undefined ? Number(req.query.since) : undefined;
        const answer = await manifestAnswer(
          req.headers["if-none-match"],
          since,
        );
        if (answer.type === "error") {
          if (answer.unauthorized) {
            return { status: 401, json: { message: answer.message } };
          }
          return { status: 500, json: { message: answer.message } };
        }
        const headers = { ETag: answer.tag, "Cache-Control": "no-cache" };
        if (answer.type === "unchanged") {
          return { status: 304, headers };
        }
        return { status: 200, headers, json: answer.json };
      },
    },

    //#region stat
    "/stat": {
      POST: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        const profileId = "id" in auth ? (auth.id as AuthorId) : undefined;
        // Before the stat: a new build counts itself here, once, so the
        // `seq` the stat reads is already past it.
        const versionBefore = await serverOps.projectVersion();
        /*
         * The manifest the Studio holds, or null for "none yet": asked, so
         * the answer carries the manifest too and another editor's keystroke
         * costs no `GET /manifest`. Not the stat's to read.
         */
        const { manifest: heldManifest, ...statBody } = req.body ?? {};
        const askedManifest = req.body !== null && "manifest" in req.body;
        const currentStat = await serverOps.getStat({
          ...statBody,
          profileId,
        } as {
          baseSha: BaseSha;
          sourcesSha?: SourcesSha;
          schemaSha?: SchemaSha;
          version?: ProjectVersion;
          patches: PatchId[];
          profileId?: AuthorId;
          // FS mode only; http never sends or returns it.
          jsonEntriesSha?: string;
        } | null);
        if (currentStat.type === "error" && currentStat.networkError) {
          return {
            status: 503,
            json: {
              // Which service could not be reached, rather than "Network
              // error": the editor reached THIS server, so it is not theirs.
              message: currentStat.error.message,
            },
          };
        }
        if (currentStat.type === "error" && currentStat.unauthorized) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        if (currentStat.type === "error") {
          return {
            status: 500,
            json: currentStat.error,
          };
        }
        /*
         * The wire value names a class and the question it answers does not.
         *
         * The client reads `mode` to decide whether it auto-saves and hides the
         * account panel, or whether it publishes and shows deployments -- which
         * is {@link ValOps.patchesAreLocal} and nothing else. It was derived by
         * `instanceof` while there were exactly two implementations, so a third
         * local store fell through to `"unknown"` and the Studio refused to
         * start against a server that was working.
         */
        const mode = serverOps.patchesAreLocal ? "fs" : "http";
        /*
         * Why publishing is unavailable, so the Studio can say so.
         *
         * Spread rather than set to null, so a server that can publish sends
         * no such key at all: the Studio's "can I publish" is then the
         * presence of the field, and there is no null to mistake for a reason
         * it failed to compute.
         */
        const publishRefusal = serverOps.publishRefusal();
        /*
         * How this project's source is kept, when the store knows.
         *
         * Spread for the same reason `publishRefusal` is: absent has to keep
         * meaning "not reported" rather than becoming a mode. The Studio
         * narrates a publish differently for a managed project -- there is
         * nothing outside the browser to finish it -- so a wrong default here
         * shows one story to a project that lives by the other.
         */
        const sourceMode = serverOps.sourceMode();
        // Spread like the two above: absent is "on the site".
        const proposal = serverOps.currentProposal();
        const config = clientConfig(options);
        const historyBranch = historyBranchOf({
          mode,
          proposal,
          gitBranch: config.gitBranch ?? null,
          projectBranch: serverOps.projectBranch(),
        });
        /*
         * What the answer is relative to: the store's own `seq` as the stat
         * read it (fs, memory), or the content service's `headVersion`
         * (http). Not spread from the stat, which carries `seq` only to be
         * read here.
         */
        const { seq: statSeq, ...stat } =
          "seq" in currentStat
            ? currentStat
            : { ...currentStat, seq: undefined };
        const version: ProjectVersion = {
          // The build the chain is relative to: the newest build's in fs and
          // memory, so every instance on one store answers the same one and a
          // long poll can compare a Studio's echo with it (`chainBuild`).
          build: await serverOps.chainBuild(),
          seq:
            statSeq ??
            ("headVersion" in currentStat
              ? currentStat.headVersion
              : undefined) ??
            versionBefore.seq,
        };
        /*
         * Read after the stat, so it is at least as new as `version`. An
         * error is left out rather than failing the stat: the Studio then
         * reads `GET /manifest`, which reports it.
         */
        const manifest = askedManifest
          ? await statManifestOf(heldManifest ?? null, version.seq)
          : undefined;
        return {
          status: 200,
          json: {
            ...stat,
            version,
            ...(manifest ? { manifest } : {}),
            profileId: profileId ?? null,
            mode,
            ...(publishRefusal ? { publishRefusal } : {}),
            ...(sourceMode ? { sourceMode } : {}),
            ...(sourceMode ? { publishJobs: serverOps.publishesAsJobs() } : {}),
            ...(proposal ? { proposal } : {}),
            ...(historyBranch ? { historyBranch } : {}),
            // Not `options.config` verbatim: in proxy mode the branch the
            // server resolved is filled in where the file did not name one.
            // See `clientConfig`.
            config,
          },
        };
      },
    },
    /**
     * The content service's publish API, reached through this deployment.
     *
     * The Studio builds a managed project in its own tab and then publishes
     * what it built. It cannot talk to content directly -- it holds a session
     * cookie for this origin and no credential content would accept -- so the
     * whole conversation comes through here.
     *
     * Three things happen, and nothing else: the session is checked, the
     * credential is swapped for a publish-scoped one (see
     * `ValOpsHttp.publishApi`), and content's answer is carried back with its
     * status intact. The Studio parses that answer with the same module
     * `val publish` uses, so there is no copy of content's shapes here to
     * fall out of step.
     */
    "/publish-api": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        return readPublishApi(req.path, req.headers["if-none-match"]);
      },
      POST: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        return proxyPublishApi(
          req.path,
          req.body === undefined ? undefined : JSON.stringify(req.body),
        );
      },
    },
    /**
     * The content service's proposals API, reached through this deployment --
     * the switcher, the list and the dialogs. The session is checked and its
     * profile sent along, because a proposal is changed by a person; see
     * `ValOpsHttp.proposalsApi` for what may be reached.
     */
    "/proposals-api": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        return proxyProposalsApi(req.path, "GET", profileOf(auth));
      },
      POST: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        return proposalsApiPost(auth, req.path ?? "", req.body);
      },
      PATCH: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        return proxyProposalsApi(
          req.path,
          "PATCH",
          profileOf(auth),
          JSON.stringify(req.body ?? {}),
        );
      },
    },
    "/proposal-site-sources": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const modules = await serverOps.siteSourcesUnderSnapshot();
        if (modules === null) {
          return {
            status: 404,
            json: { message: "This is not a proposal's address." },
          };
        }
        return { status: 200, json: { modules } };
      },
    },
    "/upload/patches": {
      POST: async (req) => {
        if (isHttpOps(serverOps)) {
          return {
            status: 400,
            json: {
              message: "Do not use this endpoint in HTTP mode",
            },
          };
        }
        const pathParts = req.path.split("/");
        const patchId = pathParts[1] as PatchId;
        const isValidPatchId = patchId.length === 36 && isSafePatchId(patchId);
        const isValidEndpoint =
          pathParts[0] === "" && isValidPatchId && pathParts[2] === "files";
        if (!isValidEndpoint) {
          return {
            status: 400,
            json: {
              message: "Invalid endpoint",
            },
          };
        }
        const { filePath, parentRef, type, data, metadata } = req.body;
        const saveRes = await serverOps.saveBase64EncodedBinaryFileFromPatch(
          filePath,
          parentRef,
          patchId,
          data,
          type,
          metadata,
        );
        if (saveRes.error) {
          return {
            status: 400,
            json: {
              message: saveRes.error.message,
            },
          };
        }

        return {
          status: 200,
          json: {
            filePath,
            patchId,
          },
        };
      },
    },
    "/checks/platform": {
      GET: async (req) => {
        if (req.headers[VAL_STUDIO_HEADER] !== "1") {
          return checksNeedStudioHeader;
        }
        const platform = checksPlatform(req.cookies);
        if (platform.status !== "ok") {
          return {
            status: platform.status,
            json: { message: platform.message },
          };
        }
        const read = await readPlatformChecks({
          ...platform,
          proposal:
            platform.target.kind === "proposal" ? platform.target.name : null,
        });
        if (read.status === "error") {
          return { status: 502, json: { message: read.message } };
        }
        return {
          status: 200,
          json: { target: platform.target, checks: read.checks },
        };
      },
    },
    "/checks/platform/run": {
      POST: async (req) => {
        if (req.headers[VAL_STUDIO_HEADER] !== "1") {
          return checksNeedStudioHeader;
        }
        const platform = checksPlatform(req.cookies);
        if (platform.status !== "ok") {
          return {
            status: platform.status,
            json: { message: platform.message },
          };
        }
        const started = await startPlatformChecks({
          ...platform,
          trigger: req.body.publish
            ? "publish"
            : req.body.again
              ? "run-again"
              : "run-now",
          ...(req.body.names ? { names: req.body.names } : {}),
        });
        if (started.status === "error") {
          return { status: 502, json: { message: started.message } };
        }
        return { status: 200, json: { suite: started.suite } };
      },
    },
    "/checks/platform/suite": {
      GET: async (req) => {
        if (req.headers[VAL_STUDIO_HEADER] !== "1") {
          return checksNeedStudioHeader;
        }
        const platform = checksPlatform(req.cookies);
        if (platform.status !== "ok") {
          return {
            status: platform.status,
            json: { message: platform.message },
          };
        }
        const read = await readPlatformSuite({
          ...platform,
          suite: req.query.id,
        });
        if (read.status === "error") {
          return { status: 502, json: { message: read.message } };
        }
        return { status: 200, json: { suite: read.suite } };
      },
    },
    "/checks/platform/screenshot": {
      GET: async (req) => {
        const platform = checksPlatform(req.cookies);
        if (platform.status !== "ok") {
          return {
            status: platform.status,
            json: { message: platform.message },
          };
        }
        const shot = await readPlatformScreenshot({
          ...platform,
          run: req.query.run,
        });
        if (shot.status === "gone") {
          return { status: 410, json: { message: shot.message } };
        }
        if (shot.status === "error") {
          return { status: 502, json: { message: shot.message } };
        }
        return {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, max-age=3600",
          },
          body: bufferToReadableStream(shot.bytes),
        };
      },
    },
    "/checks/pages": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const pages = await checksPagesConfig(
          options.config ?? null,
          checksPageRouters,
        );
        const failOnConsole = pages?.failOnConsole ?? false;
        return {
          status: 200,
          json: {
            pages: resolveCheckPages(
              pages?.patterns ?? [],
              pages?.routers ?? [],
            ).map(({ pattern, path, problem }) => ({
              name: pattern,
              path,
              problem,
            })),
            failOnConsole:
              typeof failOnConsole === "boolean"
                ? failOnConsole
                : {
                    allow: failOnConsole.allow.map((re) => ({
                      source: re.source,
                      flags: re.flags,
                    })),
                  },
          },
        };
      },
    },
    "/checks": {
      GET: async (req) => {
        if (req.headers[VAL_STUDIO_HEADER] !== "1") {
          return checksNeedStudioHeader;
        }
        if (options.mode !== "fs" || !isFsOps(serverOps) || !platform.checks) {
          return checksUnavailable;
        }
        const checks = await platform.checks();
        const state = await checks.describeLocalChecks({
          root: options.cwd,
          config: options.config,
          routers: checksPageRouters,
        });
        return { status: 200, json: state };
      },
    },
    "/checks/run": {
      POST: async (req) => {
        if (req.headers[VAL_STUDIO_HEADER] !== "1") {
          return checksNeedStudioHeader;
        }
        if (options.mode !== "fs" || !isFsOps(serverOps) || !platform.checks) {
          return checksUnavailable;
        }
        const url = checksSiteUrl(req.headers);
        if (url === null) {
          return {
            status: 400,
            json: {
              message:
                "Checks run against the app that serves this Studio, and this request did not come from it.",
            },
          };
        }
        const checks = await platform.checks();
        const outcome = await checks.runLocalChecks({
          root: options.cwd,
          config: options.config,
          routers: checksPageRouters,
          url,
          names: req.body.names,
        });
        return { status: 200, json: outcome };
      },
    },
    "/validate": {
      POST: async (req) => {
        const checked = await studioCheckInput(
          req.cookies,
          req.body.moduleFilePath,
          req.body.patchIds,
        );
        if (checked.status !== "ok") {
          return checked;
        }
        if (!platform.studioValidation) {
          return studioValidationUnavailable;
        }
        const res = await platform.studioValidation.checkModuleForStudio(
          serverOps,
          checked.input,
        );
        switch (res.status) {
          case "unknown-module":
            return {
              status: 404,
              json: {
                message: `There is no module '${req.body.moduleFilePath}' in this project.`,
              },
            };
          case "invalid-source":
            return {
              status: 200,
              json: {
                moduleFilePath: req.body.moduleFilePath,
                errors: {},
                invalidSource: res.message,
              },
            };
          case "ok":
            return {
              status: 200,
              json: {
                moduleFilePath: req.body.moduleFilePath,
                errors: res.errors,
                remoteHosts: res.remoteHosts,
              },
            };
        }
      },
    },
    "/validate/fix": {
      POST: async (req) => {
        const checked = await studioCheckInput(
          req.cookies,
          req.body.moduleFilePath,
          req.body.patchIds,
        );
        if (checked.status !== "ok") {
          return checked;
        }
        if (!platform.studioValidation) {
          return studioValidationUnavailable;
        }
        const res = await platform.studioValidation.fixForStudio(serverOps, {
          ...checked.input,
          sourcePath: req.body.sourcePath,
          fix: req.body.fix,
        });
        switch (res.status) {
          case "unknown-module":
            return {
              status: 404,
              json: {
                message: `There is no module '${req.body.moduleFilePath}' in this project.`,
              },
            };
          case "not-found":
            return {
              status: 404,
              json: {
                message:
                  "This error is no longer there. Check the module again to see what is left.",
              },
            };
          case "not-in-studio":
            return {
              status: 400,
              json: {
                message:
                  "This fix cannot be made from the Studio yet. Run `val validate --fix` in the project.",
              },
            };
          case "ok":
            return {
              status: 200,
              json: {
                patch: res.patch,
                remainingErrors: res.remainingErrors,
              },
            };
        }
      },
    },
    "/external-urls/check": {
      POST: async (req) => {
        /*
         * The same door as every other route, which in fs mode is an open one.
         *
         * `getAuth` returns anonymous success when there is no `valSecret` and
         * nothing requires auth — a developer's own machine, where there is no
         * credential to require and 29 other routes already behave this way.
         * So this is not a session gate in fs mode, and it is not meant to be
         * the thing that makes the endpoint safe: what does that is
         * `addressGuard`, which refuses every address that is not on the
         * public internet, on the RESOLVED address, at every redirect hop.
         */
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        /*
         * Every URL in the batch at once, and nothing beyond it.
         *
         * The concurrency here is the batch size the route caps at, which is
         * what keeps "check a thousand links" from becoming a thousand
         * simultaneous outbound sockets: the client sends ten, waits, sends
         * the next ten. Doing them in parallel WITHIN a batch is what makes a
         * batch worth having — ten five-second timeouts in series is a minute.
         */
        const results = await Promise.all(
          req.body.urls.map(
            async (url) => [url, await platform.probeUrl(url)] as const,
          ),
        );
        return { status: 200, json: { results: Object.fromEntries(results) } };
      },
    },
    "/direct-file-upload-settings": {
      POST: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (serverOps.patchesAreLocal) {
          // In FS mode patch-file uploads are buffered through this server (no remote round-trip),
          // so baseUrl points at /api/val/upload. AI image uploads, however, go straight to the
          // content host — we resolve a contentBaseUrl + a PAT-issued nonce here so the browser
          // can POST directly without exposing the PAT.
          const host = `/api/val`;
          let contentBaseUrl: string | null = null;
          let contentAuthNonce: string | null = null;
          if (!options.project) {
            Internal.log.debug(
              "Direct content-host uploads (AI images) disabled: no `project` set in val.config (and VAL_PROJECT env var is not set).",
            );
          } else if (!isFsOps(serverOps)) {
            /*
             * Presigning needs a content host to presign AGAINST, and a local
             * store does not necessarily have one configured: `fs` mode has the
             * developer's `valContentUrl`, and a host holding its own source has
             * no such setting.
             *
             * Warned and disabled, like the missing-project case above, rather
             * than failing the request: everything else this route answers --
             * the patch upload base url -- still works, and the only thing lost
             * is the browser posting AI images straight to the content host.
             */
            Internal.log.debug(
              "Direct content-host uploads (AI images) disabled: this store has no content host to presign against.",
            );
          } else {
            const authDataRes = await getRemoteFileAuth();
            if (authDataRes.status !== 200) {
              Internal.log.warn(
                "Direct content-host uploads (AI images) disabled: " +
                  authDataRes.json.message,
              );
            } else {
              const corsOrigin = "*"; // TODO: add cors origin
              const presignedAuthNonce = await serverOps.getPresignedAuthNonce(
                options.project,
                corsOrigin,
                authDataRes.json.remoteFileAuth,
              );
              if (presignedAuthNonce.status === "success") {
                contentBaseUrl = presignedAuthNonce.data.baseUrl;
                contentAuthNonce = presignedAuthNonce.data.nonce;
              } else {
                Internal.log.warn(
                  "Direct content-host uploads (AI images) disabled: " +
                    presignedAuthNonce.error.message,
                );
              }
            }
          }
          return {
            status: 200,
            json: {
              nonce: null,
              baseUrl: `${host}/upload`, // NOTE: this is the /upload/patches endpoint - the client will add /patches/:patchId/files to this and post to it
              contentBaseUrl,
              contentAuthNonce,
            },
          };
        }
        const httpOps = serverOps;
        const profileId =
          "id" in auth && auth.id ? (auth.id as AuthorId) : undefined;
        if (!profileId) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        const corsOrigin = "*"; // TODO: add cors origin
        const presignedAuthNonce = await httpOps.getPresignedAuthNonce(
          profileId,
          corsOrigin,
        );
        if (presignedAuthNonce.status === "error") {
          return {
            status: presignedAuthNonce.statusCode,
            json: presignedAuthNonce.error,
          };
        }
        return {
          status: 200,
          json: {
            nonce: presignedAuthNonce.data.nonce,
            baseUrl: presignedAuthNonce.data.baseUrl,
            contentBaseUrl: presignedAuthNonce.data.baseUrl,
            contentAuthNonce: presignedAuthNonce.data.nonce,
          },
        };
      },
    },
    //#region patches
    "/patches": {
      PUT: async (req): Promise<z.infer<Api["/patches"]["PUT"]["res"]>> => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }

        const patches = req.body.patches;
        let parentRef = req.body.parentRef;
        const sessionId = req.body.sessionId ?? null;
        const authorId = "id" in auth ? (auth.id as AuthorId) : null;
        const newPatchIds: PatchId[] = [];
        /*
         * The chain version the LAST patch made — the head this batch leaves.
         * The client keeps the highest version it has seen, so a `/stat` read
         * before this write cannot put its parent back behind it. Absent in
         * `fs` mode and from an older content API.
         */
        let headVersion: number | undefined;
        /*
         * What this request has saved so far: the whole answer to a save, and
         * the saved part of one refused for the plan. One builder for both, so
         * the client records a partly saved batch exactly as a saved one.
         */
        const savedSoFar = () => ({
          newPatchIds,
          parentRef,
          ...(headVersion !== undefined ? { headVersion } : {}),
        });
        for (const patch of patches) {
          const createPatchRes = await serverOps.createPatch(
            patch.path,
            patch.patch,
            patch.patchId,
            parentRef,
            sessionId,
            authorId,
          );
          if (result.isErr(createPatchRes)) {
            if (createPatchRes.error.errorType === "patch-head-conflict") {
              /*
               * The patches before this one in the batch ARE saved: each is
               * its own write, and someone else's can land between two of
               * ours. Reported as a 200 would report them, so the client does
               * not send them again -- the content service refuses a patch it
               * already has.
               */
              return {
                status: 409,
                json: {
                  type: "patch-head-conflict",
                  message:
                    "The change was written against a different starting point than the server has.",
                  ...savedSoFar(),
                },
              };
            } else if (createPatchRes.error.errorType === "proposal-finished") {
              /*
               * The proposal was merged or closed: nothing more is written
               * to it. Its own answer, so the Studio stops and says so
               * rather than re-syncing and retrying as after a conflict.
               */
              return {
                status: 409,
                json: {
                  type: "proposal-finished",
                  message: `This proposal was ${createPatchRes.error.finished.status}: nothing more is saved in it.`,
                  finished: createPatchRes.error.finished,
                  ...savedSoFar(),
                },
              };
            } else if (createPatchRes.error.errorType === "plan-refused") {
              /*
               * Val Build refused it for the plan. Passed on as its 403 rather
               * than a patch error: the patch is fine and the Studio keeps it,
               * and the reason travels as data so the fix can sit beside it.
               * The patches before this one in the batch ARE saved, and are
               * reported as a 200 would report them.
               */
              return {
                status: 403,
                json: {
                  type: "plan-refused",
                  message: createPatchRes.error.error.message,
                  error: createPatchRes.error.refusal,
                  ...savedSoFar(),
                },
              };
            } else if (createPatchRes.error.errorType === "service-error") {
              /*
               * The content service failed, not the patch: a 502, never the
               * 400 below. A 400 tells the Studio the patch is bad, and it
               * drops it -- the editor's change reverted with nothing said
               * but "All changes saved". The patches before this one in the
               * batch ARE saved, and are reported as a 200 would report them,
               * so a retry sends only what is left.
               */
              return {
                status: 502,
                json: {
                  type: "service-error",
                  message: createPatchRes.error.message,
                  details: createPatchRes.error.details,
                  ...(createPatchRes.error.problem !== undefined
                    ? { problem: createPatchRes.error.problem }
                    : {}),
                  ...savedSoFar(),
                },
              };
            } else {
              return {
                status: 400,
                json: {
                  type: "patch-error",
                  message: createPatchRes.error.error.message,
                  errors: {
                    [patch.path]: [
                      {
                        error: {
                          message: createPatchRes.error.error.message,
                        },
                      },
                    ],
                  },
                },
              };
            }
          } else {
            parentRef = {
              type: "patch",
              patchId: createPatchRes.value.patchId,
            };
            newPatchIds.push(createPatchRes.value.patchId);
            headVersion = createPatchRes.value.headVersion;
          }
        }
        return {
          status: 200,
          json: savedSoFar(),
        };
      },
      GET: async (req): Promise<z.infer<Api["/patches"]["GET"]["res"]>> => {
        // TODO: Fix type error patchId is string somewhere and PatchId somewhere else
        const query = req.query;
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        const excludePatchOps = query.exclude_patch_ops === true;
        const [fetchedPatchesRes, version] = await readAtVersion(() =>
          serverOps.fetchPatches({
            patchIds: query.patch_id as PatchId[] | undefined,
            excludePatchOps: excludePatchOps,
          }),
        );
        if (fetchedPatchesRes.error) {
          // Error is singular
          Internal.log.error("Failed to get patches", fetchedPatchesRes.error);
          const details = fetchedPatchesRes.error.details;
          return {
            status: 500,
            json: {
              message: fetchedPatchesRes.error.message,
              error: { message: fetchedPatchesRes.error.message },
              // What the content service said, for the Studio's "Details".
              ...(typeof details === "string" ? { details } : {}),
            },
          };
        }
        if (
          fetchedPatchesRes.errors &&
          Object.keys(fetchedPatchesRes.errors).length > 0
        ) {
          // Errors is plural. Different property than above.
          Internal.log.error("Failed to get patches", fetchedPatchesRes.errors);
          return {
            status: 500,
            json: {
              message: "Failed to get patches",
              patchErrors: fetchedPatchesRes.errors,
            },
          };
        }
        const patches: {
          patchId: PatchId;
          path: ModuleFilePath;
          patch: Patch;
          parentRef: ParentRef;
          createdAt: string;
          authorId: AuthorId | null;
          sessionId?: string | null;
          appliedAt: { commitSha: CommitSha } | null;
        }[] = [];
        for (const [patchIdS, patchData] of Object.entries(
          fetchedPatchesRes.patches,
        )) {
          const patchId = patchIdS as PatchId;
          patches.push({
            patchId,
            ...patchData,
          });
        }
        // TODO: we should sort by parentRef instead:
        patches.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return {
          status: 200,
          json: {
            patches,
            baseSha: await serverOps.getBaseSha(),
            version,
          },
        };
      },
      DELETE: async (req) => {
        const query = req.query;
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        /*
         * In the body, from the Studio; in the query, from a tab opened before
         * the ids moved there. One or the other: a request with both is a bug
         * in whatever sent it, and deleting the union would hide it.
         */
        const fromBody = req.body?.ids;
        const fromQuery = query.id;
        if (fromBody !== undefined && fromQuery !== undefined) {
          return {
            status: 400,
            json: {
              message:
                "Send the patch ids either in the body (`ids`) or in the query (`id`), not both",
            },
          };
        }
        const ids = fromBody ?? fromQuery ?? [];
        if (ids.length === 0) {
          return {
            status: 400,
            json: { message: "At least one patch id is required" },
          };
        }
        const deleteRes = await serverOps.deletePatches(ids);
        if ("error" in deleteRes && deleteRes.error !== undefined) {
          /*
           * The store failed -- the content service, or in fs mode the patch
           * store's lock or log -- so nothing is known to be deleted.
           * Answered as a failure, never as the 200 below: that names every
           * id as deleted, and the Studio forgets patches that still exist --
           * a reload brings the change back, and the next publish ships it.
           */
          Internal.log.error("Failed to delete patches", deleteRes.error);
          return {
            status: 502,
            json: {
              message: deleteRes.error.message,
              ...(typeof deleteRes.error.details === "string"
                ? { details: deleteRes.error.details }
                : {}),
            },
          };
        }
        if (deleteRes.errors && Object.keys(deleteRes.errors).length > 0) {
          Internal.log.error("Failed to delete patches", deleteRes.errors);
          return {
            status: 500,
            json: {
              message: "Failed to delete patches",
              /*
               * The ones that went, though others did not. Without them the
               * Studio kept showing -- and saving, and publishing -- changes
               * that were already gone.
               */
              deleted: deleteRes.deleted,
              ...(deleteRes.headVersion !== undefined
                ? { headVersion: deleteRes.headVersion }
                : {}),
              errors: Object.entries(deleteRes.errors).map(([id, error]) => ({
                patchId: id as PatchId,
                ...error,
                /*
                 * Kept, so the Studio can say the change is being published
                 * and offer to cancel that publish: content names the job.
                 */
                ...("publishJobId" in error &&
                typeof error.publishJobId === "string"
                  ? { publishJobId: error.publishJobId }
                  : {}),
              })),
            },
          };
        }
        if (req.body?.reportHeadVersion === true) {
          return {
            status: 200,
            json: {
              deleted: ids,
              ...("headVersion" in deleteRes &&
              deleteRes.headVersion !== undefined
                ? { headVersion: deleteRes.headVersion }
                : {}),
            },
          };
        }
        return {
          status: 200,
          json: ids,
        };
      },
    },

    //#region schema
    "/schema": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return {
            status: 401,
            json: {
              message: "Unauthorized",
            },
          };
        }
        const moduleErrors = await serverOps.getModuleErrors();
        if (moduleErrors?.length > 0) {
          Internal.log.error("Module errors", moduleErrors);
          return {
            status: 500,
            json: {
              message: `Got errors while fetching modules: ${moduleErrors
                .filter((error) => error)
                .map((error) => error.message)
                .join(", ")}`,
              details: moduleErrors,
            },
          };
        }
        const schemaSha = await serverOps.getSchemaSha();
        const schemas = await serverOps.getSchemas();
        const serializedSchemas: Record<ModuleFilePath, SerializedSchema> = {};
        try {
          for (const [moduleFilePathS, schema] of Object.entries(schemas)) {
            const moduleFilePath = moduleFilePathS as ModuleFilePath;
            serializedSchemas[moduleFilePath] = schema["executeSerialize"]();
          }
        } catch (e) {
          Internal.log.error("Failed to serialize schemas", e);
          return {
            status: 500,
            json: {
              message: "Failed to serialize schemas",
              details: [
                { message: e instanceof Error ? e.message : JSON.stringify(e) },
              ],
            },
          };
        }

        return {
          status: 200,
          json: {
            schemaSha,
            schemas: serializedSchemas,
          },
        };
      },
    },

    // #region json
    // Loads the content of a single `.jsonValues()` entry by key, so the Studio
    // can lazily load just the entry being opened, and the runtime can read draft
    // edits. With apply_patches (default true) pending patches for the entry are
    // replayed server-side; the Studio passes false and overlays its own.
    // #region external records
    // The STORE behind an `.external()` record: see "External records" in
    // architecture/content-versions.md. The Studio applies its own chain.
    "/external/keys": {
      GET: async (req) => {
        const found = externalRequest(req.cookies, req.query.path);
        if ("response" in found) return found.response;
        const { binding, opts } = found;
        const res = await binding.keys(
          { cursor: req.query.cursor ?? null, limit: req.query.limit },
          opts,
        );
        if (res.status === "error") {
          return externalError(binding, "list", res.error);
        }
        return {
          status: 200,
          json: {
            path: binding.moduleFilePath,
            keys: res.value.keys,
            cursor: res.value.cursor,
          },
        };
      },
    },
    "/external/entries": {
      GET: async (req) => {
        const found = externalRequest(req.cookies, req.query.path);
        if ("response" in found) return found.response;
        const { binding, opts } = found;
        const res = await binding.get(req.query.keys, opts);
        if (res.status === "error") {
          return externalError(binding, "read", res.error);
        }
        return {
          status: 200,
          json: {
            path: binding.moduleFilePath,
            entries: req.query.keys.map((key) => ({
              key,
              content: res.value.get(key) ?? null,
            })),
          },
        };
      },
    },
    "/external/count": {
      GET: async (req) => {
        const found = externalRequest(req.cookies, req.query.path);
        if ("response" in found) return found.response;
        const { binding, opts } = found;
        const res = await serverOps.externalCounts.read(
          binding,
          STORE_ONLY,
          opts,
        );
        if (res.status === "error") {
          return externalError(binding, "count", res.error);
        }
        return {
          status: 200,
          json: { path: binding.moduleFilePath, count: res.value },
        };
      },
    },
    /*
     * The external records' part of a publish that is made as a JOB: content
     * commits the job, long after this server answered, so it cannot put its
     * commit between the two halves as `/save` does. Everything is written
     * now, and that is safe exactly when the site as it runs does not use what
     * is removed. When it does, nothing is written: a job takes every pending
     * change, so the removal cannot be left for later either.
     */
    "/external/publish": {
      POST: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (isHttpOps(serverOps) && !("id" in auth && auth.id !== null)) {
          return { status: 401, json: { message: "Unauthorized" } };
        }
        // Before anything is written: a deployment that cannot publish this
        // project would refuse the job, with the store already changed.
        const refusal = await publishJobRefusal();
        if (refusal !== null) {
          return { status: 409, json: { message: refusal } };
        }
        const chain = await serverOps.fetchPatches({
          patchIds: req.body.patchIds,
          excludePatchOps: false,
        });
        if (chain.error) {
          return { status: 500, json: { message: chain.error.message } };
        }
        const external = await planExternalPublish(
          serverOps,
          chain.patches,
          externalOptsOf(auth),
        );
        const [cannot] = external.plan.failures;
        if (cannot !== undefined) {
          return { status: 400, json: { message: cannot.message } };
        }
        const [referenced] = await external.plan.stillReferenced({
          ...serverOps.analyzePatches(external.content, chain.commits, commit),
          ...chain,
          patches: external.content,
        });
        if (referenced !== undefined) {
          return {
            status: 400,
            json: { message: `${referenced.message} Nothing was published.` },
          };
        }
        const [used] = await external.plan.waitForDeploy();
        if (used !== undefined) {
          return {
            status: 400,
            json: {
              message: `${used.message} Until then, discard the removal to publish the rest. Nothing was published.`,
            },
          };
        }
        const { step: stored, failures } = await external.plan.write(true);
        if (failures.length > 0) {
          return { status: 500, json: { message: failures[0].message } };
        }
        const removed = await external.plan.remove();
        const headVersion = removed.headVersion ?? stored.headVersion;
        return {
          status: 200,
          json: {
            published: [...stored.published, ...removed.published],
            kept: [...stored.kept, ...removed.kept],
            ...(headVersion !== undefined ? { headVersion } : {}),
          },
        };
      },
    },
    "/external/search": {
      GET: async (
        req,
      ): Promise<z.infer<Api["/external/search"]["GET"]["res"]>> => {
        const found = externalRequest(req.cookies, req.query.path);
        if ("response" in found) return found.response;
        const { binding, opts } = found;
        const res = await binding.search(
          {
            text: req.query.text,
            cursor: req.query.cursor ?? null,
            limit: req.query.limit,
          },
          opts,
        );
        if (res.status === "error") {
          return externalError(binding, "search", res.error);
        }
        const answer = res.value;
        return {
          status: 200,
          json: {
            path: binding.moduleFilePath,
            search:
              answer.status === "delegated"
                ? {
                    status: "hits",
                    hits: answer.page.hits.map((hit) => ({
                      key: hit.key,
                      ...(hit.path !== undefined ? { path: hit.path } : {}),
                    })),
                    cursor: answer.page.cursor,
                  }
                : { status: answer.status },
          },
        };
      },
    },
    "/json": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return { status: 401, json: { message: "Unauthorized" } };
        }
        const moduleFilePath = req.query.path as ModuleFilePath;
        const { key, keys, offset, limit } = req.query;
        // Defaults to true, mirroring /sources/~. The Studio opts out.
        const applyPatches = req.query.apply_patches !== false;
        const isWindow = offset !== undefined || limit !== undefined;
        const shapes = [key !== undefined, keys !== undefined, isWindow].filter(
          Boolean,
        ).length;
        if (shapes !== 1) {
          return {
            status: 400,
            json: {
              message:
                "Exactly one of 'key', 'keys' or 'offset'+'limit' must be given",
            },
          };
        }
        if (isWindow && (offset === undefined || limit === undefined)) {
          return {
            status: 400,
            json: { message: "'offset' and 'limit' must be given together" },
          };
        }
        if (key !== undefined) {
          const res = await serverOps.getJsonEntry(moduleFilePath, key, {
            applyPatches,
            withVersion: true,
          });
          if (res.status === "unauthorized") {
            return { status: 401, json: { message: res.message } };
          }
          if (res.status === "not-found") {
            return { status: 404, json: { message: res.message } };
          }
          if (res.status === "error") {
            return { status: 500, json: { message: res.message } };
          }
          return {
            status: 200,
            json: {
              path: moduleFilePath,
              key,
              content: res.content,
              ...(res.version !== undefined ? { version: res.version } : {}),
            },
          };
        }
        const res = await serverOps.getJsonEntries(
          moduleFilePath,
          keys !== undefined
            ? { keys }
            : { offset: offset as number, limit: limit as number },
          { applyPatches, withVersion: true },
        );
        if (res.status === "unauthorized") {
          return { status: 401, json: { message: res.message } };
        }
        if (res.status === "not-found") {
          return { status: 404, json: { message: res.message } };
        }
        if (res.status === "error") {
          return { status: 500, json: { message: res.message } };
        }
        return {
          status: 200,
          json: {
            path: moduleFilePath,
            entries: res.entries,
            missing: res.missing,
            errors: res.errors,
            ...(res.offset !== undefined ? { offset: res.offset } : {}),
            ...(res.limit !== undefined ? { limit: res.limit } : {}),
            total: res.total,
            ...(res.version !== undefined ? { version: res.version } : {}),
          },
        };
      },
    },

    // #region modules
    /*
     * One module by version (phase 6 of `docs/plans/one-content-model.md`):
     * the head's, or one it still holds, whole or -- given the version the
     * caller holds (`have`) -- as the patches from it. What the Studio's
     * origin tier reads (phase 7).
     */
    "/modules/~": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (isHttpOps(serverOps) && !("id" in auth)) {
          return { status: 401, json: { message: "Unauthorized" } };
        }
        const path = moduleFilePathOfRoute(req.path);
        // The newest build's head, as `/manifest` (`ValOps.newestOps`).
        const answer = await serverOps.newestOps().head.answer(path, {
          ...(req.query.v !== undefined ? { v: req.query.v } : {}),
          ...(req.query.have !== undefined ? { have: req.query.have } : {}),
        });
        if ("error" in answer) {
          if (answer.error.unauthorized) {
            return { status: 401, json: { message: "Unauthorized" } };
          }
          return { status: 500, json: { message: answer.error.message } };
        }
        if (answer.ok === null) {
          return {
            status: 404,
            json: { message: `Module not found: ${path}` },
          };
        }
        if (answer.ok.kind === "not-held") {
          return {
            status: 404,
            json: {
              message: `This version of ${path} is not held here`,
              current: answer.ok.current,
            },
          };
        }
        return {
          status: 200,
          headers: {
            // Content at a version never changes: an answer for an asked
            // version is the same for ever. The newest is a question, and
            // so is an answer with an entry that could not be read this
            // time (`isLastingAnswer`).
            "Cache-Control":
              req.query.v !== undefined && isLastingAnswer(answer.ok)
                ? "private, max-age=31536000, immutable"
                : "no-cache",
          },
          json: answer.ok,
        };
      },
    },

    "/publish-job-prepare": {
      POST: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const refusal = await publishJobRefusal();
        if (refusal !== null || !isHttpOps(serverOps)) {
          return { status: 409, json: { message: refusal ?? NO_PUBLISH_JOB } };
        }
        const { jobId, tab, patchIds } = req.body;
        const external = await externalAmong(patchIds);
        if (external !== null) {
          /*
           * A job takes every pending change, and the Studio publishes the
           * external ones before it asks for one (`/external/publish`). So
           * this is one somebody made in between.
           */
          return {
            status: 409,
            json: {
              message: `An entry of '${external}' was changed while this was being published. Publish again to include it.`,
            },
          };
        }
        /*
         * CONNECTED: the job's sources are what `/save` would commit -- its own
         * changes, applied as `/save` applies them -- and content pushes them
         * at the seal. The tab ALSO builds the job, as a managed one is built
         * (valbuild/home docs/features/publishing-and-hosting.md, "Decisions
         * and trade-offs"): from this deployment's embedded source, the commits
         * since it and the job's changes. A deployment that embeds no source
         * answers `buildable: false`, and the tab reports "no build": CI builds
         * the push either way.
         */
        if (serverOps.sourceMode() === "connected") {
          const jobPatches = await serverOps.fetchPatches({
            patchIds,
            excludePatchOps: false,
          });
          if (jobPatches.error) {
            return {
              status: 500,
              json: { message: jobPatches.error.message },
            };
          }
          const found = new Set<string>(
            jobPatches.patches.map((patch) => patch.patchId),
          );
          const gone = patchIds.filter((id) => !found.has(id));
          if (gone.length > 0) {
            return {
              status: 409,
              json: {
                message: `This publish's changes are no longer all there (${gone.length} discarded).`,
              },
            };
          }
          const prepared = await serverOps.prepare({
            ...serverOps.analyzePatches(
              jobPatches.patches,
              jobPatches.commits,
              commit,
            ),
            ...jobPatches,
          });
          if (prepared.hasErrors) {
            return {
              status: 500,
              json: {
                message:
                  "This publish's changes could not be rendered into source: " +
                  JSON.stringify(prepared.sourceFilePatchErrors).slice(0, 500),
              },
            };
          }
          const split = splitJobPrepare({
            // Every file the job's changes wrote is what the push writes.
            chainOnly: { patchedSourceFiles: {} },
            withJob: prepared,
            jobPatchIds: patchIds,
          });
          const build = serverOps.embedsSource()
            ? await buildSourcesOf(platform, serverOps, patchIds, commit)
            : null;
          if (build !== null && "status" in build) return build;
          /*
           * A build of no commit says what Val source it holds instead, so
           * the content service can compare it with the branch -- the
           * template's build a `/new` project is served before CI's first.
           */
          const deploymentFiles =
            commit === undefined
              ? await serverOps.embeddedValSourceShas()
              : null;
          const sent = await serverOps.prepareJob(jobId, {
            tab,
            filesDirectory: FILES_DIRECTORY,
            ...split.archive,
            ...(commit !== undefined ? { gitCommit: commit } : {}),
            ...(deploymentFiles !== null ? { deploymentFiles } : {}),
            // Said, so content waits for this tab's build. A server that does
            // not say it gets CI's: what Val servers before this one get.
            ...(build !== null ? { tabBuilds: true as const } : {}),
          });
          return jobPrepareAnswer(sent, {
            sourceFiles: build?.sourceFiles ?? {},
            binaryFiles: build?.binaryFiles ?? {},
            binaryFilesUnread: build?.binaryFilesUnread ?? [],
            branch: serverOps.projectBranch(),
            buildable: build !== null,
          });
        }
        const built = await buildSourcesOf(
          platform,
          serverOps,
          patchIds,
          commit,
        );
        if ("status" in built) return built;
        const { split } = built;
        const sent = await serverOps.prepareJob(jobId, {
          tab,
          filesDirectory: FILES_DIRECTORY,
          ...split.archive,
        });
        return jobPrepareAnswer(sent, {
          sourceFiles: built.sourceFiles,
          binaryFiles: built.binaryFiles,
          binaryFilesUnread: built.binaryFilesUnread,
          branch: serverOps.projectBranch(),
          buildable: true,
        });
      },
    },
    "/publish-selected": {
      POST: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const profileId = profileOf(auth);
        if (profileId === null) {
          return { status: 401, json: { message: "Sign in to publish" } };
        }
        if (isHttpOps(serverOps)) {
          await serverOps.learnProjectExpectation();
        }
        if (
          !isHttpOps(serverOps) ||
          serverOps.sourceMode() !== "managed" ||
          !serverOps.publishesAsJobs() ||
          serverOps.currentProposal() !== null
        ) {
          return {
            status: 409,
            json: {
              message:
                "Publish selected is for a site whose publishes are proposals: this deployment cannot.",
            },
          };
        }
        const refusal = serverOps.publishRefusal();
        if (refusal) {
          return { status: 409, json: { message: refusal.message } };
        }
        const { patchIds, displayName, requestId } = req.body;
        /*
         * The selection's content over the site's head, exactly as a publish
         * job of it is prepared: this build's source, the commits since it,
         * and the selection on top. Only what the selection touched is saved,
         * so the proposal's save is the selection and nothing else.
         */
        const built = await buildSourcesOf(
          platform,
          serverOps,
          patchIds,
          commit,
          {
            binaries: false,
          },
        );
        if ("status" in built) return built;
        if (built.headCommitSha === undefined) {
          return {
            status: 409,
            json: {
              message:
                "The content service does not say where the site's head is, which Publish selected needs: it is older than this Studio.",
            },
          };
        }
        const selected = new Set<string>(patchIds);
        const prepared: PreparedCommit = {
          ...built.withJob,
          patchedSourceFiles: built.split.archive.patchedSourceFiles,
          patchedBinaryFilesDescriptors:
            built.split.archive.patchedBinaryFilesDescriptors,
          moduleVersions: built.split.archive.modules,
          appliedPatches: Object.fromEntries(
            Object.entries(built.withJob.appliedPatches)
              .map(([path, ids]) => [
                path,
                ids.filter((id) => selected.has(id)),
              ])
              .filter(([, ids]) => ids.length > 0),
          ),
        };
        /*
         * Moved and based in one transaction, on the head the selection was
         * prepared over: content refuses the create when the site is no
         * longer there, and nothing has moved.
         */
        const created = await serverOps.proposalsApi(
          "",
          {
            method: "POST",
            body: JSON.stringify({
              displayName,
              kind: "publish",
              patchIds,
              requestId,
              base: built.headCommitSha,
            }),
          },
          profileId,
        );
        const createdBody = PublishProposalCreated.safeParse(
          safeJson(created.body),
        );
        const createdError = ContentError.safeParse(safeJson(created.body));
        if (created.status === 409) {
          /*
           * Content refuses a base that is not the site's head -- a publish
           * landed in between, and pressing again prepares over the new one.
           * Any other refusal is content's to put in words, and again would
           * be refused the same way.
           */
          const message = createdError.success ? createdError.data.message : "";
          return /base is not the site's head/.test(message)
            ? {
                status: 409,
                json: {
                  message:
                    "The site was published while this was being prepared. Nothing was published: publish them again.",
                  headMoved: true,
                },
              }
            : {
                status: 409,
                json: {
                  message:
                    message ||
                    "The changes could not be moved into a proposal to publish them.",
                },
              };
        }
        if (created.status !== 200 || !createdBody.success) {
          return {
            status: 500,
            json: {
              message: `The changes could not be moved into a proposal to publish them (${created.status}): ${created.body.slice(0, 300)}`,
            },
          };
        }
        const proposal = createdBody.data.proposal.name;
        const saved = await serverOps.commit(
          prepared,
          `Publish selected: ${displayName}`,
          profileId as AuthorId,
          FILES_DIRECTORY,
          undefined,
          proposal,
        );
        if (saved.error) {
          return {
            status: 502,
            json: {
              message: `The changes are in a proposal, but could not be saved there: ${saved.error.message}`,
              proposal,
            },
          };
        }
        return { status: 200, json: { proposal } };
      },
    },
    "/admin/status": {
      GET: async (req) => {
        const credential = await getValBuildCredential(req.cookies);
        return {
          status: 200,
          json: {
            connected:
              Boolean(options.valBuildUrl) && credential.status === "ok",
            /*
             * How an editor signs in to Val Build here, which only the server
             * knows. NOT the stat `mode`: that says whether patches are local,
             * and a deployed memory-mode host reports `fs` while having no
             * working directory to run `val login` in. Only a developer's own
             * checkout (fs mode) signs in with `val login`.
             */
            signIn: options.mode === "fs" ? "val-login" : "studio",
          },
        };
      },
    },
    "/admin/proxy": {
      GET: (req) => adminProxy("GET", req),
      POST: (req) => adminProxy("POST", req),
      PUT: (req) => adminProxy("PUT", req),
      DELETE: (req) => adminProxy("DELETE", req),
    },
    "/profiles": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return {
            status: 401,
            json: {
              message: auth.error,
            },
          };
        }
        if (!options.project) {
          /*
           * Nobody to name, rather than an error, when the patches are local:
           * a `pnpm dev` without a project, or the demo. Profiles live in the
           * project on val.build, so without one there are none -- and a 500
           * made the Studio retry and then show an error no setting fixes.
           * A server that relays to val.build does need one.
           */
          if (serverOps.patchesAreLocal) {
            return { status: 200, json: { profiles: [] } };
          }
          return {
            status: 500,
            json: {
              message: "Project is not configured",
            },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          if (
            serverOps.patchesAreLocal &&
            authDataRes.json.errorCode === "pat-error"
          ) {
            return {
              status: 200,
              json: {
                profiles: [],
              },
            };
          }
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/profiles`;
            const upstreamRes = await fetchFresh(upstreamUrl, {
              method: "GET",
              headers,
            });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              const isAuthError =
                upstreamRes.status === 401 || upstreamRes.status === 403;
              return {
                status: isAuthError ? (401 as const) : (500 as const),
                json: {
                  message: isAuthError
                    ? `Profile authentication failed: ${upstreamRes.status} ${text}`
                    : `Profiles failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const parseRes = ProfilesResponse.safeParse(
              await upstreamRes.json(),
            );
            if (!parseRes.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse profiles response: " +
                    fromError(parseRes.error).toString(),
                },
              };
            }
            return {
              status: 200 as const,
              json: {
                profiles: parseRes.data.profiles,
              },
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error
                    ? err.message
                    : "Profiles request failed",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: {
              message: "Secret is not configured",
            },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "profiles",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
    },
    "/save": {
      POST: async (req) => saveChanges(getAuth(req.cookies), req.body),
    },

    //#region ai proxy
    "/ai/initialize": {
      POST: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 401,
            json: { message: "Project is not configured" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 401,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/ai/initialize`;
            const upstreamRes = await fetchFresh(upstreamUrl, {
              method: "POST",
              headers,
              body: JSON.stringify({}),
            });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI initialize failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const json = (await upstreamRes.json()) as {
              nonce: string;
              providers?: unknown;
              models?: unknown;
              defaultModel?: unknown;
            };
            const wsUrl =
              options.valContentUrl
                .replace(/^https:/, "wss:")
                .replace(/^http:/, "ws:") + `/v1/${options.project}/ai/connect`;
            // Forwarded as-is, minus anything that is not a string: which
            // providers are reachable is the content server's to decide, and
            // this only has to carry the answer without editorialising.
            const providers = Array.isArray(json.providers)
              ? json.providers.filter(
                  (provider): provider is string =>
                    typeof provider === "string",
                )
              : undefined;
            // Same posture as `providers`: forwarded, shape-checked, not
            // interpreted. Which models a key can reach is the content
            // server's answer to give, and a malformed entry is dropped rather
            // than allowed to sink the whole response.
            const models = Array.isArray(json.models)
              ? json.models.flatMap((entry) => {
                  if (typeof entry !== "object" || entry === null) {
                    return [];
                  }
                  const model = entry as Record<string, unknown>;
                  if (
                    typeof model.provider !== "string" ||
                    typeof model.model !== "string" ||
                    typeof model.label !== "string"
                  ) {
                    return [];
                  }
                  return [
                    {
                      provider: model.provider,
                      model: model.model,
                      label: model.label,
                      contextWindow:
                        typeof model.contextWindow === "number"
                          ? model.contextWindow
                          : null,
                    },
                  ];
                })
              : undefined;
            // The model a chat starts on until the editor picks one. The
            // content server decides it, so it can change for every project
            // without a Val upgrade; this only carries it, shape-checked.
            const defaultModel =
              typeof json.defaultModel === "object" &&
              json.defaultModel !== null &&
              "provider" in json.defaultModel &&
              "model" in json.defaultModel &&
              typeof json.defaultModel.provider === "string" &&
              typeof json.defaultModel.model === "string"
                ? {
                    provider: json.defaultModel.provider,
                    model: json.defaultModel.model,
                  }
                : null;
            return {
              status: 200 as const,
              json: {
                nonce: json.nonce,
                wsUrl,
                defaultModel,
                // Explicit, because the distinction matters and truthiness
                // is a bad way to express it: an empty array means "no
                // reachable provider", which the client must be able to tell
                // apart from an older server that reports nothing at all.
                ...(providers !== undefined ? { providers } : {}),
                ...(models !== undefined ? { models } : {}),
              },
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error ? err.message : "AI initialize error",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: { message: "Secret is not configured" },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "ai/initialize",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
    },
    "/ai/sessions": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const SessionsResponse = z.object({
              sessions: z.array(
                z.object({
                  id: z.string(),
                  name: z.string().nullable(),
                  createdAt: z.string(),
                  updatedAt: z.string(),
                  // A proposal's chats say who is in each.
                  authorIds: z.array(z.string()).optional(),
                }),
              ),
              nextCursor: z
                .object({
                  updatedAt: z.string(),
                  id: z.string(),
                })
                .nullable()
                .optional(),
            });
            const params = new URLSearchParams();
            if (req.query.limit) params.set("limit", req.query.limit);
            // In a proposal, its chats, everyone's.
            if (req.query.proposal) params.set("proposal", req.query.proposal);
            if (req.query.cursor_updatedAt) {
              params.set("cursor_updatedAt", req.query.cursor_updatedAt);
            }
            if (req.query.cursor_id) {
              params.set("cursor_id", req.query.cursor_id);
            }
            const qs = params.toString();
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/ai/sessions${qs ? `?${qs}` : ""}`;
            const upstreamRes = await fetchFresh(upstreamUrl, { headers });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI sessions failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const json = SessionsResponse.safeParse(await upstreamRes.json());
            if (!json.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse AI sessions response: " +
                    fromError(json.error).toString(),
                },
              };
            }
            return { status: 200 as const, json: json.data };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error ? err.message : "AI sessions error",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: { message: "Secret is not configured" },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "ai/sessions",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
      PATCH: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const pathParts = (req.path || "").split("/").filter(Boolean);
        const sessionId = pathParts[0];
        if (!sessionId) {
          return {
            status: 500,
            json: { message: "Missing sessionId in path" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/ai/sessions/${encodeURIComponent(sessionId)}`;
            const upstreamRes = await fetchFresh(upstreamUrl, {
              method: "PATCH",
              headers,
              body: JSON.stringify({ name: req.body.name }),
            });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI session rename failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            return {
              status: 200 as const,
              json: {} as Record<string, never>,
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error
                    ? err.message
                    : "AI session rename error",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: { message: "Secret is not configured" },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "ai/sessions/rename",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
    },
    "/ai/messages": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const pathParts = (req.path || "").split("/").filter(Boolean);
        const sessionId = pathParts[0];
        if (!sessionId) {
          return {
            status: 500,
            json: { message: "Missing sessionId in path" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const SessionMessagesResponse = z.object({
              messages: z.array(
                z.object({
                  role: z.string(),
                  content: AIMessageContent,
                  // Who asked, on a user message.
                  authorId: z.string().nullable().optional(),
                  // The tools that question's turn called.
                  toolCalls: AIToolCallSummaries,
                }),
              ),
              nextCursor: z
                .object({
                  updatedAt: z.string(),
                  id: z.string(),
                })
                .nullable()
                .optional(),
            });
            const params = new URLSearchParams();
            if (req.query.limit) params.set("limit", req.query.limit);
            if (req.query.cursor_updatedAt)
              params.set("cursor_updatedAt", req.query.cursor_updatedAt);
            if (req.query.cursor_id)
              params.set("cursor_id", req.query.cursor_id);
            const qs = params.toString();
            const upstreamUrl =
              `${options.valContentUrl}/v1/${options.project}/ai/sessions/${encodeURIComponent(sessionId)}/messages` +
              (qs ? `?${qs}` : "");
            const upstreamRes = await fetchFresh(upstreamUrl, { headers });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI session messages failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const json = SessionMessagesResponse.safeParse(
              await upstreamRes.json(),
            );
            if (!json.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse AI session messages response: " +
                    fromError(json.error).toString(),
                },
              };
            }
            return { status: 200 as const, json: json.data };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error
                    ? err.message
                    : "AI session messages error",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: { message: "Secret is not configured" },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "ai/sessions/messages",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
    },
    "/ai/transcript": {
      GET: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const sessionId = (req.path || "").split("/").filter(Boolean)[0];
        if (!sessionId) {
          return {
            status: 500,
            json: { message: "Missing sessionId in path" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        const execFetch = async (headers: HeadersInit) => {
          try {
            const upstreamRes = await fetchFresh(
              `${options.valContentUrl}/v1/${options.project}/ai/sessions/${encodeURIComponent(sessionId)}/transcript`,
              { headers },
            );
            if (upstreamRes.status === 404) {
              // A content service from before the transcript: the Studio
              // reads `/ai/messages` instead.
              return {
                status: 404 as const,
                json: { message: "No transcript for this chat" },
              };
            }
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI session transcript failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const json = z
              .object({
                complete: z.boolean(),
                entries: z.array(z.unknown()),
              })
              .safeParse(await upstreamRes.json());
            if (!json.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse AI session transcript: " +
                    fromError(json.error).toString(),
                },
              };
            }
            // Entry by entry: one this version cannot read (a kind added
            // later) is left out, and the rest is still shown. A chat that
            // lost an entry that way is not the whole chat any more.
            const entries = json.data.entries.flatMap((entry) => {
              const parsed = AITranscriptEntry.safeParse(entry);
              return parsed.success ? [parsed.data] : [];
            });
            return {
              status: 200 as const,
              json: {
                complete:
                  json.data.complete &&
                  entries.length === json.data.entries.length,
                entries,
              },
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error
                    ? err.message
                    : "AI session transcript error",
              },
            };
          }
        };
        if (serverOps.patchesAreLocal) {
          return execFetch(
            getProfileAuthHeaders(authData, null, "application/json"),
          );
        }
        if (!options.valSecret) {
          return {
            status: 500,
            json: { message: "Secret is not configured" },
          };
        }
        return withAuth(
          verifyJwt,
          options.valSecret,
          cookies,
          "ai/sessions/transcript",
          (data) => {
            return execFetch(
              getProfileAuthHeaders(authData, data, "application/json"),
            );
          },
        );
      },
    },
    "/ai/session-image-to-patch-file": {
      POST: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        let headers: HeadersInit;
        if (serverOps.patchesAreLocal) {
          headers = getProfileAuthHeaders(authData, null, "application/json");
        } else {
          if (!("id" in auth) || !auth.id) {
            return {
              status: 401 as const,
              json: { message: "Unauthorized" },
            };
          }
          headers = getProfileAuthHeaders(
            authData,
            { sub: auth.id },
            "application/json",
          );
        }
        const execFetch = async () => {
          try {
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/patches/${encodeURIComponent(req.body.patchId)}/files/from-session-file`;
            const upstreamRes = await fetchFresh(upstreamUrl, {
              method: "POST",
              headers,
              body: JSON.stringify({
                files: req.body.files.map((f) => ({
                  filePath: f.filePath,
                  key: f.key,
                  ...(f.isRemote !== undefined ? { isRemote: f.isRemote } : {}),
                })),
              }),
            });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              let upstreamJson: {
                message?: string;
                details?: { availableKeys?: string[] };
              } | null = null;
              try {
                upstreamJson = JSON.parse(text);
              } catch {
                upstreamJson = null;
              }
              if (upstreamRes.status === 400 && upstreamJson) {
                return {
                  status: 400 as const,
                  json: {
                    message:
                      upstreamJson.message ??
                      `AI session image to patch failed: ${text}`,
                    ...(upstreamJson.details
                      ? { details: upstreamJson.details }
                      : {}),
                  },
                };
              }
              return {
                status: 500 as const,
                json: {
                  message: `AI session image to patch failed: ${upstreamRes.status} ${upstreamJson?.message ?? text}`,
                },
              };
            }
            const rawUpstreamJson = await upstreamRes.json();
            const UpstreamResponse = z.object({
              patchId: z.string(),
              files: z.array(
                z.object({
                  filePath: z.string(),
                  metadata: z.object({
                    width: z.number(),
                    height: z.number(),
                    mimeType: z.string(),
                  }),
                  sha256: z.string().optional(),
                }),
              ),
            });
            const json = UpstreamResponse.safeParse(rawUpstreamJson);
            if (!json.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse AI session image patch response: " +
                    fromError(json.error).toString(),
                },
              };
            }
            if (json.data.patchId !== req.body.patchId) {
              return {
                status: 500 as const,
                json: {
                  message: `AI session image to patch upstream returned mismatched patchId: expected '${req.body.patchId}', got '${json.data.patchId}'`,
                },
              };
            }
            // Deliberately `ValOpsFS` and not `patchesAreLocal`: this writes
            // BYTES into a patch directory, which is a thing only the fs store
            // has. A local store without local binary files (ValOpsMemory, which
            // uses Val's remote files) skips it, and the draft image is served
            // from the content host rather than mirrored.
            // The hash a remote ref names, where the content service did not
            // say: the fs branch below has the bytes in hand, so it is free.
            const sha256ByFilePath = new Map<string, string>();
            if (isFsOps(serverOps)) {
              // Mirror the binaries from the content host into local patch
              // storage so /files?patch_id=... can serve them. Match upstream
              // entries to client-provided keys by filePath.
              const keysByFilePath = new Map(
                req.body.files.map((f) => [f.filePath, f.key]),
              );
              for (const file of json.data.files) {
                const sessionKey = keysByFilePath.get(file.filePath);
                if (!sessionKey) {
                  return {
                    status: 500 as const,
                    json: {
                      message: `AI session image to patch: upstream returned file '${file.filePath}' which was not in the request`,
                    },
                  };
                }
                const downloadUrl = `${options.valContentUrl}/v1/${options.project}/ai/images?key=${encodeURIComponent(sessionKey)}`;
                let binaryRes: Response;
                try {
                  binaryRes = await fetchFresh(downloadUrl, { headers });
                } catch (err) {
                  return {
                    status: 500 as const,
                    json: {
                      message: `Could not download AI session image '${file.filePath}' from content host: ${err instanceof Error ? err.message : String(err)}`,
                    },
                  };
                }
                if (!binaryRes.ok) {
                  return {
                    status: 500 as const,
                    json: {
                      message: `Could not download AI session image '${file.filePath}' from content host: ${binaryRes.status} ${binaryRes.statusText}`,
                    },
                  };
                }
                // Bytes straight through. This used to base64 the buffer,
                // wrap it in a data: URL, and hand that to a method whose first
                // act was to unwrap it again - ceremony to satisfy a convention
                // that no longer exists.
                const bytes = new Uint8Array(await binaryRes.arrayBuffer());
                sha256ByFilePath.set(
                  file.filePath,
                  Internal.getSHA256Hash(bytes),
                );
                const type: "image" | "file" =
                  file.metadata.mimeType.startsWith("image/")
                    ? "image"
                    : "file";
                const saveRes = await serverOps.saveBinaryFileFromPatch(
                  file.filePath,
                  req.body.parentRef,
                  req.body.patchId,
                  bytes,
                  file.metadata.mimeType,
                  type,
                  file.metadata,
                );
                if (saveRes.error) {
                  return {
                    status: 500 as const,
                    json: {
                      message: `Could not save AI session image '${file.filePath}' to local patch storage: ${saveRes.error.message}`,
                    },
                  };
                }
              }
            }
            return {
              status: 200 as const,
              json: {
                patchId: req.body.patchId,
                files: json.data.files.map((file) => {
                  const sha256 =
                    file.sha256 ?? sha256ByFilePath.get(file.filePath);
                  return sha256 !== undefined ? { ...file, sha256 } : file;
                }),
              },
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error
                    ? err.message
                    : "AI session image to patch error",
              },
            };
          }
        };
        return execFetch();
      },
    },
    "/ai/images": {
      PATCH: async (req) => {
        const cookies = req.cookies;
        const auth = getAuth(cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        if (!options.project) {
          return {
            status: 500,
            json: { message: "Project is not configured" },
          };
        }
        const authDataRes = await getRemoteFileAuth();
        if (authDataRes.status !== 200) {
          return {
            status: 500,
            json: {
              message: authDataRes.json.message,
            },
          };
        }
        const authData = authDataRes.json.remoteFileAuth;
        let headers: HeadersInit;
        if (serverOps.patchesAreLocal) {
          headers = getProfileAuthHeaders(authData, null, "application/json");
        } else {
          if (!("id" in auth) || !auth.id) {
            return {
              status: 401 as const,
              json: { message: "Unauthorized" },
            };
          }
          headers = getProfileAuthHeaders(
            authData,
            { sub: auth.id },
            "application/json",
          );
        }
        const execFetch = async () => {
          try {
            const upstreamUrl = `${options.valContentUrl}/v1/${options.project}/ai/images`;
            const upstreamRes = await fetchFresh(upstreamUrl, {
              method: "PATCH",
              headers,
              body: JSON.stringify({
                key: req.body.key,
                metadata: req.body.metadata,
                contentType: req.body.contentType,
              }),
            });
            if (!upstreamRes.ok) {
              const text = await upstreamRes.text();
              return {
                status: 500 as const,
                json: {
                  message: `AI images patch failed: ${upstreamRes.status} ${text}`,
                },
              };
            }
            const UpstreamResponse = z.object({
              key: z.string(),
            });
            const json = UpstreamResponse.safeParse(await upstreamRes.json());
            if (!json.success) {
              return {
                status: 500 as const,
                json: {
                  message:
                    "Could not parse AI images patch response: " +
                    fromError(json.error).toString(),
                },
              };
            }
            return {
              status: 200 as const,
              json: {
                key: json.data.key,
              },
            };
          } catch (err) {
            return {
              status: 500 as const,
              json: {
                message:
                  err instanceof Error ? err.message : "AI images patch error",
              },
            };
          }
        };
        return execFetch();
      },
    },

    //#region files
    // #region history
    "/history/commits": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const res = await serverOps.listCommits(req.query.branch, {
          limit: req.query.limit,
          cursor: req.query.cursor,
        });
        if (result.isErr(res)) {
          return historyErrorResponse(res.error);
        }
        return {
          status: 200,
          json: res.value,
          // The head moves, so a listing is never reusable.
          headers: { "Cache-Control": "no-store" },
        };
      },
    },
    "/history/commit": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const res = await getHistoricalPatchSet(
          serverOps,
          req.query.commit_sha,
        );
        if (result.isErr(res)) {
          return historyErrorResponse(res.error);
        }
        /*
         * Immutable ONLY when nothing in the answer was transient.
         *
         * What a commit recorded cannot change, so a clean answer is reusable
         * forever - that is what makes comparing many commits cheap. But a
         * module marked `unavailable` means a blob fetch failed, and a warning
         * means an entry read against GitHub did; both can succeed on the next
         * try. Cached for a year, one flaky read would become "nothing was
         * recorded for this module" for the rest of the session and beyond.
         *
         * `private`, not `public`: this route is behind the session cookie, and
         * a shared cache holding it would hand one project's module sources to
         * whoever asked next. The browser's own cache is where the reuse was
         * wanted anyway.
         */
        const settled =
          res.value.warnings.length === 0 &&
          Object.values(res.value.modules).every(
            (module) => module.failures.length === 0,
          );
        return {
          status: 200,
          json: res.value,
          headers: {
            "Cache-Control": settled
              ? "private, max-age=31536000, immutable"
              : "no-store",
          },
        };
      },
    },
    "/history/module": {
      GET: async (req) => {
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const res = await getModuleAtCommit(
          serverOps,
          req.query.commit_sha,
          req.query.module_file_path as ModuleFilePath,
        );
        if (result.isErr(res)) {
          return historyErrorResponse(res.error);
        }
        // Immutable only when the answer settled — a module reported
        // unavailable means a blob fetch failed and may succeed next time, and
        // caching that for a year turns one flaky read into a permanent gap.
        const settled = res.value === null || res.value.failures.length === 0;
        return {
          status: 200,
          json: {
            moduleFilePath: req.query.module_file_path,
            module: res.value,
          },
          headers: {
            "Cache-Control": settled
              ? "private, max-age=31536000, immutable"
              : "no-store",
          },
        };
      },
    },
    "/history/json": {
      GET: async (req) => {
        // Authenticated, for the reasons on /history/files below.
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        // It parses a `.val.ts` with the TypeScript compiler, which reaches
        // the server through its platform rather than an import: see
        // `ValServerPlatform.typescript` and `patch/ts/publishKit.ts`.
        if (!platform.typescript) {
          return {
            status: 400,
            json: {
              message:
                "This server cannot read a .val.json entry at a commit: it runs without the TypeScript compiler, which reading one needs. History is read from a Val server on Node.",
            },
          };
        }
        const { getJsonEntryAtCommit } = await platform.typescript();
        const res = await getJsonEntryAtCommit(
          serverOps,
          req.query.commit_sha,
          req.query.path as ModuleFilePath,
          req.query.key,
        );
        if (result.isErr(res)) {
          return historyErrorResponse(res.error);
        }
        return {
          status: 200,
          json: {
            path: req.query.path as ModuleFilePath,
            key: req.query.key,
            content: res.value,
          },
        };
      },
    },
    "/history/files": {
      GET: async (req) => {
        /*
         * Authenticated, unlike /files.
         *
         * This used to reason "same as /files" and that was wrong twice over.
         * /files is open because a `patch_id` is an unguessable UUID standing
         * in for a credential, and because it HAS to be: a draft image is
         * fetched by the app's own backend during Next image optimisation,
         * backend-to-backend, with no cookies to send.
         *
         * A commit sha is not a secret - it is in `git log`, in the GitHub UI,
         * on every PR - so the first argument does not transfer. And nothing
         * fetches this server-side; both callers are the Studio in a browser
         * that has the session cookie (the history pane's <img>, and
         * stageRestore's fetch, both same-origin so the cookie goes). So the
         * second does not either, and there is nothing to trade away by
         * asking.
         */
        const auth = getAuth(req.cookies);
        if (auth.error) {
          return { status: 401, json: { message: auth.error } };
        }
        const res = await serverOps.getFileAtCommit(
          req.query.commit_sha,
          req.query.path,
          req.query.remote === "true",
        );
        if (result.isErr(res)) {
          const response = historyErrorResponse(res.error);
          // The stream branch of this route's response union has no json, so
          // narrow to the shapes it does allow.
          if (response.status === 401 || response.status === 404) {
            return response;
          }
          return { status: 400, json: response.json };
        }
        return {
          status: 200,
          headers: {
            "Content-Type":
              guessMimeTypeFromPath(req.query.path) ??
              "application/octet-stream",
            // A file at a fixed commit cannot change.
            "Cache-Control": "public, max-age=31536000, immutable",
          },
          body: bufferToReadableStream(res.value),
        };
      },
    },
    // #endregion history
    "/files": {
      GET: async (req) => {
        const query = req.query;
        const filePath = req.path;
        // NOTE: no auth here since you would need the patch_id to get something that is not published.
        // For everything that is published, well they are already public so no auth required there...
        // We could imagine adding auth just to be a 200% certain,
        // However that won't work since images are requested by the nextjs backend as a part of image optimization (again: as an example) which is a backend-to-backend op (no cookies, ...).
        // So: 1) patch ids are not possible to guess (but possible to brute force)
        //     2) the process of shimming a patch into the frontend would be quite challenging (so just trying out this attack would require a lot of effort)
        //     3) the benefit an attacker would get is an image that is not yet published (i.e. most cases: not very interesting)
        // Thus: attack surface + ease of attack + benefit = low probability of attack
        // If we couldn't argue that patch ids are secret enough, then this would be a problem.
        // Note that /history/files, which looks like the same endpoint, IS
        // authenticated: its token is a commit sha, which is published, and
        // nothing fetches it backend-to-backend. Neither half of the argument
        // above transfers. See architecture/media.md, "Why /files has no auth,
        // and /history/files does".
        // Media and nothing else. This route has no auth (above), so what it
        // serves is decided by the path: a file under /public, which the site
        // serves anyway, or a draft of one. Without this it answered any path
        // in the project -- `.env`, the source -- and in http mode asked the
        // content service for it with the project's api key.
        if (!isPublicFilePath(filePath)) {
          return {
            status: 404,
            json: {
              message: "File not found",
            },
          };
        }
        const remote = query.remote === "true";
        const patchId = query.patch_id;
        if (!patchId && isHttpOps(serverOps) && remote) {
          Internal.log.error(
            `Remote file: ${filePath} requested without patch id. This is most likely a bug in Val.`,
          );
        }
        // Opened, not read: a video is seeked in by many small ranges, and
        // only the asked-for bytes are read where the mode can (fs).
        const opened = await serverOps.openBinaryFile(
          filePath,
          patchId ? { patchId: patchId as PatchId, remote } : null,
        );
        if (!opened) {
          return {
            status: 404,
            json: {
              message: "File not found",
            },
          };
        }
        // A DRAFT playlist names files that are drafts too, at URLs that only
        // resolve once published. See `rewriteDraftPlaylist`. Playlists are
        // small, so one is read whole to be rewritten.
        const file =
          patchId && isHlsPlaylistPath(filePath)
            ? bufferReader(
                utf8ToBytes(
                  rewriteDraftPlaylist(
                    bytesToUtf8(await opened.read(0, opened.size - 1)),
                    { playlistPath: filePath, patchId, remote },
                  ),
                ),
              )
            : opened;
        const headers = {
          // TODO: we could use ETag and return 304 instead
          // From the extension, published or draft: a `<video>` and an HLS
          // player both decide what they are holding by it, and it used to be
          // set for drafts only.
          "Content-Type":
            Internal.filenameToMimeType(filePath) || "application/octet-stream",
          // TODO: a file requested with a patch_id is immutable for that
          // patch, so it could be served "public, max-age=20000, immutable"
          // instead. There used to be a `cacheControl` variable here for
          // that, but its only assignment was commented out, so every
          // response has always taken the revalidate branch.
          "Cache-Control": "public, max-age=0, must-revalidate",
          "Accept-Ranges": "bytes",
        };
        const range = parseRangeHeader(req.headers.range, file.size);
        if (range.kind === "unsatisfiable") {
          return {
            status: 416,
            headers: { ...headers, "Content-Range": `bytes */${file.size}` },
            json: {
              message: `Range not satisfiable: ${req.headers.range}`,
            },
          };
        }
        if (range.kind === "range") {
          const slice = await file.read(range.start, range.end);
          return {
            status: 206,
            headers: {
              ...headers,
              "Content-Range": `bytes ${range.start}-${range.end}/${file.size}`,
              "Content-Length": String(slice.length),
            },
            body: bufferToReadableStream(slice),
          };
        }
        const body =
          file.size === 0
            ? new Uint8Array(0)
            : await file.read(0, file.size - 1);
        return {
          status: 200,
          headers: { ...headers, "Content-Length": String(body.length) },
          body: bufferToReadableStream(body),
        };
      },
    },
  };
  // The router asks a request's session through this, to refuse a
  // read-only one what a draft page does not read (`readOnlySession.ts`).
  setSessionReader(routes, (cookie) =>
    getAuth(cookie === undefined ? {} : { [VAL_SESSION_COOKIE]: cookie }),
  );
  return { routes, proposalsApiAs };
};

export const ValServer = (
  ...args: Parameters<typeof valServerParts>
): ServerOf<Api> => valServerParts(...args).routes;

/**
 * The proposals API as one established person -- who, the caller has
 * already decided -- reached without HTTP: what the app's MCP code tools
 * call (`@valbuild/mcp`), and the same functions the Studio's
 * `/proposals-api` route calls, so a write in code mode is saved first or
 * refused for either. Paths are as the route takes them: `""` to list or
 * create, `/<name>` for one, `/<name>/files` and so on.
 */
export type ValServerProposalsApi = {
  get(path: string): Promise<{ status: number; json: unknown }>;
  post(path: string, body: unknown): Promise<{ status: number; json: unknown }>;
  patch(
    path: string,
    body: unknown,
  ): Promise<{ status: number; json: unknown }>;
};

/**
 * {@link ValServerProposalsApi} for `profileId`, from a server built as
 * `createValServer` builds the API's: the same options, so it shares the
 * process's runtime (`valRuntime`) with the API and the readers.
 *
 * `profileId` must be one the caller VERIFIED -- the `sub` of an access
 * token whose signature it checked -- never one it was handed: content
 * takes the app's key as the project's word for who is asking.
 */
export function valServerProposalsApi(
  valModules: ValModules,
  options: ValServerConfig,
  platform: ValServerPlatform,
): (profileId: AuthorId) => ValServerProposalsApi {
  return valServerParts(valModules, options, NO_DRAFT_MODE, platform)
    .proposalsApiAs;
}

/** Callbacks for a server that never answers a browser: no draft mode. */
const NO_DRAFT_MODE: ValServerCallbacks = {
  isEnabled: async () => false,
  onEnable: async () => {},
  onDisable: async () => {},
};

export type ValServerCallbacks = {
  isEnabled: () => Promise<boolean>;
  /**
   * Turn draft mode on for this browser.
   *
   * `expires` is when the session it was turned on for runs out, when there
   * is one: draft mode should last as long, not until the browser closes.
   * See {@link enableCookieUntil}.
   */
  onEnable: (success: boolean, options?: { expires?: Date }) => Promise<void>;
  onDisable: (success: boolean) => Promise<void>;
};

function verifyCallbackReq(
  stateCookie: string | undefined,
  queryParams: Record<string, unknown>,
):
  | {
      success: { code: string; redirect_uri?: string };
      error: null;
    }
  | { success: false; error: string } {
  if (typeof stateCookie !== "string") {
    return { success: false, error: "No state cookie" };
  }

  const { code, state: tokenFromQuery } = queryParams;

  if (typeof code !== "string") {
    return { success: false, error: "No code query param" };
  }
  if (typeof tokenFromQuery !== "string") {
    return { success: false, error: "No state query param" };
  }

  const { success: cookieStateSuccess, error: cookieStateError } =
    getStateFromCookie(stateCookie);

  if (cookieStateError !== null) {
    return { success: false, error: cookieStateError };
  }

  if (cookieStateSuccess.token !== tokenFromQuery) {
    return { success: false, error: "Invalid state token" };
  }

  return {
    success: { code, redirect_uri: cookieStateSuccess.redirect_to },
    error: null,
  };
}

type StateCookie = {
  redirect_to: string;
  token: string;
};

function getStateFromCookie(stateCookie: string):
  | {
      success: StateCookie;
      error: null;
    }
  | { success: false; error: string } {
  try {
    const decoded = bytesToUtf8(base64ToBytes(stateCookie));
    const parsed = JSON.parse(decoded) as unknown;

    if (!parsed) {
      return {
        success: false,
        error: "Invalid state cookie: could not parse",
      };
    }
    if (typeof parsed !== "object") {
      return {
        success: false,
        error: "Invalid state cookie: parsed object is not an object",
      };
    }
    if ("token" in parsed && "redirect_to" in parsed) {
      const { token, redirect_to } = parsed;
      if (typeof token !== "string") {
        return {
          success: false,
          error: "Invalid state cookie: no token in parsed object",
        };
      }
      if (typeof redirect_to !== "string") {
        return {
          success: false,
          error: "Invalid state cookie: no redirect_to in parsed object",
        };
      }
      return {
        success: {
          token,
          redirect_to,
        },
        error: null,
      };
    } else {
      return {
        success: false,
        error: "Invalid state cookie: no token or redirect_to in parsed object",
      };
    }
  } catch (err) {
    return {
      success: false,
      error: "Invalid state cookie: could not parse",
    };
  }
}

async function createJsonError(fetchRes: Response): Promise<ValServerError> {
  if (fetchRes.headers.get("Content-Type")?.includes("application/json")) {
    const json = z
      .object({
        message: z.string(),
      })
      .safeParse(await fetchRes.json());
    if (json.success) {
      return {
        status: fetchRes.status as ValServerErrorStatus,
        json: json.data,
      };
    } else {
      const message = getErrorMessageFromUnknownJson(json, "Unknown error");
      return {
        status: fetchRes.status as ValServerErrorStatus,
        json: {
          message: message,
          ...json,
        },
      };
    }
  }
  Internal.log.error(
    "Unexpected failure (did not get a json) - Val down?",
    fetchRes.status,
    await fetchRes.text(),
  );
  return {
    status: fetchRes.status as ValServerErrorStatus,
    json: {
      message: "Unexpected failure (did not get a json) - Val down?",
    },
  };
}

function createStateCookie(state: StateCookie): string {
  return bytesToBase64(utf8ToBytes(JSON.stringify(state)));
}

const ValAppJwtPayload = z.object({
  sub: z.string(),
  exp: z.number(),
  project: z.string(),
  org: z.string(),
});
type ValAppJwtPayload = z.infer<typeof ValAppJwtPayload>;

async function withAuth<T>(
  verifyJwt: (token: string, secretKey: string) => JwtResult,
  secret: string,
  cookies: ValCookies<VAL_SESSION_COOKIE>,
  errorMessageType: string,
  handler: (data: IntegratedServerJwtPayload) => Promise<T>,
): Promise<
  | {
      status: 401;
      json: {
        message: string;
        details?: unknown;
      };
    }
  | {
      status: 500;
      json: {
        message: string;
      };
    }
  | T
> {
  const cookie = cookies[VAL_SESSION_COOKIE];
  if (typeof cookie === "string") {
    const verifiedToken = verifyJwt(cookie, secret);
    if (!verifiedToken.success) {
      return {
        status: 401 as const,
        json: {
          message: sessionErrorMessage(verifiedToken.reason),
          details: verifiedToken.reason,
        },
      };
    }
    const verification = IntegratedServerJwtPayload.safeParse(
      verifiedToken.data,
    );
    if (!verification.success) {
      return {
        status: 401 as const,
        json: {
          message: "Session invalid. You will need to login again.",
          details: fromError(verification.error).toString(),
        },
      };
    }
    return handler(verification.data).catch((err) => {
      Internal.log.error(`Failed while processing: ${errorMessageType}`, err);
      return {
        status: 500 as const,
        json: {
          message: err.message,
        },
      };
    });
  } else {
    return {
      status: 401 as const,
      json: {
        message: "Login required",
        details: {
          reason: "Cookie not found",
        },
      },
    };
  }
}

function getProfileAuthHeaders(
  auth: { apiKey: string } | { pat: string },
  data: { sub: string } | null,
  type: "application/json",
): Record<string, string> {
  if ("pat" in auth) {
    return {
      ...VAL_CLIENT_HEADERS,
      "x-val-pat": auth.pat,
      "Content-Type": type,
    };
  }
  if ("apiKey" in auth && data) {
    return {
      ...getAuthHeaders(auth.apiKey, type),
      "x-val-profile-id": data.sub,
    };
  }
  throw new Error("Invalid auth");
}

function getAuthHeaders(
  token: string,
  type?: "application/json" | "application/json-patch+json",
): Record<string, string> {
  if (!type) {
    return {
      ...VAL_CLIENT_HEADERS,
      Authorization: `Bearer ${token}`,
    };
  }
  return {
    ...VAL_CLIENT_HEADERS,
    "Content-Type": type,
    Authorization: `Bearer ${token}`,
  };
}

export const ENABLE_COOKIE_VALUE = {
  value: "true",
  options: {
    httpOnly: false,
    sameSite: "lax",
  },
} as const;

/**
 * `val_enable`, for as long as the session it was turned on for.
 *
 * Signing in, and turning preview on while signed in, set it to run out with
 * `val_session`. Without an `Expires` it went with the browser while the
 * session stayed: after a restart the editor was signed in but not enabled,
 * and the page in the canvas mounted no Val code, could not answer, and was
 * loaded again through `/enable` after `ANSWER_TIMEOUT_MS`. With no session
 * to follow (fs mode), it is the browser's, as before.
 */
function enableCookieUntil(expires: Date | undefined): {
  value: "true";
  options: { httpOnly: false; sameSite: "lax"; expires?: Date };
} {
  return {
    value: ENABLE_COOKIE_VALUE.value,
    options: {
      ...ENABLE_COOKIE_VALUE.options,
      ...(expires !== undefined ? { expires } : {}),
    },
  };
}

/** What `onEnable` is told: when the caller's session runs out, if it does. */
function enableOptionsFor(auth: SessionAuth): { expires?: Date } {
  return "exp" in auth && typeof auth.exp === "number"
    ? { expires: new Date(auth.exp * 1000) }
    : {};
}
const chunkSize = 1024 * 1024;

/**
 * Turn a HistoryError into the HTTP answer it deserves.
 *
 * The `kind` travels in the body alongside the message, because the Studio
 * decides what to OFFER from it - "cannot restore this field" and "cannot
 * restore this module at all" are different affordances, and a rendered string
 * cannot be told apart.
 */
function historyErrorResponse(
  error: HistoryError,
):
  | { status: 401; json: { message: string } }
  | { status: 404; json: { message: string } }
  | { status: 400; json: { message: string; kind?: string } }
  | { status: 500; json: { message: string; kind?: string } } {
  const message = historyErrorMessage(error);
  switch (error.kind) {
    case "commit-not-found":
      return { status: 404, json: { message } };
    case "not-supported-in-fs-mode":
      // Not an error in the request - this deployment simply has no history
      // service. 400 rather than 500 so it does not read as a bug.
      return { status: 400, json: { message, kind: error.kind } };
    default:
      return { status: 500, json: { message, kind: error.kind } };
  }
}

export function bufferToReadableStream(buffer: Uint8Array) {
  const stream = new ReadableStream({
    start(controller) {
      let offset = 0;
      while (offset < buffer.length) {
        const chunk = buffer.subarray(offset, offset + chunkSize);
        controller.enqueue(chunk);
        offset += chunkSize;
      }
      controller.close();
    },
  });
  return stream;
}
export function getRedirectUrl(
  query: { redirect_to?: string | undefined },
  overrideHost: string | undefined,
): string | { status: 400; json: { message: string } } {
  if (typeof query.redirect_to !== "string") {
    return {
      status: 400,
      json: {
        message: "Missing redirect_to query param",
      },
    };
  }
  if (overrideHost) {
    return (
      overrideHost + "?redirect_to=" + encodeURIComponent(query.redirect_to)
    );
  }
  return query.redirect_to;
}

// https://developer.mozilla.org/en-US/docs/Web/HTTP/Basics_of_HTTP/MIME_types/Common_types
const COMMON_MIME_TYPES: Record<string, string> = {
  aac: "audio/aac",
  abw: "application/x-abiword",
  arc: "application/x-freearc",
  avif: "image/avif",
  avi: "video/x-msvideo",
  azw: "application/vnd.amazon.ebook",
  bin: "application/octet-stream",
  bmp: "image/bmp",
  bz: "application/x-bzip",
  bz2: "application/x-bzip2",
  cda: "application/x-cdf",
  csh: "application/x-csh",
  css: "text/css",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  eot: "application/vnd.ms-fontobject",
  epub: "application/epub+zip",
  gz: "application/gzip",
  gif: "image/gif",
  htm: "text/html",
  html: "text/html",
  ico: "image/vnd.microsoft.icon",
  ics: "text/calendar",
  jar: "application/java-archive",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript",
  json: "application/json",
  jsonld: "application/ld+json",
  mid: "audio/midi",
  midi: "audio/midi",
  mjs: "text/javascript",
  mp3: "audio/mpeg",
  mp4: "video/mp4",
  mpeg: "video/mpeg",
  mpkg: "application/vnd.apple.installer+xml",
  odp: "application/vnd.oasis.opendocument.presentation",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odt: "application/vnd.oasis.opendocument.text",
  oga: "audio/ogg",
  ogv: "video/ogg",
  ogx: "application/ogg",
  opus: "audio/opus",
  otf: "font/otf",
  png: "image/png",
  pdf: "application/pdf",
  php: "application/x-httpd-php",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  rar: "application/vnd.rar",
  rtf: "application/rtf",
  sh: "application/x-sh",
  svg: "image/svg+xml",
  tar: "application/x-tar",
  tif: "image/tiff",
  tiff: "image/tiff",
  ts: "video/mp2t",
  ttf: "font/ttf",
  txt: "text/plain",
  vsd: "application/vnd.visio",
  wav: "audio/wav",
  weba: "audio/webm",
  webm: "video/webm",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
  xhtml: "application/xhtml+xml",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xml: "application/xml",
  xul: "application/vnd.mozilla.xul+xml",
  zip: "application/zip",
  "3gp": "video/3gpp; audio/3gpp if it doesn't contain video",
  "3g2": "video/3gpp2; audio/3gpp2 if it doesn't contain video",
  "7z": "application/x-7z-compressed",
};

export function guessMimeTypeFromPath(filePath: string): string | null {
  const fileExt = filePath.split(".").pop();
  if (fileExt) {
    return COMMON_MIME_TYPES[fileExt.toLowerCase()] || null;
  }
  return null;
}

function getIsRemoteRequired(
  schemas: Record<ModuleFilePath, Schema<SelectorSource>>,
): boolean {
  for (const moduleFilePathS in schemas) {
    const moduleFilePath = moduleFilePathS as ModuleFilePath;
    const schema = schemas[moduleFilePath]["executeSerialize"]();
    const isRemoteRequired = hasRemoteFileSchema(schema);
    if (isRemoteRequired) {
      return true;
    }
  }
  return false;
}

/**
 * What a tab builds a job from: this deployment's embedded source, the
 * commits since it (as though pending: together they are the branch's head),
 * and the job's own pending changes on top. Managed and connected alike.
 *
 * `split.archive` is the managed job's archive; a connected job's archive is
 * the push's, made from its own changes alone, by the caller.
 */
async function buildSourcesOf(
  platform: ValServerPlatform,
  serverOps: ValOpsHttp,
  patchIds: string[],
  commit: CommitSha | undefined,
  /**
   * Read the job's binary files back for a build. Off for a caller that only
   * commits what was prepared, which names the files rather than carrying them.
   */
  options: { binaries: boolean } = { binaries: true },
): Promise<
  | { status: 409 | 500; json: { message: string } }
  | {
      split: ReturnType<typeof splitJobPrepare>;
      /** The job's content, prepared: what a save of the job commits. */
      withJob: PreparedCommit;
      /** The branch's head the commits it was prepared over reach, at the least. */
      headCommitSha: string | null | undefined;
      sourceFiles: Record<string, string | null>;
      binaryFiles: Record<string, string>;
      binaryFilesUnread: string[];
    }
> {
  const chain = await serverOps.fetchPatches({
    patchIds: undefined,
    excludePatchOps: false,
  });
  if (chain.error) {
    return { status: 500, json: { message: chain.error.message } };
  }
  /*
   * The job's content, in two steps from this build's embedded source.
   *
   * The commits since this build, as though pending, are the branch's head. The
   * job's pending changes on top of them are its content: whatever was applied
   * since the job started came out of its own changes (valbuild/home
   * docs/technical/publishing.md, "A publish job"), and were that ever not so,
   * the seal would restart the job rather than publish it. Chain order, both
   * times.
   */
  const job = new Set<string>(patchIds);
  const committed = chain.patches
    .filter((patch) => patch.appliedAt !== null)
    .map((patch) => ({ ...patch, appliedAt: null }));
  const pending = chain.patches.filter(
    (patch) => patch.appliedAt === null && job.has(patch.patchId),
  );
  const known = new Set<string>(chain.patches.map((patch) => patch.patchId));
  const gone = patchIds.filter((id) => !known.has(id));
  if (gone.length > 0) {
    return {
      status: 409,
      json: {
        message: `This publish's changes are no longer all there (${gone.length} discarded).`,
      },
    };
  }
  const prepareOf = (patches: typeof chain.patches) =>
    serverOps.prepare({
      ...serverOps.analyzePatches(patches, chain.commits, commit),
      ...chain,
      patches,
    });
  const chainOnly = await prepareOf(committed);
  const withJob = await prepareOf([...committed, ...pending]);
  if (chainOnly.hasErrors || withJob.hasErrors) {
    return {
      status: 500,
      json: {
        message:
          "This publish's changes could not be rendered into source: " +
          JSON.stringify(
            (withJob.hasErrors ? withJob : chainOnly).sourceFilePatchErrors,
          ).slice(0, 500),
      },
    };
  }
  const split = splitJobPrepare({
    chainOnly,
    withJob,
    jobPatchIds: patchIds,
  });
  // Read now, while the job's changes still hold their files.
  const binaries = options.binaries
    ? await readCommittedBinaryFiles(
        serverOps,
        split.archive.patchedBinaryFilesDescriptors,
        platform.bytesToBase64,
      )
    : { files: {}, unread: [] };
  return {
    split,
    withJob,
    headCommitSha: chain.headCommitSha,
    sourceFiles: split.buildSourceFiles,
    binaryFiles: binaries.files,
    binaryFilesUnread: binaries.unread,
  };
}

/**
 * `/publish-job-prepare`'s answer from content's: the job as content has it
 * now, and what the tab builds from. Content's refusal is passed on -- 409
 * as 409, anything else as 502, which the tab reads as "content answered,
 * and has counted the attempt" (see `runStudioJob`).
 */
function jobPrepareAnswer(
  sent: { status: number; body: string },
  build: {
    sourceFiles: Record<string, string | null>;
    binaryFiles: Record<string, string>;
    binaryFilesUnread: string[];
    branch: string | null;
    buildable: boolean;
  },
):
  | { status: 409 | 502; json: { message: string } }
  | {
      status: 200;
      json: {
        job: ReturnType<typeof parseJob>["job"];
        sourceFiles: Record<string, string | null>;
        binaryFiles: Record<string, string>;
        binaryFilesUnread: string[];
        branch: string | null;
        buildable: boolean;
      };
    } {
  if (sent.status !== 200) {
    let message = `The content service did not prepare the publish (${sent.status}).`;
    try {
      const parsed: unknown = JSON.parse(sent.body);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "message" in parsed &&
        typeof parsed.message === "string"
      ) {
        message = parsed.message;
      }
    } catch {
      // not JSON: the status says enough
    }
    return { status: sent.status === 409 ? 409 : 502, json: { message } };
  }
  try {
    const prepared = parseJob(
      JSON.parse(sent.body),
      "POST /v1/publish-jobs/{id}/prepare",
    );
    return { status: 200, json: { job: prepared.job, ...build } };
  } catch (e) {
    return {
      status: 502,
      json: { message: e instanceof Error ? e.message : String(e) },
    };
  }
}

/** What `/publish-selected` reads from content's proposal create. */
const PublishProposalCreated = z.object({
  proposal: z.object({ name: z.string() }),
});
/** Content's refusal, in its words. */
const ContentError = z.object({ message: z.string() });

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The headers that name a publish-API answer, when content named it: its
 * `ETag`, and `no-cache`, so nothing between keeps it without asking.
 */
function versionHeaders(
  etag: string | undefined,
): Record<string, string> | undefined {
  return etag !== undefined
    ? { ETag: etag, "Cache-Control": "no-cache" }
    : undefined;
}

/**
 * Hand one publish-API answer back: `JSON.parse` and nothing more, with the
 * answer's `ETag` when content named it.
 *
 * That is not validation -- there is no schema here and no knowledge of
 * content's shapes -- it is the round trip a JSON body has to make to travel
 * as `json` rather than as a string. A body that does not parse is a
 * gateway's error page rather than content answering, so it comes back as a
 * message with the original status instead of throwing: a publish that failed
 * is something the editor has to be told in words.
 */
function carriedPublishAnswer(answer: {
  status: number;
  body: string;
  etag?: string;
}): { status: number; json: unknown; headers?: Record<string, string> } {
  const headers = versionHeaders(answer.etag);
  try {
    return {
      status: answer.status,
      json: JSON.parse(answer.body),
      ...(headers !== undefined ? { headers } : {}),
    };
  } catch {
    return {
      status: answer.status,
      json: {
        message:
          answer.body.trim() === ""
            ? `The publish API answered ${answer.status} with no body.`
            : `The publish API answered ${answer.status}: ${answer.body.slice(0, 300)}`,
      },
    };
  }
}

/**
 * The per-module reasons a refused save gave (`details.sourceFilePatchErrors`
 * on `/save`'s 400), each as its message: what a save before a code write
 * passes on, so the assistant is told why rather than that it failed.
 */
function sourceFilePatchErrorsOf(json: unknown): string[] {
  const details =
    typeof json === "object" && json !== null && "details" in json
      ? json.details
      : undefined;
  const byModule =
    typeof details === "object" &&
    details !== null &&
    "sourceFilePatchErrors" in details
      ? details.sourceFilePatchErrors
      : undefined;
  if (typeof byModule !== "object" || byModule === null) return [];
  const messages: string[] = [];
  for (const errors of Object.values(byModule)) {
    if (!Array.isArray(errors)) continue;
    for (const error of errors) {
      if (
        typeof error === "object" &&
        error !== null &&
        "message" in error &&
        typeof error.message === "string"
      ) {
        messages.push(error.message);
      }
    }
  }
  return messages;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The first source error the content service explained for a person. One is
 * enough: a problem is about the project (its repository, say), not about the
 * file it was found on, so they all have the same cause and the same fix.
 */
function firstProblem(
  sourceFilePatchErrors: Record<string, PatchSourceError[]>,
): Problem | null {
  for (const errors of Object.values(sourceFilePatchErrors)) {
    for (const error of errors) {
      if (
        !Array.isArray(error) &&
        "problem" in error &&
        error.problem !== undefined
      ) {
        return error.problem;
      }
    }
  }
  return null;
}
