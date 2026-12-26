/**
 * A build, from the Studio, handed to content.
 *
 * Two callers. A publish JOB's tab builds the job's content and stops once its
 * artifacts are confirmed (`until: "confirmed"`): content verifies and seals
 * it, and mints the commit then (valbuild/home, docs/technical/publishing.md,
 * "The seal"). An UPDATE builds the live content against a new dependency layer
 * and takes it live itself. Either way what is here is the part a managed
 * project has nobody else to do -- read what to build and what to build it
 * from, build it, and hand the result to content.
 *
 * ## Everything it cannot do itself is a parameter
 *
 * There are four, and each is something this package must not contain:
 *
 * - **`client`** reaches content through this origin's proxy. A browser holds
 *   a session cookie and no project token; the deployment swaps the credential.
 * - **`loadBuilder`** is the dynamic import, replaceable because nothing that
 *   imports it for real runs under jest — `@rolldown/browser` is ESM-only and
 *   this repository's jest is CommonJS.
 * - **`generateRouteTree`** is TanStack's generator plus babel, which is 2.6 MB
 *   and is not on npm. See {@link StudioDeployOptions.generateRouteTree}.
 * - **`commit`** is the commit an update is wired at, which only the caller has.
 *
 * So this module is testable without any of them, which is the point: the
 * sequence is where the mistakes are, and the sequence is what is left.
 *
 * ## It does not throw
 *
 * Same rule as `runStudioPublish`, and for the same reason: every failure here
 * means one thing to an editor — nothing is live, and here is why — so a caller
 * that had to distinguish eight rejections would write eight identical
 * branches. The `problems` from content survive because they are the only part
 * a person can act on.
 */

import type { BuildOutput, BuildTarget } from "@valbuild/tanstack-build";
import { PublishProblem } from "../internal";
import { CarriedArtifact, StudioPublishClient } from "./publishClient";
import {
  PublishPhase,
  StudioPublishResult,
  runStudioPublish,
} from "./runStudioPublish";
import type { StudioBuilder } from "./builder";
import {
  LayerReading,
  STUDIO_OUT_OF_DATE,
  STUDIO_OUT_OF_DATE_MESSAGE,
  layerMoved,
} from "./loadedLayer";

/**
 * Where a project's route files live, if it has any.
 *
 * Spelled here rather than imported as `ROUTES_DIR` so this module keeps its
 * one runtime reach into the builder package behind `loadBuilder` — the
 * constant is four characters and the guard that says so is worth more. See
 * `onlyBuilderRoot.test.ts`.
 */
const ROUTES_PREFIX = "src/routes/";

/**
 * Where a project's served-as-is files live, and the artifact prefix they are
 * published under -- the same four letters either way, which is the contract
 * (`public/favicon.ico` is requested as `/favicon.ico`). Spelled here for the
 * reason `ROUTES_PREFIX` is.
 */
const PUBLIC_PREFIX = "public/";

/**
 * The binary files a commit wrote, as `/save` answered them.
 *
 * `unread` is files the server could not read back before committing. The
 * build refuses over them: the site would link a file it does not serve.
 */
export type CommittedBinaryFiles = {
  files: Record<string, string>;
  unread: string[];
};

export type DeployPhase =
  /**
   * A publish job waiting its turn: queued behind the one before it. Never
   * reported by the deploy itself -- it is how the Studio shows a press whose
   * job has not started (see `publishProgress`).
   */
  | { kind: "queued" }
  /** Waiting for the bundler. Only ever seen when the preload has not landed. */
  | { kind: "getting-ready" }
  | { kind: "reading" }
  | { kind: "building" }
  | PublishPhase;

export type StudioDeployResult =
  | { status: "live"; url: string | null }
  | { status: "already-live"; url: string | null }
  /** A publish job's build, uploaded and confirmed: content does the rest. */
  | { status: "uploaded"; publishId: string }
  | {
      status: "failed";
      message: string;
      problems: PublishProblem[];
      /**
       * Content's `blocked`: something outside the changes stood in the way
       * (a developer's push not live yet), and they are still pending. Not
       * an error to show as one.
       */
      blocked?: true;
    };

