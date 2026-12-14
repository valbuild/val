import {
  DEFAULT_VAL_REMOTE_HOST,
  FileSource,
  Internal,
  type Json,
  MediaSource,
  ModuleFilePath,
  Source,
  SourcePath,
  ValidationError,
  ValidationFix,
} from "@valbuild/core";
import type { Patch, ReadonlyJSONValue } from "@valbuild/core/patch";
import {
  applyChain,
  baseModuleContent,
  entryState,
  isStudioFix,
  resolveEntry,
  richTextImageSchema,
  traverseSchemaSource,
  type PatchRecord,
} from "@valbuild/shared/internal";
import {
  createFixPatch,
  FixPatchRemainingError,
  mediaDirEntryMismatches,
} from "./createFixPatch";
import {
  extractFileMetadata,
  extractImageMetadata,
  extractVideoMetadata,
} from "./extractMetadata";
import type { FixFiles } from "./fixFiles";
import { galleryEntryOf } from "./galleryEntryKey";
import { getValidationErrorFileRef } from "./getValidationErrorFileRef";
import { fallbackRefOf } from "./remoteHostCheck";
import { videoPathsOf } from "./videoRemote";
import {
  checkRemoteFiles,
  type RemoteHostProblem,
  type RemoteNetwork,
} from "./remoteFileCheck";
import {
  getFieldsForType,
  type PatchAnalysis,
  type Schemas,
  type Sources,
  type ValOps,
} from "./ValOps";

/**
 * The Studio's full check, one module at a time: what `/validate` and
 * `/validate/fix` answer with. See `docs/plans/studio-validate.md`.
 *
 * Both take the sources the caller is looking at — base plus the patches it
 * names — so an error is about the content on the editor's screen, and a fix
 * is a patch on top of it.
 */
export type StudioCheckInput = {
  moduleFilePath: ModuleFilePath;
  schemas: Schemas;
  sources: Sources;
  fileLastUpdatedByPatchId: PatchAnalysis["fileLastUpdatedByPatchId"];
  /** How remote hosts are asked about refs. Tests replace it. */
  network?: RemoteNetwork;
  /**
   * The pending changes the check is AT, in chain order (`draftOverlay`):
   * what `sources` was made from. A `.jsonValues()` record's entries are
   * resolved from this same chain ({@link jsonEntriesAt}) -- not from the
   * newest one, which another editor's save may have moved past `sources`.
   * Absent: base.
   */
  chain?: readonly ChainPatch[];
};

/** One patch of the chain a check is at: `OrderedPatches["patches"]`. */
type ChainPatch = PatchRecord & { readonly path: ModuleFilePath };

/**
 * A `.jsonValues()` record's entries as `chain` leaves them, through the
 * engine the head uses (`applyChain`, `resolveEntry`), so `/validate` sees
 * an entry as `/json` serves it to the Studio. Base content for an entry the
 * chain did not touch, so a check reads what is IN every entry, not its
 * marker. An entry set to `null` is kept: `null` is its content.
 *
 * `undefined` for any other module. An entry that cannot be read is left
 * out, and the check reads its file, as it always did.
 */
export async function jsonEntriesAt(
  ops: ValOps,
  schemas: Schemas,
  moduleFilePath: ModuleFilePath,
  chain: readonly ChainPatch[] = [],
): Promise<Record<string, Json> | undefined> {
  const serialized = schemas[moduleFilePath]?.["executeSerialize"]();
  if (serialized?.type !== "record" || serialized.jsonValues !== true) {
    return undefined;
  }
  const base = await ops.baseModule(moduleFilePath);
  if (base === null || !isEntries(base.source)) {
    return undefined;
  }
  const baseRecord: Record<string, unknown> = base.source;
  const { module } = applyChain(
    baseModuleContent(base.source),
    chain.filter((patch) => patch.path === moduleFilePath),
    serialized,
  );
  if (!isEntries(module.source)) {
    return undefined;
  }
  const entries: Record<string, Json> = {};
  for (const key of Object.keys(module.source)) {
    const state = entryState(module, key);
    let baseContent: ReadonlyJSONValue | undefined;
    if (state?.kind === "waiting") {
      const read = await ops.baseJsonEntry(
        moduleFilePath,
        baseRecord,
        state.from,
      );
      if ("message" in read) {
        continue;
      }
      baseContent = read.content;
    }
    const read = resolveEntry(key, state, () => baseContent);
    if (read.kind === "content") {
      entries[key] = read.content as Json;
    }
  }
  return entries;
}

/** The module's source with its entries filled in, for a fix inside one. */
function withJsonEntries(
  source: Source | undefined,
  entries: Record<string, Json> | undefined,
): Source | undefined {
  if (
    entries === undefined ||
    source === null ||
    typeof source !== "object" ||
    Array.isArray(source)
  ) {
    return source;
  }
  return { ...source, ...entries } as Source;
}

export type StudioModuleCheck =
  | {
      status: "ok";
      errors: Record<SourcePath, ValidationError[]>;
      /** Hosts that did not serve this module's remote files. */
      remoteHosts: RemoteHostProblem[];
    }
  | { status: "unknown-module" }
  | { status: "invalid-source"; message: string };

