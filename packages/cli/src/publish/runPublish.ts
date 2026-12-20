import { APP_MODE_REQUIRES_REMOTE_FILES, safeReadGit } from "@valbuild/server";
import type { ValConfig } from "@valbuild/core";
import fs from "fs";
import path from "path";
import { findAndEvalValConfigFile } from "../utils/evalValConfigFile";
import {
  Artifact,
  CollectedArtifacts,
  DEFAULT_ARTIFACTS_DIR,
  buildHashOf,
  collectArtifacts,
  layerRevOf,
  resolveArtifactsDir,
} from "./artifacts";
import { BuiltArtifacts, buildArtifacts } from "./buildArtifacts";
import {
  PublishClient,
  UploadError,
  createPublishClient,
  isExpiredSlot,
  pool,
} from "./client";
import { ContentHostError, detailText, getContentHost } from "./contentHost";
import { resolvePublishCredential } from "./credentials";
import { NO_TIMER, type Timer } from "./timings";
import {
  DeclareResponse,
  PromoteResponse,
  PublishProblem,
  PublishProtocolError,
  PublishState,
  StatusResponse,
  UploadSlot,
  VerifyResponse,
  parseProblems,
} from "@valbuild/shared/internal";

export type PublishOptions = {
  root?: string;
  /**
   * The directory whose layout is the artifact namespace: publish a build made
   * elsewhere. Without it (and without a `.val/publish`), the checkout is built.
   */
  artifacts?: string;
  commit?: string;
  branch?: string;
  /** Name a dependency layer content already holds, instead of sending one. */
  layerRev?: string;
  /** Override the hash the build is identified by. */
  buildHash?: string;
  /** Whether the app links its own CSS. Undefined is "this build did not say". */
  linksOwnCss?: boolean;
  /** Verify, and stop before the pointer moves. */
  dryRun?: boolean;
  /**
   * Typecheck the project before it is built (default true). A type error
   * stops the publish: see `buildArtifacts`.
   */
  typecheck?: boolean;
  /**
   * Build the dependency layer even when content holds one built from the
   * same inputs (`--rebuild-layer`): for a layer that is wrong in a way its
   * inputs do not show.
   */
  rebuildLayer?: boolean;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** Times each step, for `val publish --timings`. */
  timer?: Timer;
};

/** How many artifacts go up at once, and how often a lost one is retried. */
const UPLOAD_CONCURRENCY = 6;
const UPLOAD_ATTEMPTS = 3;
/**
 * How many times the publish is declared before giving up.
 *
 * A round ends by declaring again, and there are two reasons to: a slot's hour
 * ran out mid-upload, or content re-hashed what landed and something did not
 * arrive as declared. Both are fixed by fresh slots and sending again. A third
 * round that still does not confirm is not a slow network.
 */
const DECLARE_ROUNDS = 3;

type Summary = {
  publishId: string;
  artifacts: number;
  uploaded: number;
  uploadedBytes: number;
  previewUrl: string | null;
};

export type PublishResult =
  | ({ status: "live"; url: string | null; commit: string | null } & Summary)
  /**
   * Not put live, and not a failure: a newer publish already is, and it
   * contains this one (content's `SUPERSEDED`). Two publishes in a row are two
   * CI runs; the older one's promote can land last. Red CI for it would be
   * noise on every fast-typing session (valbuild/home
   * docs/features/publishing-and-hosting.md, "Decisions and trade-offs").
   */
  | ({ status: "superseded"; message: string } & Summary)
  | ({ status: "verified" } & Summary)
  | {
      status: "failed";
      publishId: string | null;
      state: PublishState | null;
      message: string;
      problems: PublishProblem[];
      previewUrl: string | null;
    }
  /** Never got as far as declaring: no credential, no artifacts, no commit. */
  | { status: "error"; message: string };

/**
 * Whether a publish uploads a build made elsewhere rather than building the
 * checkout: `--artifacts`, or the directory it defaults to. One answer for
 * every step that has to know, so a check of the install is skipped exactly
 * when nothing is built from it.
 */