export interface StudioDeployOptions {
  client: StudioPublishClient;
  /**
   * For a publish job's tab: stop once the artifacts are confirmed, and
   * answer with the publish id. Content runs verify and the seal itself, and
   * `commit` is `null` -- a job's build is wired at no commit, because its
   * commit is minted at the seal (valbuild/home,
   * docs/technical/publishing.md, "The seal").
   */
  until?: "confirmed";
  /**
   * The commit `/save` just made, or `null` for a publish from no commit.
   *
   * The BRANCH is deliberately not here, because the caller has no honest
   * source for one: `/stat` does not carry it and neither does `/save`, and a
   * branch the browser invented is a branch content would be asked to record a
   * build against on the browser's say-so. It is read out of the project's own
   * `val.server.ts` instead — see {@link branchOf} — which is where the last
   * build put it and which does not change between publishes.
   *
   * The commit is baked in before the build, and that is not bookkeeping: Val
   * reads content from the content service AT A COMMIT, so a build wired at
   * the previous one renders and edits a different version of its files than
   * the code it is running.
   */
  commit: string | null;
  /**
   * The publish job this build is for, baked in beside the commit so the
   * build can say where it sits in the content service's chain -- it has no
   * commit to say it with (`BUILT_FOR_JOB` in `@valbuild/tanstack-build`).
   * Left out by a build that is not a job's (an update), which keeps the job
   * of the source it was made from: an update changes no content.
   */
  job?: string | null;
  /**
   * The source files to build, by path, over the project's stored source --
   * for a publish job, every file of the job's content, as the server's
   * `/publish-job-prepare` rendered it -- or `null` when there are none to add
   * (an update, which changes no content).
   *
   * Laid over the stored source before anything else, because the stored
   * source is what the LAST build was made from: without this the build
   * publishes the site as it was before the change. `null` values are files
   * the change deleted. Paths may carry a leading `/` (Val's module paths do)
   * and are matched without it.
   */
  committedFiles?: Record<string, string | null> | null;
  /**
   * The binary files that commit wrote -- an image uploaded in this save --
   * base64 by path, or `null` when there are none to add.
   *
   * Nothing else has them: the stored source is text, and the live build
   * predates the upload. A file under `public/` is published as one; anything
   * else goes to the build as an asset, where an import can find it.
   */
  committedBinaryFiles?: CommittedBinaryFiles | null;
  /**
   * The branch the commit is on, as the server had it from the content
   * service, or `null` when it did not say.
   *
   * Preferred over the branch baked into the last build's `val.server.ts`,
   * which is the fallback: a project cloned from a template seed was wired at
   * no commit and no branch, and a branchless publish is refused by a loader
   * whose pointer follows one -- which admin configures for every project.
   */
  branch?: string | null;
  /**
   * The live site's compiled stylesheet, used when this build produced none.
   *
   * A build in the browser cannot run Tailwind `@plugin`s, and the stored
   * source may not carry the stylesheets at all. A Studio save changes content
   * and uploaded files, never a stylesheet or a component, so the live CSS is
   * still the right CSS; without this every Studio publish shipped unstyled.
   */
  liveStylesheet?: () => Promise<string>;
  /**
   * One of the live site's public files, base64, by its URL path
   * (`favicon.ico` for `/favicon.ico`).
   *
   * Only asked for when content cannot name the live build's public files by
   * hash and the loader can name them by path. Absent, that case is refused
   * like the one where nobody can say.
   */
  fetchPublicFile?: (path: string) => Promise<string>;
  /**
   * What to build against, when it is not what the live build was built
   * against.
   *
   * Absent for every publish but one: an update, which moves the project onto
   * its template's current dependency layer. The live build's target names the
   * layer it is leaving, so the update's own answer is used instead -- and the
   * publish then names the layer it carries, which is what moves the site.
   */
  target?: BuildTarget;
  /**
   * The dependency layer the live build had when this page loaded (see
   * `loadedLayer.ts`), or `undefined` when it cannot say.
   *
   * A publish whose build target names a different one is refused: the site
   * was updated since, this Studio is the old version, and building with it
   * would use the old builder. Not asked of an update, whose whole point is a
   * different layer.
   */
  loadedLayer?: LayerReading;
  /**
   * The live build's layer NOW. Asked once more after the build, just before
   * the declare: an update that went live while this page was building would
   * pass the check against the target read at the start, and this publish
   * would then put the old dependencies back. Absent, only that first check
   * is made. What closes the remaining window -- declare to promote -- is the
   * seal in publish-jobs.
   */
  liveLayer?: () => Promise<LayerReading>;
  loadBuilder: () => Promise<StudioBuilder>;
  /**
   * Generates `src/routeTree.gen.ts` for a file-based project.
   *
   * A capability, like `routeSplitter` and `loadCssModule` on `BuildInput` and
   * for the same reason: it is TanStack's generator over babel, it is 2.6 MB
   * built for a browser, and it is not published. A deployment that has one
   * supplies it.
   *
   * Absent, a file-based project is REFUSED by name. It would otherwise fail
   * inside rolldown with `UNRESOLVED_ENTRY`, because a file-based project's
   * entry IS the generated tree — a message about a module specifier, for a
   * missing capability, several layers from anything anyone can act on.
   */
  generateRouteTree?: (
    files: Record<string, string>,
  ) => Promise<Record<string, string>>;
  onPhase: (phase: DeployPhase) => void;
  /**
   * Stops the deploy between its steps: a cancelled proposal build. What is
   * in flight is the caller's to stop -- the requests, through the client's
   * `fetchImpl`; the builder, by stopping its worker -- and nothing after the
   * step it was on is started, so a build stopped before its upload is never
   * declared.
   */
  signal?: AbortSignal;
}