/**
 * Every error in one module: its sources against its schema, and its local
 * files against their bytes.
 *
 * Not filtered the way the publish gate filters (`partitionValidationErrors`):
 * the errors the gate hides because "the server repairs them on save" are the
 * ones this check exists to show, since nothing repairs them in http mode.
 *
 * Remote files are checked too: a stale ref is an error with a fix, and a
 * host that does not serve them is reported once, as a host, rather than as
 * an error on every image it holds (`checkRemoteFiles`).
 *
 * Not yet here: the media directories' own entries, step 5 of the plan.
 */
export async function checkModuleForStudio(
  ops: ValOps,
  input: StudioCheckInput,
): Promise<StudioModuleCheck> {
  const { moduleFilePath, schemas, sources } = input;
  if (!schemas[moduleFilePath]) {
    return { status: "unknown-module" };
  }
  const jsonEntries = await jsonEntriesAt(
    ops,
    schemas,
    moduleFilePath,
    input.chain,
  );
  const validation = await ops.validateSources(
    schemas,
    sources,
    undefined,
    [moduleFilePath],
    jsonEntries ? { [moduleFilePath]: jsonEntries } : undefined,
  );
  const moduleErrors = validation.errors[moduleFilePath];
  if (moduleErrors?.invalidSource) {
    return {
      status: "invalid-source",
      message: moduleErrors.invalidSource.message,
    };
  }
  const errors: Record<SourcePath, ValidationError[]> = {};
  const add = (sourcePath: SourcePath, found: ValidationError[]) => {
    errors[sourcePath] = (errors[sourcePath] ?? []).concat(found);
  };
  for (const [sourcePath, found] of Object.entries(
    moduleErrors?.validations ?? {},
  )) {
    add(sourcePath as SourcePath, found);
  }
  // `validateSources` hands back every local file whose metadata it could
  // not judge without the bytes — which is every image that has metadata at
  // all. Reading them is what turns "has metadata" into "has the RIGHT
  // metadata".
  // A published file this server cannot read is not judged at all: in a
  // hosted project a template's files are in the built site, not the content
  // service (`ValOps.canReadPublishedFiles`), and reading them reported every
  // one as unreadable.
  const readableFiles = ops.canReadPublishedFiles()
    ? validation.files
    : Object.fromEntries(
        Object.entries(validation.files).filter(
          ([, file]) => input.fileLastUpdatedByPatchId[file.path] !== undefined,
        ),
      );
  const fileErrors = await ops.validateFiles(
    schemas,
    sources,
    readableFiles,
    input.fileLastUpdatedByPatchId,
  );
  for (const [sourcePath, found] of Object.entries(fileErrors)) {
    add(sourcePath as SourcePath, found);
  }
  const remote = await ops.validateRemoteFiles(
    schemas,
    sources,
    validation.remoteFiles,
    input.fileLastUpdatedByPatchId,
    input.network,
  );
  for (const [sourcePath, found] of Object.entries(remote.errors)) {
    add(sourcePath as SourcePath, found);
  }
  const mediaDir = await checkMediaDirEntries(ops, input);
  for (const [sourcePath, found] of Object.entries(mediaDir.errors)) {
    add(sourcePath as SourcePath, found);
  }
  // What is IN each `.jsonValues()` entry, rather than its marker, which
  // `traverseSchemaSource` skips: a video or a gallery pick in an entry is
  // checked like one in the module's own source.
  const withContent: StudioCheckInput = jsonEntries
    ? {
        ...input,
        sources: {
          ...sources,
          [moduleFilePath]: withJsonEntries(
            sources[moduleFilePath],
            jsonEntries,
          ),
        },
      }
    : input;
  for (const [sourcePath, error] of galleryPicksGone(withContent, errors)) {
    add(sourcePath, [error]);
  }
  const videos = await checkVideoFiles(ops, withContent);
  for (const [sourcePath, found] of Object.entries(videos.errors)) {
    add(sourcePath as SourcePath, found);
  }
  for (const [sourcePath, found] of Object.entries(errors)) {
    errors[sourcePath as SourcePath] = await Promise.all(
      found.map((error) => goneInsteadOfNoMetadata(ops, input, error)),
    );
  }
  return {
    status: "ok",
    errors,
    remoteHosts: mergeHosts([
      ...remote.hosts,
      ...mediaDir.hosts,
      ...videos.hosts,
    ]),
  };
}

const ADD_METADATA_FIXES: readonly ValidationFix[] = [
  "image:add-metadata",
  "file:add-metadata",
  "video:add-metadata",
];

/**
 * "No size recorded" on a file that is not there is not fixed by recording
 * one: the fix reads the bytes, so it failed with "Could not read" every
 * time, behind a Fix that kept being offered. Said as what it is, with no
 * fix: the field is where to choose the file again.
 *
 * Only where a miss means gone: a published file this server can read
 * (`ValOps.canReadPublishedFiles`), not one in a pending change (those are
 * read from the patch), and not remote.
 */