export function isPrebuilt(root: string, artifacts: string | undefined) {
  return (
    artifacts !== undefined ||
    fs.existsSync(path.join(root, DEFAULT_ARTIFACTS_DIR))
  );
}

/**
 * Publish a build through content.val.build.
 *
 * Declare what the build is made of, upload the artifacts content does not
 * already hold, confirm, let content build and render a canary, and only then
 * ask it to promote. Every decision in that sequence is content's; this
 * carries bytes and reports back.
 *
 * Content is also the only host it talks to. Content holds the operator
 * relationship with the build platform and calls it during verify and promote,
 * which is what lets a repository publish with a token that can do nothing
 * else - there is no loader address here, no project id, and no credential
 * that could reach either.
 */
export async function runPublish(
  options: PublishOptions,
): Promise<PublishResult> {
  const env = options.env ?? process.env;
  const log = options.log ?? ((line: string) => console.log(line));
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const root = options.root ? path.resolve(options.root) : process.cwd();
  const timer = options.timer ?? NO_TIMER;

  /*
   * Upload-only when there is a build to upload: `--artifacts`, or the
   * directory it defaults to. Otherwise this builds the checkout -- which is
   * what a CI runner has, and `.val/` is never committed, so a fresh checkout
   * always builds.
   */
  const prebuilt = isPrebuilt(root, options.artifacts);
  if (!prebuilt && !fs.existsSync(path.join(root, "package.json"))) {
    return {
      status: "error",
      message:
        `Nothing to publish: ${root} has no package.json to build, and no --artifacts were given.\n\n` +
        "Run this in the project, or point at a build made elsewhere:\n\n" +
        "    npx val publish --artifacts <directory>",
    };
  }

  let collected: CollectedArtifacts | null = null;
  let layerRev: string | null = null;
  if (prebuilt) {
    const fromDir = await timer.step("collect artifacts", () =>
      collectPrebuilt(root, options.artifacts, log),
    );
    if (fromDir.status === "error") return fromDir;
    collected = fromDir.collected;
    layerRev = fromDir.layerRev;
  }

  const git = await timer.step("read git", () =>
    resolveGit({ root, options, env }),
  );
  if (git.status === "error") {
    return git;
  }

  const read: ConfigRead = await timer.step("read val.config", () =>
    findAndEvalValConfigFile(root).then(
      (config): ConfigRead => ({ config, error: null }),
      (error: unknown): ConfigRead => ({ config: null, error }),
    ),
  );
  const config = read.config;
  /*
   * The Val app stores all media remotely, and the deployed server refuses to
   * start for a project that does not say so. Refused here too, so that a
   * developer who removes `files: { remote: true }` finds out from this
   * command -- not from the site, after the build has gone out.
   *
   * A config that cannot be read is refused as well when this builds the
   * checkout, because the commonest way to lose the setting is to shorten
   * `initVal({ files: { remote: true } })` to `initVal()`, which exports no
   * config at all. Skipping the check then would be skipping it exactly when
   * it was needed.
   *
   * A directory of artifacts built elsewhere is the exception: it may have no
   * config beside it, or none this machine can evaluate, and the server's own
   * check still stands there.
   */
  const refusal = remoteFilesRefusal(read, { building: !prebuilt });
  if (refusal !== null) {
    return { status: "error", message: refusal };
  }
  const project = config?.project ?? env.VAL_PROJECT ?? null;
  const credential = await timer.step("credential", () =>
    resolvePublishCredential({
      root,
      project,
      env,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    }),
  );
  if (credential.status === "error") {
    return { status: "error", message: credential.message };
  }

  const contentHost = getContentHost(env);
  const client = createPublishClient({
    host: contentHost,
    token: credential.credential.token,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  let built: Extract<BuiltArtifacts, { status: "built" }> | null = null;
  try {
    if (collected === null) {
      log("Asking content what to build against");
      const target = await timer.step("build target", () =>
        client.buildTarget(),
      );
      /*
       * Wired at the PROJECT's branch, which content names, not the
       * checkout's: the build's Val saves its edits to the branch it is wired
       * at, and a publish only ever commits the project's. Wired at a feature
       * branch, every Studio edit was saved where no publish looks.
       */
      const wiredBranch = target.branch ?? git.branch;
      if (wiredBranch !== git.branch) {
        log(
          `warn: this checkout is on ${git.branch}; the project publishes ${wiredBranch}, ` +
            `so the site saves its edits to ${wiredBranch}.`,
        );
      }
      // What the held layer was built from goes beside the target, not in
      // it: the target is part of the site build's name, and a key there
      // would make the same build a different one.
      const { inputKey, ...heldLayer } = target.project;
      const build = await timer.step("build", (building) =>
        buildArtifacts({
          root,
          target: { ...target, project: heldLayer },
          heldLayerKey: inputKey ?? null,
          ...(options.rebuildLayer ? { rebuildLayer: true } : {}),
          project: project ?? "",
          contentHost,
          git: { commit: git.commit, branch: wiredBranch },
          env,
          log,
          ...(options.typecheck === false ? { typecheck: false } : {}),
          timer: building,
        }),
      );
      if (build.status === "error") {
        return { status: "error", message: build.message };
      }
      built = build;
      for (const warning of build.warnings) log(`warn: ${warning}`);
      const fromBuild = await timer.step("collect artifacts", () =>
        collectPrebuilt(root, build.dir, log),
      );
      if (fromBuild.status === "error") return fromBuild;
      collected = fromBuild.collected;
      // Named when content already holds it; otherwise it is in the directory.
      layerRev =
        build.layerRev !== undefined ? build.layerRev : fromBuild.layerRev;
    }
  } catch (err) {
    return errorFrom(err);
  }

  const buildHash =
    options.buildHash ?? built?.buildHash ?? buildHashOf(collected.artifacts);
  log(
    `${count(collected.artifacts.length, "artifact")}, ${formatBytes(collected.totalBytes)}` +
      `, at ${git.commit.slice(0, 7)} on ${git.branch}`,
  );

  try {
    return await publishDeclaredBuild({
      client,
      log,
      sleep,
      artifacts: collected.artifacts,
      totalBytes: collected.totalBytes,
      body: {
        buildHash,
        commit: git.commit,
        branch: git.branch,
        layerRev: options.layerRev ?? layerRev,
        // Only for a build made here: one handed over with `--artifacts` was
        // built against a base layer this run never saw.
        ...(built ? { baseRev: built.baseRev } : {}),
        // What the layer was built from, so the next publish can name it.
        // Not for a layer named by hand: that names one this run did not see.
        ...(built?.layerInputKey && options.layerRev === undefined
          ? { layerInputKey: built.layerInputKey }
          : {}),
        linksOwnCss: options.linksOwnCss ?? built?.linksOwnCss ?? null,
        artifacts: collected.artifacts.map(({ key, sha256, bytes }) => ({
          key,
          sha256,
          bytes,
        })),
      },
      dryRun: options.dryRun === true,
      timer,
    });
  } catch (err) {
    return errorFrom(err);
  } finally {
    // Ours to remove: a build is written to a fresh temporary directory.
    if (built !== null) {
      fs.rmSync(built.dir, { recursive: true, force: true });
    }
  }
}

/** A build on disk: its artifacts, and the layer it sends or names. */
async function collectPrebuilt(
  root: string,
  artifacts: string | undefined,
  log: (line: string) => void,
): Promise<
  | { status: "ok"; collected: CollectedArtifacts; layerRev: string | null }
  | { status: "error"; message: string }
> {
  const dir = resolveArtifactsDir({
    root,
    ...(artifacts ? { dir: artifacts } : {}),
  });
  if (dir.status === "error") {
    return { status: "error", message: dir.message };
  }
  const collected = await collectArtifacts(dir.dir);
  for (const skipped of collected.skipped) {
    log(`Skipped ${skipped}`);
  }
  if (collected.artifacts.length === 0) {
    return {
      status: "error",
      message: `There is nothing in ${dir.dir}. Build the project before publishing it.`,
    };
  }
  const layer = await layerRevOf(collected.artifacts);
  if (layer.status === "error") {
    return { status: "error", message: layer.message };
  }
  return { status: "ok", collected, layerRev: layer.layerRev };
}

async function publishDeclaredBuild(args: {
  client: PublishClient;
  log: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  artifacts: Artifact[];
  totalBytes: number;
  body: Parameters<PublishClient["declare"]>[0];
  dryRun: boolean;
  timer: Timer;
}): Promise<PublishResult> {
  const { client, log, sleep, artifacts, body, dryRun, timer } = args;
  const fileOf = new Map(
    artifacts.map((artifact) => [artifact.key, artifact.file]),
  );
  const bytesOf = new Map(
    artifacts.map((artifact) => [artifact.key, artifact.bytes]),
  );
  const uploadedKeys = new Set<string>();
  let uploadedBytes = 0;
  let publishId: string | null = null;
  let confirmed = false;

  for (let round = 1; round <= DECLARE_ROUNDS && !confirmed; round++) {
    const declared = await timer.step("declare", () => declare(client, body));
    if (declared.status === "refused") {
      return {
        status: "failed",
        publishId,
        state: null,
        message: declared.message,
        problems: declared.problems,
        previewUrl: null,
      };
    }
    publishId = declared.response.publishId;
    if (declared.response.state === "live") {
      /*
       * Already published, and not re-opened - re-declaring would mint slots
       * to overwrite the bytes of a build that is currently serving. A CI job
       * re-run after a successful publish lands here, and it is a success.
       */
      log("This build is already live.");
      return {
        status: "live",
        publishId: declared.response.publishId,
        url: declared.response.project.siteUrl,
        commit: body.commit,
        artifacts: artifacts.length,
        uploaded: uploadedKeys.size,
        uploadedBytes,
        previewUrl: null,
      };
    }

    const slots = declared.response.uploads;
    if (slots.length > 0) {
      const bytes = slots.reduce(
        (sum, slot) => sum + (bytesOf.get(slot.key) ?? 0),
        0,
      );
      log(
        round === 1
          ? `Uploading ${count(slots.length, "artifact")}, ${formatBytes(bytes)}` +
              ` (${declared.response.have.length} already held)`
          : `Uploading ${count(slots.length, "artifact")} again`,
      );
      const outcome = await timer.step("upload", async (uploading) => {
        uploading.note(
          `${count(slots.length, "artifact")}, ${formatBytes(bytes)}`,
        );
        return uploadAll({ client, slots, fileOf, sleep });
      });
      for (const key of outcome.uploaded) {
        if (!uploadedKeys.has(key)) {
          uploadedKeys.add(key);
          uploadedBytes += bytesOf.get(key) ?? 0;
        }
      }
      if (outcome.status === "expired") {
        // The hour on the slots ran out while we were using them. Declaring
        // again mints fresh ones; nothing about the publish has failed.
        log("Upload slots expired. Declaring again for fresh ones.");
        continue;
      }
    }

    const confirmation = await timer.step("confirm", () =>
      confirmArtifacts(client, declared.response.publishId),
    );
    if (confirmation.status === "mismatch") {
      log(
        `Content did not receive ${count(confirmation.problems.length, "artifact")} as declared. Declaring again.`,
      );
      if (round === DECLARE_ROUNDS) {
        return {
          status: "failed",
          publishId,
          state: null,
          message: "Some artifacts did not arrive as declared.",
          problems: confirmation.problems,
          previewUrl: null,
        };
      }
      continue;
    }
    if (confirmation.state !== "ready") {
      return {
        status: "failed",
        publishId,
        state: confirmation.state,
        message: `Content left this publish in "${confirmation.state}" after confirming the artifacts.`,
        problems: confirmation.problems,
        previewUrl: null,
      };
    }
    confirmed = true;
  }

  if (!confirmed || publishId === null) {
    return {
      status: "failed",
      publishId,
      state: null,
      message: `The artifacts were not confirmed after ${DECLARE_ROUNDS} attempts.`,
      problems: [],
      previewUrl: null,
    };
  }

  log("Verifying: content is building and rendering this as a canary");
  const verifying = publishId;
  const verified: VerifyResponse | StatusResponse = await timer.step(
    "verify (content builds and renders the canary)",
    async (steps) => {
      try {
        const answer = await client.verify(verifying);
        steps.reported(contentSteps(answer.timings));
        return answer;
      } catch (err) {
        return recoverWithStatus(err, client, verifying);
      }
    },
  );
  const summary: Summary = {
    publishId,
    artifacts: artifacts.length,
    uploaded: uploadedKeys.size,
    uploadedBytes,
    previewUrl: "previewUrl" in verified ? verified.previewUrl : null,
  };
  const verifiedOk =
    "ok" in verified ? verified.ok : verified.state === "verified";
  if (!verifiedOk) {
    return {
      status: "failed",
      publishId,
      state: verified.state,
      message: "The canary did not build and render, so nothing was promoted.",
      problems: verified.problems,
      previewUrl: summary.previewUrl,
    };
  }

  if (dryRun) {
    log("Verified. Stopping here: --dry-run does not move the pointer.");
    return { status: "verified", ...summary };
  }

  const promoting = publishId;
  const promoted = await timer.step("promote", async (steps) => {
    const answer = await promote(client, promoting);
    if (answer.status === "ok") {
      steps.reported(contentSteps(answer.response.timings));
    }
    return answer;
  });
  if (promoted.status === "superseded") {
    return { status: "superseded", message: promoted.message, ...summary };
  }
  if (promoted.status === "stale") {
    return {
      status: "failed",
      publishId,
      state: null,
      message: promoted.message,
      problems: promoted.problems,
      previewUrl: summary.previewUrl,
    };
  }
  if (promoted.response.state !== "live") {
    return {
      status: "failed",
      publishId,
      state: promoted.response.state,
      message: `The pointer was not moved: this publish is "${promoted.response.state}".`,
      problems: [],
      previewUrl: summary.previewUrl,
    };
  }
  return {
    status: "live",
    url: promoted.response.url,
    commit: promoted.response.commit,
    ...summary,
  };
}

/** What content says its own steps took, for `--timings`: none from an older content. */
function contentSteps(
  timings: ReadonlyArray<{ step: string; ms: number }> | undefined,
): Array<{ name: string; ms: number }> {
  return (timings ?? []).map(({ step, ms }) => ({ name: step, ms }));
}

type Declared =
  | { status: "ok"; response: DeclareResponse }
  | { status: "refused"; message: string; problems: PublishProblem[] };

async function declare(
  client: PublishClient,
  body: Parameters<PublishClient["declare"]>[0],
): Promise<Declared> {
  try {
    return { status: "ok", response: await client.declare(body) };
  } catch (err) {
    // A malformed declaration is answered with EVERY problem rather than the
    // first, so all of them are carried through to the report.
    if (err instanceof ContentHostError && err.statusCode === 400) {
      return {
        status: "refused",
        message: err.message,
        problems: parseProblems(err.details),
      };
    }
    throw err;
  }
}

async function confirmArtifacts(
  client: PublishClient,
  publishId: string,
): Promise<
  | { status: "ok"; state: PublishState; problems: PublishProblem[] }
  | { status: "mismatch"; problems: PublishProblem[] }
> {
  try {
    const response = await client.confirmArtifacts(publishId);
    return {
      status: "ok",
      state: response.state,
      problems: response.problems,
    };
  } catch (err) {
    if (err instanceof ContentHostError && err.statusCode === 409) {
      // Either nothing is at that key or the bytes are not what was declared.
      // Both are fixed by fresh slots and sending again.
      return { status: "mismatch", problems: parseProblems(err.details) };
    }
    throw err;
  }
}

async function promote(
  client: PublishClient,
  publishId: string,
): Promise<
  | { status: "ok"; response: PromoteResponse }
  | { status: "stale"; message: string; problems: PublishProblem[] }
  | { status: "superseded"; message: string }
> {
  try {
    return { status: "ok", response: await client.promote(publishId) };
  } catch (err) {
    if (err instanceof ContentHostError && err.statusCode === 0) {
      // The pointer may well have moved; the answer saying so was lost. Ask.
      const status = await client.status(publishId);
      return {
        status: "ok",
        response: { state: status.state, url: null, commit: null },
      };
    }
    if (err instanceof ContentHostError && err.statusCode === 409) {
      /*
       * Somebody pushed while this was building.
       *
       * Content's own sentence already says what to do ("Rebuild from the
       * current head"), so it is passed through rather than replaced, and the
       * `POINTER_STALE` code and the loader's words come out of `details` the
       * way every other refusal's problems do.
       *
       * `head` is read if it is there and not required: the API's written
       * contract says a stale promote carries the sha the branch is at now,
       * and `postPublishPromote.ts` does not send it today. Naming the sha is
       * worth having when it arrives; failing without it would be this CLI
       * refusing an answer that is otherwise complete.
       */
      const problems = parseProblems(err.details);
      if (problems.some((p) => p.code === "SUPERSEDED")) {
        return { status: "superseded", message: err.message };
      }
      const head = stringField(err.body, "head");
      return {
        status: "stale",
        message:
          err.message +
          (head ? ` The branch is at ${head.slice(0, 7)} now.` : ""),
        problems: parseProblems(err.details),
      };
    }
    throw err;
  }
}

/**
 * A step that did not answer is not a step that did not happen.
 *
 * Verify and promote can take minutes on content's side, and a connection that
 * dies in the middle says nothing about what content did. Problems are kept on
 * the row rather than only returned by the call that found them, so asking is
 * not retrying: one `GET` gets the same answer the lost response carried.
 */
async function recoverWithStatus(
  err: unknown,
  client: PublishClient,
  publishId: string,
): Promise<StatusResponse> {
  if (err instanceof ContentHostError && err.statusCode === 0) {
    return client.status(publishId);
  }
  throw err;
}

async function uploadAll(args: {
  client: PublishClient;
  slots: UploadSlot[];
  fileOf: Map<string, string>;
  sleep: (ms: number) => Promise<void>;
}): Promise<{ status: "ok" | "expired"; uploaded: string[] }> {
  const { client, slots, fileOf, sleep } = args;
  const uploaded: string[] = [];
  try {
    await pool(slots, UPLOAD_CONCURRENCY, async (slot) => {
      const file = fileOf.get(slot.key);
      if (file === undefined) {
        // Content asked for a key this build does not have. Declaring again
        // cannot fix that, so it is not a round; it is a bug on one side.
        throw new PublishProtocolError(
          `Content asked for an artifact this build does not have: ${slot.key}`,
        );
      }
      for (let attempt = 1; ; attempt++) {
        try {
          await client.upload(slot, file);
          uploaded.push(slot.key);
          return;
        } catch (err) {
          if (
            attempt >= UPLOAD_ATTEMPTS ||
            !(err instanceof UploadError) ||
            !isWorthRetrying(err)
          ) {
            throw err;
          }
          await sleep(250 * 2 ** attempt);
        }
      }
    });
  } catch (err) {
    if (err instanceof UploadError && isExpiredSlot(err)) {
      return { status: "expired", uploaded };
    }
    throw err;
  }
  return { status: "ok", uploaded };
}

/**
 * Whether to try the same slot again.
 *
 * A dropped connection or a busy store, yes. A 403 is an expired slot and will
 * be a 403 every time - that one is answered by declaring again, which is a
 * round rather than a retry.
 */
function isWorthRetrying(err: UploadError): boolean {
  return (
    err.statusCode === 0 || err.statusCode === 429 || err.statusCode >= 500
  );
}

function errorFrom(err: unknown): PublishResult {
  if (err instanceof ContentHostError) {
    const detail = detailText(err.details);
    return {
      status: "error",
      message:
        err.statusCode === 401 || err.statusCode === 403
          ? `${err.message}\n\nThe credential was refused. A project token can be revoked, and only a token carrying val:publish may publish.`
          : `${err.message}${detail ? `\n${detail}` : ""}`,
    };
  }
  if (err instanceof UploadError || err instanceof PublishProtocolError) {
    return { status: "error", message: err.message };
  }
  throw err;
}

/**
 * Which commit this build is of, and which branch content commits saves to.
 *
 * The commit is baked into the published server and decides which version of
 * its own content the site reads, so a wrong answer is worse than none: what
 * the caller said, then Val's own variables, then the CI runner, then git.
 *
 * `GITHUB_SHA` before `git rev-parse` because on a `pull_request` event the
 * checkout is a detached merge commit that exists only on the runner, and
 * content committed against it would be committed against nothing.
 */
async function resolveGit(args: {
  root: string;
  options: PublishOptions;
  env: NodeJS.ProcessEnv;
}): Promise<
  | { status: "ok"; commit: string; branch: string }
  | { status: "error"; message: string }
> {
  const { root, options, env } = args;
  const fromGit = await safeReadGit(root);
  const commit =
    options.commit ?? env.VAL_GIT_COMMIT ?? env.GITHUB_SHA ?? fromGit.commit;
  const branchName =
    options.branch ??
    env.VAL_GIT_BRANCH ??
    env.GITHUB_REF_NAME ??
    fromGit.branch;
  // A detached HEAD has no branch, and "HEAD" is not one: content commits
  // saves to a branch, and the failure would arrive hours later as a save that
  // cannot be published.
  const branch = branchName === "HEAD" ? undefined : branchName;
  if (!commit || !branch) {
    return {
      status: "error",
      message:
        `Could not tell which ${!commit ? "commit" : "branch"} this build is of.\n\n` +
        "Pass --commit and --branch, or set VAL_GIT_COMMIT and VAL_GIT_BRANCH.\n" +
        "The commit is baked into the published site and decides which version of\n" +
        "its own content it reads, so there is nothing safe to guess.",
    };
  }
  return { status: "ok", commit, branch };
}

function stringField(body: unknown, key: string): string | null {
  if (typeof body === "object" && body !== null) {
    const value = Reflect.get(body, key);
    if (typeof value === "string" && value !== "") {
      return value;
    }
  }
  return null;
}

/** "1 artifact", "3 artifacts". Every one of these lines ends up in a CI log. */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["kB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

type ConfigRead =
  | { config: ValConfig | null; error: null }
  | { config: null; error: unknown };

/**
 * Why this project cannot be published to the Val app as its media is
 * configured, or null when it can. See the call site.
 */
function remoteFilesRefusal(
  read: ConfigRead,
  { building }: { building: boolean },
): string | null {
  if (read.config !== null) {
    return read.config.files?.remote === true
      ? null
      : APP_MODE_REQUIRES_REMOTE_FILES;
  }
  if (!building) return null;
  if (read.error !== null) {
    const reason =
      read.error instanceof Error ? read.error.message : String(read.error);
    return `${APP_MODE_REQUIRES_REMOTE_FILES}\n\nval.config.ts could not be read, so this could not be checked: ${reason}`;
  }
  return `${APP_MODE_REQUIRES_REMOTE_FILES}\n\nThere is no val.config.ts (or val.config.js) in this project to say it.`;
}