export async function runStudioDeploy(
  options: StudioDeployOptions,
): Promise<StudioDeployResult> {
  const { client, onPhase } = options;
  const failed = (message: string): StudioDeployResult => ({
    status: "failed",
    message,
    problems: [],
  });
  /** The deploy was stopped: `null` while it was not. */
  const stopped = (): StudioDeployResult | null =>
    options.signal?.aborted ? failed(DEPLOY_STOPPED_MESSAGE) : null;

  /*
   * The build content already holds under this name, published as any build
   * is -- or `null` when content holds none, or cannot be asked by name (one
   * from before the question existed refuses an empty declaration), and the
   * build has to be made.
   *
   * `null` only for a refusal of the DECLARE: once content has taken the
   * build, what happens to it is that publish's outcome, a failure included.
   * Building it again would not change it.
   */
  const publishByName = async (
    name: string,
    at: {
      git: { commit: string; branch: string } | null;
      layerRev: string | null;
    },
  ): Promise<StudioDeployResult | null> => {
    const published = await runStudioPublish({
      client,
      artifacts: [],
      declare: {
        buildHash: name,
        commit: at.git?.commit ?? null,
        branch: at.git?.branch ?? null,
        layerRev: at.layerRev,
        // The build's, which content has: this tab built nothing to ask.
        linksOwnCss: null,
        artifacts: [],
        byReference: true,
      },
      onPhase,
      ...(options.until !== undefined ? { until: options.until } : {}),
    });
    if (published.status === "failed" && published.publishId === null) {
      return null;
    }
    return asDeployResult(published);
  };

  let builder: StudioBuilder;
  try {
    onPhase({ kind: "getting-ready" });
    builder = await options.loadBuilder();
  } catch (error) {
    return stopped() ?? failed(messageOf(error));
  }

  let target: BuildTarget;
  let source: Record<string, string>;
  let carried: CarriedArtifact[];
  /** The live build's public files fetched from the site, when only paths are known. */
  let refetched: Record<string, string>;
  try {
    const stoppedNow = stopped();
    if (stoppedNow !== null) return stoppedNow;
    onPhase({ kind: "reading" });
    /*
     * Together, because they are one answer with two halves and neither is
     * useful alone -- and because the round trip is the cost, not the work.
     */
    const [readTarget, readSource, readPublic] = await Promise.all([
      options.target ?? client.buildTarget(),
      client.projectSource(),
      client.publicFiles(),
    ]);
    if (readSource === null) {
      return failed(
        "This project has no published source to build from. Publish it once " +
          "from a checkout before editing it here.",
      );
    }
    if (readTarget.project.rev === null) {
      /*
       * A dependency layer is built from `node_modules` by the `/node` half of
       * the builder, which cannot run in a browser -- so this is not something
       * a retry or a different edit can resolve, and saying "the build failed"
       * would send someone looking at their content.
       */
      return failed(
        "This project has no dependency layer yet, and one cannot be built " +
          "from the browser. Publish it once from a checkout, which builds it.",
      );
    }
    if (
      options.target === undefined &&
      layerMoved(options.loadedLayer, readTarget.project.rev)
    ) {
      return {
        status: "failed",
        message: STUDIO_OUT_OF_DATE_MESSAGE,
        problems: [
          { code: STUDIO_OUT_OF_DATE, message: STUDIO_OUT_OF_DATE_MESSAGE },
        ],
      };
    }
    if (
      readPublic === null ||
      ("paths" in readPublic && options.fetchPublicFile === undefined)
    ) {
      /*
       * The loader keeps public files per build, so a build that names none
       * serves none: guessing "none" here deletes the site's favicon and every
       * image it has. Refused rather than guessed.
       */
      return failed(
        "The Studio cannot tell which images and other public files this " +
          "site serves, so publishing would remove them. Publish it once from " +
          "a checkout with `val publish`, and the Studio can publish it from " +
          "then on.",
      );
    }
    const unread = options.committedBinaryFiles?.unread ?? [];
    if (unread.length > 0) {
      return failed(
        `Your changes are saved, but ${unread.join(", ")} could not be read ` +
          "back to build with, and the site would link a file it does not " +
          "serve. Try publishing again.",
      );
    }
    target = readTarget;
    source = withCommittedFiles(readSource, options.committedFiles ?? null);
    if ("carried" in readPublic) {
      carried = readPublic.carried;
      refetched = {};
    } else {
      /*
       * Content has no record of the live build -- a project cloned from a
       * template seed -- but the loader knows what it serves, and this page is
       * ON the site. So the files come from the site and go into the build;
       * content holds their hashes after this publish and the next one
       * carries them without fetching.
       */
      carried = [];
      refetched = await refetchPublicFiles(
        readPublic.paths,
        options.committedFiles ?? null,
        options.fetchPublicFile,
      );
    }
  } catch (error) {
    return stopped() ?? failed(messageOf(error));
  }

  let build: BuildOutput;
  let git: { commit: string; branch: string } | null;
  let wiredSource: Record<string, string>;
  try {
    const stoppedNow = stopped();
    if (stoppedNow !== null) return stoppedNow;
    onPhase({ kind: "building" });
    /*
     * The branch the last build was wired at, which is the only place one can
     * be read from here -- `/stat` does not carry one and neither does
     * `/save`. `null` when the record names none, which is a project that has
     * only ever published commitlessly; content then answers from the
     * project's own chain, where the answer always came from for a project
     * whose content service is its store of record.
     *
     * The pair goes in BEFORE the build, and into the record published back as
     * source, so the next publish reads it back and the two never disagree
     * about which commit this build is wired at.
     */
    const branch =
      options.branch ?? (await builder.bakedGit(source))?.branch ?? null;
    git =
      options.commit === null || branch === null
        ? null
        : { commit: options.commit, branch };
    const wired = await builder.rebakeGit(source, git, options.job);
    wiredSource = wired;
    const fileBased = Object.keys(wired).some((path) =>
      path.startsWith(ROUTES_PREFIX),
    );
    /*
     * Read out before the branch, so the guard below and the call are the same
     * narrowing rather than two that agree by inspection.
     */
    const generateRouteTree = options.generateRouteTree;
    if (fileBased && generateRouteTree === undefined) {
      return failed(
        "This project's pages are files under src/routes, and building those " +
          "needs a route generator this page was not given. Publish it from a " +
          "checkout, or mount the Studio in a deployment that supplies one.",
      );
    }
    const binaries = splitBinaryFiles(
      options.committedBinaryFiles?.files ?? {},
    );
    /*
     * What this build ships that it is not built from, so the build's name
     * (`buildInputId`) changes with it: the live build's public files carried
     * over by sha, and -- below -- the live stylesheet in place of an empty one.
     */
    const extraInputs: Record<string, string> = Object.fromEntries(
      carried.map(({ key, sha256 }) => [`carried:${key}`, sha256]),
    );
    const input = {
      files:
        fileBased && generateRouteTree !== undefined
          ? await generateRouteTree(wired)
          : wired,
      publicFiles: { ...refetched, ...binaries.publicFiles },
      assets: binaries.assets,
      /*
       * The project's OWN files, without the generated tree.
       *
       * This is what the app reads back as its source and what the next
       * publish starts from, so a generated file in here comes back as
       * content somebody wrote.
       */
      projectSource: wired,
      target,
      extraInputs,
    };
    /*
     * Named before it is built, because the name is all content needs to find a
     * build it already holds (`docs/technical/publishing.md` in valbuild/home,
     * "Builds named by their inputs"): the same inputs are the same build, so
     * publishing them again -- a retry, a change that put a file back -- is
     * declaring the build by name, with nothing built and nothing uploaded. A
     * name that cannot be worked out is a build, as it always was.
     */
    const name = await builder.buildInputId(input).catch(() => null);
    if (name !== null) {
      const held = await publishByName(name, {
        git,
        layerRev: target.project.rev,
      });
      if (held !== null) return held;
      const stoppedNow = stopped();
      if (stoppedNow !== null) return stoppedNow;
      onPhase({ kind: "building" });
    }
    build = await builder.buildUserApp(input);
    /*
     * After the build, not instead of it: a project whose stylesheet the tab
     * CAN compile ships its own. Only an empty one is replaced, and the build
     * is named with it.
     */
    if (build.cssCode === "" && options.liveStylesheet) {
      const live = await options.liveStylesheet();
      if (live !== "") {
        build = {
          ...build,
          cssCode: live,
          hash: await builder.buildInputId({
            ...input,
            extraInputs: { ...extraInputs, liveStylesheet: live },
          }),
        };
      }
    }
    /*
     * The site's stylesheets are imported and this build has none of them --
     * the stored source holds no stylesheets, and there was no live one to
     * ship instead. Published, the site would be unstyled, and a merge that
     * reuses this build would put it live. Said, not shipped.
     */
    const missing = build.missingStylesheets ?? [];
    if (build.cssCode === "" && missing.length > 0) {
      return failed(missingStylesheetMessage(missing));
    }
  } catch (error) {
    return stopped() ?? failed(messageOf(error));
  }

  let artifacts;
  try {
    const stoppedNow = stopped();
    if (stoppedNow !== null) return stoppedNow;
    /*
     * With the source it was built from, so the stored source advances with
     * the site. Without it the next publish starts from the copy before this
     * one and quietly undoes it.
     */
    artifacts = await builder.publishArtifacts(build, {
      projectSource: wiredSource,
    });
  } catch (error) {
    return stopped() ?? failed(messageOf(error));
  }
  const stoppedAfterBuild = stopped();
  if (stoppedAfterBuild !== null) return stoppedAfterBuild;

  if (options.target === undefined && options.liveLayer !== undefined) {
    const live = await options.liveLayer().catch(() => undefined);
    if (layerMoved(options.loadedLayer, live)) {
      return {
        status: "failed",
        message: STUDIO_OUT_OF_DATE_MESSAGE,
        problems: [
          { code: STUDIO_OUT_OF_DATE, message: STUDIO_OUT_OF_DATE_MESSAGE },
        ],
      };
    }
  }

  const declared = [
    ...artifacts.map(({ key, sha256, bytes }) => ({ key, sha256, bytes })),
    ...carriedInto(artifacts, carried, options.committedFiles ?? null),
  ];

  const published = await runStudioPublish({
    client,
    artifacts,
    declare: {
      buildHash: build.hash,
      /*
       * What went into the build, not what the caller asked for. A declare
       * naming a commit the bundle was not wired at labels a build as
       * something it is not.
       */
      commit: git?.commit ?? null,
      branch: git?.branch ?? null,
      layerRev: target.project.rev,
      // The base layer this build was compiled against, so the platform can
      // refuse it if it has been deployed since.
      baseRev: build.vendorRev,
      linksOwnCss: build.linksOwnCss,
      artifacts: declared,
    },
    onPhase,
    ...(options.until !== undefined ? { until: options.until } : {}),
  });
  return asDeployResult(published);
}