async function goneInsteadOfNoMetadata(
  ops: ValOps,
  input: StudioCheckInput,
  error: ValidationError,
): Promise<ValidationError> {
  if (!error.fixes?.some((fix) => ADD_METADATA_FIXES.includes(fix))) {
    return error;
  }
  const filePath = getValidationErrorFileRef(error);
  if (
    !filePath ||
    !filePath.startsWith("/public/") ||
    input.fileLastUpdatedByPatchId[filePath] !== undefined ||
    !ops.canReadPublishedFiles()
  ) {
    return error;
  }
  if ((await ops.getBinaryFile(filePath)) !== null) {
    return error;
  }
  const what = error.fixes.includes("image:add-metadata")
    ? "image"
    : error.fixes.includes("video:add-metadata")
      ? "video"
      : "file";
  return {
    message: `The ${what} ${filePath} is not in the project. Choose the ${what} again.`,
    value: error.value,
  };
}

/** A module that is an `s.imagedir()`, `s.filedir()` or `s.videodir()`. */
type MediaDirModule = {
  type: "images" | "files" | "videos";
  dir: string;
  entries: Record<string, unknown>;
};

function mediaDirOf(
  input: Pick<StudioCheckInput, "moduleFilePath" | "schemas" | "sources">,
): MediaDirModule | undefined {
  const schema = input.schemas[input.moduleFilePath]?.["executeSerialize"]();
  const source = input.sources[input.moduleFilePath];
  if (
    schema?.type !== "record" ||
    !schema.mediaType ||
    typeof schema.dir !== "string" ||
    !isEntries(source)
  ) {
    return undefined;
  }
  return { type: schema.mediaType, dir: schema.dir, entries: source };
}

function isEntries(source: unknown): source is Record<string, unknown> {
  return (
    typeof source === "object" && source !== null && !Array.isArray(source)
  );
}

/**
 * A media directory's own entries against their files: what
 * `*:check-all-files` asks, minus the listing of the directory on disk.
 *
 * Only what the directory TRACKS is checked. Listing the directory for files
 * it does not track stays the CLI's: in a managed project nothing puts a file
 * there but the directory itself, and in a connected one the files are in the
 * repository, where `val validate` sees them. See
 * `docs/plans/studio-validate.md`, "Media directories are checked by what
 * they track".
 *
 * - **A local entry** is read through the ops, from the pending patch that
 *   wrote it if there is one. Gone: the row's **Fix** removes the entry. Wrong
 *   size or type: the row's **Fix** writes what the bytes say. Both are
 *   `*:check-all-files`, built for that one entry (see `fixForStudio`).
 * - **A video entry** is only asked whether its file is there, and gets no
 *   fix: what a videodir records is read in the browser from the upload, and
 *   is never compared with the file (`videosetCheckAllFilesPatch` says why).
 * - **A remote entry** is asked of its host, as any remote file is, but only
 *   whether the host has it (`existenceOnly`).
 * - **A local entry this server cannot read** is skipped: in a hosted project
 *   a template's files are in the built site, not the content service
 *   (`ValOps.canReadPublishedFiles`), and "gone" would be a lie whose fix
 *   deletes the entry. Its `*:upload-remote` row is what moves it.
 */
async function checkMediaDirEntries(
  ops: ValOps,
  input: StudioCheckInput,
  onlyKey?: string,
): Promise<{
  errors: Record<SourcePath, ValidationError[]>;
  hosts: RemoteHostProblem[];
}> {
  const errors: Record<SourcePath, ValidationError[]> = {};
  const mediaDir = mediaDirOf(input);
  if (!mediaDir) {
    return { errors, hosts: [] };
  }
  const files = opsFixFiles(ops, input.fileLastUpdatedByPatchId);
  const remoteEntries: Record<SourcePath, MediaSource> = {};
  const type = mediaDir.type;

  const keys = Object.keys(mediaDir.entries)
    .filter((key) => onlyKey === undefined || key === onlyKey)
    .sort();
  for (const key of keys) {
    const entryPath = Internal.createValPathOfItem(input.moduleFilePath, key);
    if (!entryPath) {
      continue;
    }
    const entry = galleryEntryOf(key);
    if (entry.remote) {
      remoteEntries[entryPath] = { path: key };
      continue;
    }
    const fromPatch = input.fileLastUpdatedByPatchId[entry.localPath] ?? null;
    if (fromPatch === null && !ops.canReadPublishedFiles()) {
      // Nowhere to read it from -- a hosted project's template files are in
      // the built site, not the content service -- so nothing to say about
      // it. Never "gone": that row's fix removes the entry.
      continue;
    }
    if (type === "videos") {
      // A video: there or not, and nothing else. See above.
      const reader = await ops.openBinaryFile(entry.localPath, fromPatch);
      if (reader === null) {
        errors[entryPath] = [
          {
            message:
              "The file is gone, but the directory still lists it. Remove it from the directory, or put the file back.",
            keyError: true,
          },
        ];
      }
      continue;
    }
    const checkFix: ValidationFix =
      type === "images" ? "images:check-all-files" : "files:check-all-files";
    let buffer: Buffer;
    try {
      buffer = await files.readFile(entry.localPath);
    } catch {
      errors[entryPath] = [
        {
          message:
            "The file is gone, but the directory still lists it. Fix removes it from the directory.",
          keyError: true,
          fixes: [checkFix],
        },
      ];
      continue;
    }
    const stored = mediaDir.entries[key];
    if (typeof stored !== "object" || stored === null) {
      // The record schema already reports an entry that is not an object.
      continue;
    }
    const actual =
      type === "images"
        ? await extractImageMetadata(entry.localPath, buffer)
        : await extractFileMetadata(entry.localPath, buffer);
    const mismatches = mediaDirEntryMismatches(type, { ...stored }, actual);
    if (mismatches.length > 0) {
      errors[entryPath] = [
        {
          message: `Does not match the file: ${mismatches
            .map(
              ([field, recorded, read]) =>
                `${field} ${String(recorded ?? "missing")} → ${String(read)}`,
            )
            .join(", ")}.`,
          keyError: true,
          fixes: [checkFix],
        },
      ];
    }
  }

  if (Object.keys(remoteEntries).length === 0) {
    return { errors, hosts: [] };
  }
  const sampleByHost = ops.sourceMode() === "managed";
  const published = sampleByHost
    ? (await ops.getSources()).sources[input.moduleFilePath]
    : undefined;
  const remote = await checkRemoteFiles({
    remoteFiles: remoteEntries,
    existenceOnly: true,
    schemaAt: () => undefined,
    // A directory's entry IS its key: published when the published directory
    // has the same key.
    isPublished: (_, ref) =>
      typeof published === "object" &&
      published !== null &&
      !Array.isArray(published) &&
      ref in published,
    pendingBytes: ops.pendingBytesOf(input.fileLastUpdatedByPatchId),
    sampleByHost,
    ...input.network,
  });
  for (const [path, found] of Object.entries(remote.errors)) {
    errors[path as SourcePath] = (errors[path as SourcePath] ?? []).concat(
      found.map((error) => ({ ...error, keyError: true })),
    );
  }
  return { errors, hosts: remote.hosts };
}

/**
 * Fields that pick from a media directory (`s.image(images)`, `s.file(files)`,
 * `s.font(fonts)`, `s.video(videos)`, a rich text `img: s.image(images)`)
 * whose path the directory, as it is NOW, does not have.
 *
 * The schema only asks when the directory it was evaluated with lacks the
 * path (`galleryMarker`): a gallery change since the build is resolved
 * against the current one, but an entry REMOVED since was still in the built
 * one, so nothing was asked. That is what this page's own Fix does to an
 * entry whose file is gone, and the fields naming it then passed every check.
 *
 * Asked against `input.sources`, the head: a removal that is only pending is
 * still a removal. A path already reported for its gallery is not reported
 * twice. No fix: the field is where another is chosen.
 */
function galleryPicksGone(
  input: StudioCheckInput,
  errors: Record<SourcePath, ValidationError[]>,
): [SourcePath, ValidationError][] {
  const schema = input.schemas[input.moduleFilePath]?.["executeSerialize"]();
  const source = input.sources[input.moduleFilePath];
  if (!schema || source === undefined) {
    return [];
  }
  const picks: {
    sourcePath: SourcePath;
    path: string;
    gallery: string;
    noun: "image" | "file" | "video";
  }[] = [];
  const pick = (
    sourcePath: SourcePath,
    value: unknown,
    gallery: string | undefined,
    noun: "image" | "file" | "video",
  ) => {
    if (gallery && isEntries(value) && typeof value.path === "string") {
      picks.push({ sourcePath, path: value.path, gallery, noun });
    }
  };
  try {
    traverseSchemaSource(
      source,
      schema,
      input.moduleFilePath as string as SourcePath,
      ({ source: value, schema: at, path }) => {
        if (at.type === "image" || at.type === "file" || at.type === "video") {
          pick(path, value, at.referencedModule, at.type);
        } else if (at.type === "richtext") {
          const img = richTextImageSchema(at);
          if (img?.referencedModule) {
            forEachRichTextImage(value, path, (srcPath, src) =>
              pick(srcPath, src, img.referencedModule, "image"),
            );
          }
        }
      },
    );
  } catch {
    // Source that does not fit its schema: the schema's own errors say so.
    return [];
  }
  const found: [SourcePath, ValidationError][] = [];
  for (const { sourcePath, path, gallery, noun } of picks) {
    const entries = input.sources[gallery as ModuleFilePath];
    if (!isEntries(entries)) {
      continue;
    }
    if (Internal.media.galleryKeyOf(path, (key) => key in entries) !== null) {
      continue;
    }
    if (
      (errors[sourcePath] ?? []).some((error) =>
        error.message.includes(`'${path}'`),
      )
    ) {
      continue;
    }
    const what =
      noun === "image"
        ? "The gallery does not have an image"
        : noun === "file"
          ? "The gallery does not have a file"
          : "The set does not have a video";
    found.push([
      sourcePath,
      {
        message: `${what} at '${path}'. Choose another ${noun}.`,
        value: { path },
      },
    ]);
  }
  return found;
}

/** Every `img` node's `src` in a rich text value, with its source path. */
function forEachRichTextImage(
  nodes: unknown,
  path: SourcePath,
  callback: (srcPath: SourcePath, src: unknown) => void,
): void {
  if (!Array.isArray(nodes)) {
    return;
  }
  nodes.forEach((node, index) => {
    const nodePath = Internal.createValPathOfItem(path, index);
    if (!nodePath || !isEntries(node)) {
      return;
    }
    if (node.tag === "img") {
      const srcPath = Internal.createValPathOfItem(nodePath, "src");
      if (srcPath) {
        callback(srcPath, node.src);
      }
    }
    const childrenPath = Internal.createValPathOfItem(nodePath, "children");
    if (childrenPath) {
      forEachRichTextImage(node.children, childrenPath, callback);
    }
  });
}