/**
 * The stored source with a commit's files laid over it.
 *
 * A new record rather than an edit of the one read, which the caller may still
 * hold. Val names module files with a leading `/`; the stored record does
 * not, so the slash is dropped -- two spellings of one path would build the
 * old file and publish the new one beside it.
 */
export function withCommittedFiles(
  source: Record<string, string>,
  committed: Record<string, string | null> | null,
): Record<string, string> {
  if (committed === null) return source;
  const out = { ...source };
  for (const [path, content] of Object.entries(committed)) {
    const key = path.replace(/^\/+/, "");
    if (content === null) delete out[key];
    else out[key] = content;
  }
  return out;
}

/**
 * A commit's binary files, as the build takes them: `public/...` served as is,
 * everything else an asset an import can reach. Keys lose the leading `/`
 * Val's paths carry, as in {@link withCommittedFiles}.
 */
export function splitBinaryFiles(files: Record<string, string>): {
  publicFiles: Record<string, string>;
  assets: Record<string, string>;
} {
  const publicFiles: Record<string, string> = {};
  const assets: Record<string, string> = {};
  for (const [path, base64] of Object.entries(files)) {
    const key = path.replace(/^\/+/, "");
    if (key.startsWith(PUBLIC_PREFIX)) publicFiles[key] = base64;
    else assets[key] = base64;
  }
  return { publicFiles, assets };
}