/** One host row per host, however many passes asked it. */
function mergeHosts(hosts: RemoteHostProblem[]): RemoteHostProblem[] {
  const byHost = new Map<string, RemoteHostProblem>();
  for (const problem of hosts) {
    const seen = byHost.get(problem.host);
    byHost.set(
      problem.host,
      seen
        ? {
            ...seen,
            sourcePaths: [
              ...new Set([...seen.sourcePaths, ...problem.sourcePaths]),
            ],
          }
        : problem,
    );
  }
  return [...byHost.values()];
}

/** One of the files a video value names, as a person names it. */
type VideoFile = {
  /** Where in the video the path is: `["poster", "path"]`. */
  at: string[];
  path: string;
  /** "video", "poster", "subtitle track nb". */
  noun: string;
};

/**
 * The files every video in the module names -- the video, its poster and
 * each caption track -- against the files themselves. The video schema checks
 * none of them: what it can see is the value, and a value naming a file that
 * is gone looks the same as one naming a file that is there.
 *
 * - **Local**: is it there? Read as any other file is: from the pending patch
 *   that wrote it if there is one, else only where published files can be
 *   read (`ValOps.canReadPublishedFiles`). A poster's recorded size and type
 *   are compared with its bytes as well.
 * - **Remote**: is it on its host? Asked as a media directory's entries are
 *   (`existenceOnly`): a video's ref carries no hash of a schema to judge.
 *
 * Every error is at the VIDEO's path and names the file: a path into a video
 * is not one `resolvePath` or the Studio's rows can follow, and the field is
 * where a poster is taken again or a caption track is removed. None has a
 * fix, so the row offers the field.
 *
 * Not checked, deliberately: the video's own width, height and duration
 * against its bytes, which are read in the browser from the upload
 * (`videosetCheckAllFilesPatch` says why), and the segments of a local HLS
 * stream, which are followed from its playlists only by `val validate`.
 */
async function checkVideoFiles(
  ops: ValOps,
  input: StudioCheckInput,
): Promise<{
  errors: Record<SourcePath, ValidationError[]>;
  hosts: RemoteHostProblem[];
}> {
  const errors: Record<SourcePath, ValidationError[]> = {};
  const add = (sourcePath: SourcePath, error: ValidationError) => {
    errors[sourcePath] = (errors[sourcePath] ?? []).concat(error);
  };
  const schema = input.schemas[input.moduleFilePath]?.["executeSerialize"]();
  const source = input.sources[input.moduleFilePath];
  if (!schema || source === undefined) {
    return { errors, hosts: [] };
  }
  const videos: {
    sourcePath: SourcePath;
    fromSet: boolean;
    value: Record<string, unknown>;
  }[] = [];
  try {
    traverseSchemaSource(
      source,
      schema,
      input.moduleFilePath as string as SourcePath,
      ({ source: value, schema: at, path }) => {
        if (at.type === "video" && isEntries(value)) {
          videos.push({
            sourcePath: path,
            fromSet: Boolean(at.referencedModule),
            value,
          });
        }
      },
    );
  } catch {
    // A module whose source does not fit its schema: the schema's own
    // validation says so, and there are no videos to read.
    return { errors, hosts: [] };
  }
  // A video directory's entries are objects to the walk above, and their
  // posters and captions are the DEFAULTS every field picked from them
  // shows. The entry's own file is `checkMediaDirEntries`'s.
  const mediaDir = mediaDirOf(input);
  if (mediaDir?.type === "videos") {
    for (const [key, entry] of Object.entries(mediaDir.entries)) {
      const entryPath = Internal.createValPathOfItem(input.moduleFilePath, key);
      if (entryPath && isEntries(entry)) {
        videos.push({
          sourcePath: entryPath,
          fromSet: true,
          value: { ...entry, path: key },
        });
      }
    }
  }
  const files = opsFixFiles(ops, input.fileLastUpdatedByPatchId);
  /**
   * Remote refs, one set per place in a video (`poster.path`,
   * `captions.1.path`): `checkRemoteFiles` takes one ref per source path,
   * and two tracks in one language are still two files.
   */
  const remoteByPlace = new Map<
    string,
    { noun: string; refs: Record<SourcePath, MediaSource> }
  >();
  for (const { sourcePath, fromSet, value } of videos) {
    for (const file of videoFilesOf(value)) {
      if (file.at[0] === "path" && (fromSet || !hasVideoMetadata(value))) {
        // A set's video is the set's entry to check; one with metadata
        // missing is the schema's `video:add-metadata`, which says when the
        // file is gone (`goneInsteadOfNoMetadata`).
        continue;
      }
      if (Internal.isRemoteMediaPath(file.path)) {
        const place = file.at.join(".");
        const group = remoteByPlace.get(place) ?? { noun: file.noun, refs: {} };
        group.refs[sourcePath] = { path: file.path };
        remoteByPlace.set(place, group);
        continue;
      }
      if (!file.path.startsWith("/public/")) {
        continue;
      }
      const fromPatch = input.fileLastUpdatedByPatchId[file.path] ?? null;
      if (fromPatch === null && !ops.canReadPublishedFiles()) {
        // Nowhere to read it from: see `checkMediaDirEntries`.
        continue;
      }
      if (file.at[0] !== "poster") {
        if ((await ops.openBinaryFile(file.path, fromPatch)) === null) {
          add(sourcePath, { message: goneMessage(file), value });
        }
        continue;
      }
      let buffer: Buffer;
      try {
        buffer = await files.readFile(file.path);
      } catch {
        add(sourcePath, { message: goneMessage(file), value });
        continue;
      }
      const poster = value.poster;
      if (!isEntries(poster)) {
        continue;
      }
      let actual: Awaited<ReturnType<typeof extractImageMetadata>>;
      try {
        actual = await extractImageMetadata(file.path, buffer);
      } catch {
        // Not an image at all: said for this poster, and the rest of the
        // module is still checked.
        add(sourcePath, {
          message: `The poster ${file.path} could not be read as an image. Take the poster again.`,
          value,
        });
        continue;
      }
      const mismatches = (["width", "height", "mimeType"] as const).filter(
        (field) =>
          poster[field] !== undefined &&
          actual[field] !== undefined &&
          actual[field] !== null &&
          poster[field] !== actual[field],
      );
      if (mismatches.length > 0) {
        add(sourcePath, {
          message: `The poster does not match its file: ${mismatches
            .map(
              (field) =>
                `${field} ${String(poster[field])} → ${String(actual[field])}`,
            )
            .join(", ")}. Take the poster again.`,
          value,
        });
      }
    }
  }
  if (remoteByPlace.size === 0) {
    return { errors, hosts: [] };
  }

  const sampleByHost = ops.sourceMode() === "managed";
  const published = sampleByHost
    ? (await ops.getSources()).sources[input.moduleFilePath]
    : undefined;
  const publishedRef = (sourcePath: SourcePath, place: string) => {
    if (published === undefined) {
      return undefined;
    }
    try {
      const [, modulePath] =
        Internal.splitModuleFilePathAndModulePath(sourcePath);
      const video = Internal.resolvePath(modulePath, published, schema).source;
      return videoFilesOf(video).find((file) => file.at.join(".") === place)
        ?.path;
    } catch {
      return undefined;
    }
  };
  const hosts: RemoteHostProblem[] = [];
  for (const [place, { noun, refs }] of remoteByPlace) {
    const checked = await checkRemoteFiles({
      remoteFiles: refs,
      existenceOnly: true,
      existence: { noun, cannotMove: `a ${noun}` },
      schemaAt: () => undefined,
      isPublished: (sourcePath, ref) => publishedRef(sourcePath, place) === ref,
      pendingBytes: ops.pendingBytesOf(input.fileLastUpdatedByPatchId),
      sampleByHost,
      ...input.network,
    });
    for (const [path, found] of Object.entries(checked.errors)) {
      for (const error of found) {
        add(path as SourcePath, error);
      }
    }
    hosts.push(...checked.hosts);
  }
  return { errors, hosts: mergeHosts(hosts) };
}

function videoFilesOf(video: unknown): VideoFile[] {
  return videoPathsOf(video).map(({ at, path }) => {
    if (at[0] === "path") {
      return { at, path, noun: "video" };
    }
    if (at[0] === "poster") {
      return { at, path, noun: "poster" };
    }
    const track =
      isEntries(video) && Array.isArray(video.captions)
        ? video.captions[Number(at[1])]
        : undefined;
    const lang =
      isEntries(track) && typeof track.srclang === "string"
        ? track.srclang
        : at[1];
    // `subtitles` unless it says otherwise, as `validateCaptions` reads it.
    const kind =
      isEntries(track) && track.kind === "captions" ? "caption" : "subtitle";
    return { at, path, noun: `${kind} track ${lang}` };
  });
}

function hasVideoMetadata(video: Record<string, unknown>): boolean {
  return (["mimeType", "width", "height", "duration"] as const).every(
    (field) => video[field] !== undefined,
  );
}

function goneMessage(file: VideoFile): string {
  if (file.noun === "video") {
    return `The video ${file.path} is not in the project. Choose the video again.`;
  }
  if (file.noun === "poster") {
    return `The poster ${file.path} is not in the project. Take the poster again.`;
  }
  return `The ${file.noun} ${file.path} is not in the project. Choose it again, or remove the track.`;
}

export type StudioFixResult =
  | {
      status: "ok";
      patch: Patch;
      remainingErrors: FixPatchRemainingError[];
    }
  | { status: "unknown-module" }
  | { status: "not-in-studio" }
  | { status: "not-found" };

/**
 * The patch that fixes one error, built from the server's own reading of the
 * module rather than from the error the caller saw.
 *
 * The caller names the error by where it is and which fix it wants; the error
 * itself is found again here. That is what keeps a stale or hand-written
 * request from steering `createFixPatch` (CLAUDE.md, "Adding a ValidationFix
 * code"), and it is what lets an error reported at a FIELD be fixed at the
 * media value it belongs to: `validateFiles` reports a wrong width at
 * `…"hero"."width"`, while the fix rewrites `…"hero"`.
 *
 * Only {@link isStudioFix} codes are built. The others need a disk or a
 * remote host this server may not have, and are the CLI's for now.
 */