/**
 * The live site's public files, fetched to be built with, as `public/<path>`.
 *
 * All of them but the ones the commit deleted -- a replaced one is overridden
 * by the commit's own bytes where the two are merged. A file that cannot be
 * fetched fails the publish by name: leaving it out is the hole this exists
 * to prevent.
 */
async function refetchPublicFiles(
  paths: ReadonlyArray<string>,
  committed: Record<string, string | null> | null,
  fetchPublicFile: ((path: string) => Promise<string>) | undefined,
): Promise<Record<string, string>> {
  const deleted = new Set(
    Object.entries(committed ?? {})
      .filter(([, content]) => content === null)
      .map(([path]) => path.replace(/^\/+/, "")),
  );
  const out: Record<string, string> = {};
  for (const path of paths) {
    const key = PUBLIC_PREFIX + path.replace(/^\/+/, "");
    if (deleted.has(key)) continue;
    if (fetchPublicFile === undefined) {
      throw new Error(`No way to read /${path} from the site to build with.`);
    }
    try {
      out[key] = await fetchPublicFile(path.replace(/^\/+/, ""));
    } catch (error) {
      throw new Error(
        `The site's /${path} could not be read to build with, and leaving it ` +
          `out would remove it: ${messageOf(error)}`,
        { cause: error },
      );
    }
  }
  return out;
}