export async function fixForStudio(
  ops: ValOps,
  input: StudioCheckInput & { sourcePath: SourcePath; fix: ValidationFix },
): Promise<StudioFixResult> {
  const { moduleFilePath, schemas, sources, fix } = input;
  if (!isStudioFix(fix)) {
    return { status: "not-in-studio" };
  }
  const schema = schemas[moduleFilePath];
  if (!schema) {
    return { status: "unknown-module" };
  }
  const jsonEntries = await jsonEntriesAt(
    ops,
    schemas,
    moduleFilePath,
    input.chain,
  );
  const validation = await ops.validateSources(
    schemas,
    sources,
    undefined,
    [moduleFilePath],
    jsonEntries ? { [moduleFilePath]: jsonEntries } : undefined,
  );
  const found = await findError(
    ops,
    validation.errors[moduleFilePath]?.validations ?? {},
    validation.files,
    validation.remoteFiles,
    input,
  );
  if (!found) {
    return { status: "not-found" };
  }
  let res: Awaited<ReturnType<typeof createFixPatch>>;
  try {
    res = await createFixPatch(
      {
        // Nothing a Studio fix runs reads `projectRoot`: every byte goes through
        // `files`. An empty root means a fix that slipped past that fails to
        // find its file rather than reading one off this server's disk.
        projectRoot: "",
        // A re-derived ref stays on the host it was on. Moving refs to another
        // host is its own fix (step 6 of the plan), not a side effect of this.
        remoteHost: found.remoteHost ?? DEFAULT_VAL_REMOTE_HOST,
        files: opsFixFiles(ops, input.fileLastUpdatedByPatchId),
        askHostProject: input.network?.askHostProject,
      },
      true,
      found.sourcePath,
      found.error,
      {},
      found.moduleSource ??
        withJsonEntries(sources[moduleFilePath], jsonEntries),
      schema["executeSerialize"](),
    );
  } catch (err) {
    // A fix that throws -- a file it has to read that is not there -- is a
    // fix that could not be made, said the way every other one is: a 500
    // put "POST /validate/fix failed" on the row, behind a Try again that
    // failed the same way every time.
    return {
      status: "ok",
      patch: [],
      remainingErrors: [
        {
          ...found.error,
          message: err instanceof Error ? err.message : String(err),
          fixes: undefined,
        },
      ],
    };
  }
  if (!res) {
    return { status: "not-found" };
  }
  return {
    status: "ok",
    patch: res.patch,
    remainingErrors: res.remainingErrors,
  };
}

async function findError(
  ops: ValOps,
  validations: Record<SourcePath, ValidationError[]>,
  files: Record<SourcePath, FileSource>,
  remoteFiles: Record<SourcePath, MediaSource>,
  input: StudioCheckInput & { sourcePath: SourcePath; fix: ValidationFix },
): Promise<
  | {
      sourcePath: SourcePath;
      error: ValidationError;
      remoteHost?: string;
      /** What `createFixPatch` is to treat as the module, when not all of it. */
      moduleSource?: Source;
    }
  | undefined
> {
  const { sourcePath, fix } = input;
  const reported = validations[sourcePath]?.find((error) =>
    error.fixes?.includes(fix),
  );
  if (reported) {
    return { sourcePath, error: reported };
  }
  if (fix === "images:check-all-files" || fix === "files:check-all-files") {
    // One entry, checked again on its own: a row whose file someone has since
    // put back, or whose entry someone already fixed, is "not found".
    const mediaDir = mediaDirOf(input);
    const [, modulePath] =
      Internal.splitModuleFilePathAndModulePath(sourcePath);
    const [key, ...rest] = modulePath
      ? Internal.splitModulePath(modulePath)
      : [];
    if (!mediaDir || key === undefined || rest.length > 0) {
      return undefined;
    }
    const checked = await checkMediaDirEntries(ops, input, key);
    const error = checked.errors[sourcePath]?.find((candidate) =>
      candidate.fixes?.includes(fix),
    );
    if (!error) {
      return undefined;
    }
    return {
      // `createFixPatch` fixes a directory at its root, every entry it is
      // handed: so it is handed this one.
      sourcePath: Internal.parentOfSourcePath(sourcePath),
      error: {
        message: error.message,
        value: { dir: mediaDir.dir, type: mediaDir.type },
        fixes: [fix],
      },
      moduleSource: { [key]: mediaDir.entries[key] },
    };
  }
  if (
    fix === "image:check-remote" ||
    fix === "file:check-remote" ||
    fix === "remote:rewrite-host"
  ) {
    // Every remote value is in `remoteFiles`, sound or not, so check it again
    // before rewriting it: a ref someone already fixed, or whose host serves
    // the project again, is "not found", not a download and an identical ref.
    const value = remoteFiles[sourcePath];
    if (!value) {
      return undefined;
    }
    const checked = await ops.validateRemoteFiles(
      input.schemas,
      input.sources,
      { [sourcePath]: value },
      input.fileLastUpdatedByPatchId,
      input.network,
    );
    const found = checked.errors[sourcePath]?.find((error) =>
      error.fixes?.includes(fix),
    );
    const parsed = Internal.remote.splitRemoteRef(value.path);
    if (!found || parsed.status === "error") {
      return undefined;
    }
    return { sourcePath, error: found, remoteHost: parsed.remoteHost };
  }
  if (fix !== "image:check-metadata" && fix !== "file:check-metadata") {
    return undefined;
  }
  // A metadata mismatch is reported by `validateFiles`, at the field that is
  // wrong, and always as `image:check-metadata` — even for a file, which has
  // no width to read. So the media value is found from the field, and the fix
  // is chosen by what its schema says it is.
  for (const [mediaPathS, value] of Object.entries(files)) {
    const mediaPath = mediaPathS as SourcePath;
    const type = mediaTypeAt(mediaPath, input);
    if (!type) {
      continue;
    }
    const fieldPaths = getFieldsForType(type).map((field) =>
      Internal.createValPathOfItem(mediaPath, field),
    );
    if (mediaPath === sourcePath || fieldPaths.includes(sourcePath)) {
      // Every image with metadata is in `files`, right or wrong — being there
      // only means "not yet compared with its bytes". So compare it, and fix
      // only one that is actually wrong: a stale request for an image someone
      // has since fixed is "not found", not an empty patch.
      const mismatches = await ops.validateFiles(
        input.schemas,
        input.sources,
        { [mediaPath]: value },
        input.fileLastUpdatedByPatchId,
      );
      if (Object.keys(mismatches).length === 0) {
        return undefined;
      }
      return {
        sourcePath: mediaPath,
        error: {
          message: "Metadata does not match the file",
          value,
          fixes: [
            type === "image" ? "image:check-metadata" : "file:check-metadata",
          ],
        },
      };
    }
  }
  return undefined;
}