/**
 * The live build's public files this build keeps, re-declared by hash.
 *
 * All of them, except the ones this build produced itself (a file the commit
 * replaced) and the ones the commit deleted. Content holds the bytes already,
 * so this uploads nothing -- and if it has lost one, it asks for it, and
 * `runStudioPublish` refuses rather than publishing a hole.
 */
export function carriedInto(
  built: ReadonlyArray<{ key: string }>,
  carried: ReadonlyArray<CarriedArtifact>,
  committed: Record<string, string | null> | null,
): CarriedArtifact[] {
  const produced = new Set(built.map(({ key }) => key));
  const deleted = new Set(
    Object.entries(committed ?? {})
      .filter(([, content]) => content === null)
      .map(([path]) => path.replace(/^\/+/, "")),
  );
  return carried.filter(
    ({ key }) =>
      key.startsWith(PUBLIC_PREFIX) && !produced.has(key) && !deleted.has(key),
  );
}

/**
 * Why a build with none of the site's stylesheets was not published, and what
 * puts them back: a publish from the repository compiles them, and a restored
 * build is one this build can take them from.
 */
export function missingStylesheetMessage(missing: ReadonlyArray<string>) {
  const named = missing.map((path) => `'${path}'`).join(", ");
  return (
    `This build has none of the site's styles, so it was not published: the site imports ${named}, ` +
    `which this build does not have, and the live site has no stylesheet to use instead. ` +
    `Publish the site from its repository (val publish), or restore a build that has its styles from History, then try again.`
  );
}

/** What a deploy stopped by its `signal` answers. */
export const DEPLOY_STOPPED_MESSAGE = "The build was stopped.";

const asDeployResult = (published: StudioPublishResult): StudioDeployResult => {
  switch (published.status) {
    case "live":
      return { status: "live", url: published.url };
    case "already-live":
      return { status: "already-live", url: published.url };
    case "uploaded":
      return { status: "uploaded", publishId: published.publishId };
    case "failed":
      return {
        status: "failed",
        message: published.message,
        problems: published.problems,
      };
  }
};

/**
 * A thrown thing, as a sentence.
 *
 * `String(error)` on an Error gives `Error: ...`, which reads as a stack trace
 * leaking into the page. The message alone is what was written for a person.
 */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