function mediaTypeAt(
  sourcePath: SourcePath,
  { moduleFilePath, schemas, sources }: StudioCheckInput,
): "image" | "file" | undefined {
  const schema = schemas[moduleFilePath];
  if (!schema) {
    return undefined;
  }
  const [, modulePath] = Internal.splitModuleFilePathAndModulePath(sourcePath);
  try {
    const { schema: atPath } = Internal.resolvePath(
      modulePath,
      sources[moduleFilePath],
      schema["executeSerialize"](),
    );
    // A rich text image's `src` resolves to the rich text, whose images
    // are images: without this, Fix on one said "no longer there".
    return atPath.type === "image" || atPath.type === "file"
      ? atPath.type
      : atPath.type === "richtext"
        ? "image"
        : undefined;
  } catch {
    return undefined;
  }
}

/**
 * {@link FixFiles} over whatever store this server has: the disk in fs mode,
 * the content service in http mode. A file a pending patch wrote is read from
 * that patch, as `validateFiles` reads it, so a fix is made from the bytes
 * the check was made from.
 */
export function opsFixFiles(
  ops: ValOps,
  fileLastUpdatedByPatchId: PatchAnalysis["fileLastUpdatedByPatchId"],
): FixFiles {
  const readFile = async (filePath: string) => {
    const fromPatch = fileLastUpdatedByPatchId[filePath];
    const buffer = fromPatch
      ? await ops.getBase64EncodedBinaryFileFromPatch(
          filePath,
          fromPatch.patchId,
          fromPatch.remote,
        )
      : await ops.getBinaryFile(filePath);
    if (buffer === null) {
      throw new Error(`Could not read ${filePath}`);
    }
    // A view of the same bytes, not a copy: the readers below take a Buffer,
    // and ops answer with a Uint8Array because they run in a browser too.
    return Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  };
  return {
    readFile,
    readVideoMetadata: async (filePath) =>
      extractVideoMetadata(filePath, await readFile(filePath)),
    readRemoteFile: readRemoteFileOverHttp,
    saveRemoteFile: async () => ({
      status: "error",
      error:
        "Downloading a remote file is not available in the Studio yet. Run `val validate --fix` in the project.",
    }),
  };
}

/**
 * A remote file's bytes, downloaded and kept nowhere: this server may have no
 * disk to keep them on (http mode, a Worker on the platform).
 *
 * A platform ref whose host fails is read from the project's own
 * `valstart.dev` address instead (`fallbackRefOf`), and those bytes are kept
 * only if they hash to what the ref names: a different host answering is safe
 * because of that check, and only because of it.
 */
const readRemoteFileOverHttp: FixFiles["readRemoteFile"] = async (ref) => {
  const first = await fetchBytes(ref);
  if (first.status === "success") {
    return first;
  }
  const fallback = fallbackRefOf(ref);
  const parsed = Internal.remote.splitRemoteRef(ref);
  if (fallback === null || parsed.status === "error") {
    return first;
  }
  const second = await fetchBytes(fallback);
  if (second.status === "success" && second.fileHash === parsed.fileHash) {
    return second;
  }
  return first;
};

async function fetchBytes(url: string): ReturnType<FixFiles["readRemoteFile"]> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) {
      return {
        status: "error",
        error:
          res.status === 404 || res.status === 410
            ? `The file is no longer at its address (HTTP ${res.status}). Choose the file again.`
            : `The file could not be downloaded from its address: HTTP ${res.status}.`,
      };
    }
    const fileBuffer = Buffer.from(await res.arrayBuffer());
    return {
      status: "success",
      fileBuffer,
      fileHash: Internal.remote.getFileHash(fileBuffer),
    };
  } catch (err) {
    return {
      status: "error",
      error: `The file could not be downloaded from its address: ${err instanceof Error ? err.message : "unknown error"}.`,
    };
  }
}
