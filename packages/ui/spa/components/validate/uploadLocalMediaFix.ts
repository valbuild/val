import {
  DEFAULT_VAL_REMOTE_HOST,
  Internal,
  Json,
  ModuleFilePath,
  PatchId,
  SerializedFileSchema,
  SerializedImageSchema,
  SerializedRecordSchema,
  SerializedSchema,
  SerializedVideoSchema,
  SourcePath,
} from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import { richTextImageSchema } from "@valbuild/shared/internal";
import type { System } from "../../stores/createSystem";
import type { RemoteFilesState } from "../../hooks/useRemoteSettings";
import { getRemoteFilesError } from "../fields/remoteFilesError";
import type { SourceStore } from "../../stores/SourceStore";
import type { PatchStore } from "../../stores/PatchStore";
import { jsonValuesLoadRequirements } from "../jsonValuesLoadRequirements";
import { loadForReferenceScan } from "../loadForReferenceScan";
import { getFileReferrers } from "../getReferencedFiles";
import { getKeysOf } from "../getKeysOf";
import {
  fetchMediaBlob,
  fetchMediaBytes,
  browserFetch,
  type FetchLike,
} from "../../utils/fetchMediaBytes";
import { mediaUrlOf } from "../../utils/mediaUrl";
import type { MediaReferrer } from "../../utils/renameMediaFile";
import {
  buildLocalMediaUploadPatches,
  LocalMediaUploadTarget,
  RemoteUploadSettings,
  StudioUploadFix,
} from "../../utils/uploadLocalMedia";
import {
  placeLocalVideoFiles,
  videoFieldUploadPatch,
  videoPathsOf,
  videosetEntrySchema,
  videosetEntryUploadPatches,
  type ReadLocalFile,
} from "../../utils/video/uploadLocalVideo";
import { sha256Hex } from "../../utils/video/sha256";

export type UploadLocalMediaResult =
  | {
      status: "ok";
      /** Every patch written, the gallery's first: what Undo removes. */
      patchIds: PatchId[];
      summary: string;
    }
  | {
      status: "error";
      message: string;
      /** Whether pressing Fix again can help. */
      retry: boolean;
      /**
       * A file it needs is not there: the field or entry is where to choose
       * it again or take it out, and Fix can work once that is done.
       */
      open?: true;
    };

type Failure = Extract<UploadLocalMediaResult, { status: "error" }>;

/** The patches a fix writes: the primary carries the bytes and goes first. */
type UploadPatches = {
  primary: { moduleFilePath: ModuleFilePath; patch: Patch };
  referrers: { moduleFilePath: ModuleFilePath; patch: Patch }[];
  /** What went up, for the row: `dusk.mp4 and 1 more file`. */
  what: string;
};

/**
 * Where a fix's uploads go, or why they cannot go anywhere yet: what
 * `/remote/settings` said (`remoteFilesStateOf`), with the bucket picked from
 * it (`uploadDestinationOf`).
 */
export type UploadDestination =
  | { status: "ready"; remote: RemoteUploadSettings }
  /** `retry`: whether pressing Fix again can help. */
  | { status: "unavailable"; message: string; retry: boolean };

export type UploadLocalMediaDeps = {
  system: System | null;
  /** `null` until the schemas have loaded. */
  schemas: Record<ModuleFilePath, SerializedSchema> | null;
  destination: UploadDestination;
  /**
   * How a file's bytes are read back from where the Studio shows them: the
   * browser's `fetch` in the Studio, the network in a scenario.
   */
  fetch?: FetchLike;
};

/**
 * The Validate page's **Fix** for a local file in a project with remote files
 * (`*:upload-remote`): the files go up the way any Studio upload does. The
 * rules are in `uploadLocalMedia.ts` and `video/uploadLocalVideo.ts`; this is
 * the part that talks to the stores, in the order `useRenameMediaFile` does
 * it:
 *
 * 1. **Load what the reference scan needs** (a gallery or video set entry
 *    only), and refuse if it cannot be complete: a rename on a partial scan
 *    leaves fields naming an entry that no longer exists.
 * 2. **Read the bytes** back from where the Studio shows them.
 * 3. **Write the entry's or the field's own patch, and wait for it.** It
 *    carries the upload, so it is the step that can fail; nothing else is
 *    written if it does.
 * 4. **Point the fields that picked the entry at the ref**, one patch per
 *    module, only after (3) landed.
 *
 * `useUploadLocalMedia` binds it to the Studio's hooks; the scenarios call
 * it as it is.
 */
export async function uploadLocalMediaFix(
  deps: UploadLocalMediaDeps,
  sourcePath: SourcePath,
  fix: StudioUploadFix,
): Promise<UploadLocalMediaResult> {
  const { system, schemas, destination } = deps;
  if (system === null) {
    return {
      status: "error",
      message: "Cannot upload: no store system is mounted.",
      retry: false,
    };
  }
  if (schemas === null) {
    return {
      status: "error",
      message: "The schemas have not loaded yet, so nothing was uploaded.",
      retry: true,
    };
  }
  if (destination.status !== "ready") {
    return {
      status: "error",
      message: destination.message,
      retry: destination.retry,
    };
  }
  const remote = destination.remote;
  const { sourceStore, patchStore } = system;
  const filePatchIds = patchStore.filePatchIds();
  const fetchImpl = deps.fetch ?? browserFetch;
  let located: Located | Failure;
  try {
    located = await locate(sourcePath, fix, schemas, sourceStore, filePatchIds);
  } catch (err) {
    // `resolvePath` throws for a path the content does not have as it is
    // loaded now: one edited away, or in a `.jsonValues()` entry that has
    // not loaded yet. A second press can find the second.
    located = {
      status: "error",
      message: `Val could not find this file in the content as it is now, so nothing was uploaded: ${err instanceof Error ? err.message : String(err)}. Press Fix again, or check the module again if it has changed.`,
      retry: true,
    };
  }
  if ("status" in located) {
    return located;
  }
  const built =
    located.mediaType === "video"
      ? await videoPatches(located, remote, filePatchIds, fetchImpl)
      : await imageOrFilePatches(located, remote, filePatchIds, fetchImpl);
  if ("status" in built) {
    return built;
  }
  return writeAll(
    patchStore,
    (patchIds) => system.discard(patchIds),
    built,
    located.mediaType === "image" ? "image" : "file",
  );
}

/**
 * Where a fix's uploads go, from what `/remote/settings` said and the bucket
 * the Studio picked from it.
 */
export function uploadDestinationOf(
  remoteFiles: RemoteFilesState,
  bucket: string | null,
): UploadDestination {
  if (remoteFiles.status === "inactive") {
    // Asked once per Studio, so pressing Fix again asks nobody anything:
    // no Try again. The message says what is wrong in its own words.
    return {
      status: "unavailable",
      // The Studio's own sentence for why, which says what to do about it
      // (`val login`, the project id and where it comes from), rather than
      // the server's, which is written for the log.
      message: `Nothing was uploaded. ${getRemoteFilesError(remoteFiles.reason)}`,
      retry: false,
    };
  }
  if (remoteFiles.status !== "ready" || bucket === null) {
    return {
      status: "unavailable",
      message: "Uploads are still being prepared, so nothing was uploaded.",
      retry: true,
    };
  }
  return {
    status: "ready",
    remote: {
      publicProjectId: remoteFiles.publicProjectId,
      bucket,
      coreVersion: remoteFiles.coreVersion,
      remoteHost: remoteFiles.remoteHost || DEFAULT_VAL_REMOTE_HOST,
    },
  };
}

/** Where the fix is: a field of its own, or an entry of a collection. */
type Located = { mediaType: "image" | "file" | "video" } & (
  | {
      kind: "field";
      moduleFilePath: ModuleFilePath;
      patchPath: string[];
      schema:
        | SerializedImageSchema
        | SerializedFileSchema
        | SerializedVideoSchema;
      value: { path: string } & Record<string, Json>;
    }
  | {
      kind: "entry";
      moduleFilePath: ModuleFilePath;
      /** Patch path of the collection record (`[]` for a module root). */
      patchPath: string[];
      record: SerializedRecordSchema;
      key: string;
      entry: Record<string, Json>;
      existingKeys: readonly string[];
      referrers: MediaReferrer[];
      /**
       * The `s.keyOf()` fields naming the entry. They hold its KEY, which
       * the upload changes to the ref, so they are pointed at the new one:
       * left alone, each was "Key does not exist" on the next check.
       */
      keyRefs: SourcePath[];
    }
);

async function imageOrFilePatches(
  located: Located,
  remote: RemoteUploadSettings,
  filePatchIds: ReadonlyMap<string, string>,
  fetchImpl: FetchLike,
): Promise<UploadPatches | Failure> {
  const localPath = located.kind === "field" ? located.value.path : located.key;
  const filename = filenameOf(localPath);
  const url = mediaUrlOf(localPath, filePatchIds);
  if (url === null) {
    return {
      status: "error",
      message: `Val does not know where ${filename} is served from, so nothing was uploaded.`,
      retry: false,
    };
  }
  const mimeType =
    located.kind === "field" ? located.value.mimeType : located.entry.mimeType;
  const fetched = await fetchMediaBytes(
    url,
    filename,
    typeof mimeType === "string" ? mimeType : undefined,
    fetchImpl,
  );
  if (fetched.status === "error") {
    return fetched.notFound
      ? {
          status: "error",
          message: `${notThere(fetched.message)} Choose it again${located.kind === "entry" ? ", or remove it," : ""} and then Fix.`,
          // A file that is not there will not be there on a second press.
          retry: false,
          open: true,
        }
      : {
          status: "error",
          message: `${fetched.message} Nothing was uploaded.`,
          retry: true,
        };
  }
  let target: LocalMediaUploadTarget;
  if (located.kind === "entry") {
    target = {
      kind: "gallery-entry",
      moduleFilePath: located.moduleFilePath,
      patchPath: located.patchPath,
      key: located.key,
      record: located.record,
      entry: located.entry,
      existingKeys: located.existingKeys,
      referrers: located.referrers,
    };
  } else if (located.schema.type !== "video") {
    target = {
      kind: "field",
      moduleFilePath: located.moduleFilePath,
      patchPath: located.patchPath,
      schema: located.schema,
      value: located.value,
    };
  } else {
    return {
      status: "error",
      message: "Not an image or a file.",
      retry: false,
    };
  }
  const built = buildLocalMediaUploadPatches({
    target,
    bytes: fetched.bytes,
    remote,
  });
  if (built.status === "error") {
    return { ...built, retry: false };
  }
  return withKeyRefs(
    { ...built.patches, what: filename },
    located.kind === "entry" ? located.keyRefs : [],
    built.patches.ref,
  );
}

async function videoPatches(
  located: Located,
  remote: RemoteUploadSettings,
  filePatchIds: ReadonlyMap<string, string>,
  fetchImpl: FetchLike,
): Promise<UploadPatches | Failure> {
  const read: ReadLocalFile = async (localPath) => {
    const filename = filenameOf(localPath);
    const url = mediaUrlOf(localPath, filePatchIds);
    if (url === null) {
      throw new Error(`Val does not know where ${filename} is served from.`);
    }
    const fetched = await fetchMediaBlob(url, filename, undefined, fetchImpl);
    if (fetched.status === "error") {
      throw fetched.notFound
        ? new UnreadableFile(
            // All or nothing: a video half uploaded is one no page can play.
            `${notThere(fetched.message)} Choose it again or remove it from the video, and then Fix.`,
            false,
            true,
          )
        : new UnreadableFile(
            `${fetched.message} Nothing was uploaded.`,
            true,
            false,
          );
    }
    return new Uint8Array(await fetched.blob.arrayBuffer());
  };
  const video: Record<string, Json> =
    located.kind === "field"
      ? located.value
      : { ...located.entry, path: located.key };
  const schema =
    located.kind === "entry"
      ? videosetEntrySchema(located.record)
      : located.schema.type === "video"
        ? located.schema
        : null;
  if (schema === null) {
    return { status: "error", message: "Not a video.", retry: false };
  }
  // A field picked from a set names the SET's video: only its own poster and
  // captions are its to move. The set's entry moves the video, and the fields
  // that name it with it.
  const paths = videoPathsOf(video).filter(
    ({ at }) =>
      !(
        located.kind === "field" &&
        schema.referencedModule &&
        at[0] === "path"
      ),
  );
  let files;
  try {
    files = await placeLocalVideoFiles({
      paths,
      video,
      schema,
      remote,
      read,
      sha256: sha256Hex,
    });
  } catch (err) {
    if (err instanceof UnreadableFile) {
      return {
        status: "error",
        message: err.message,
        retry: err.retry,
        ...(err.gone ? { open: true } : {}),
      };
    }
    return {
      status: "error",
      message: `${err instanceof Error ? err.message : String(err)} Nothing was uploaded.`,
      retry: true,
    };
  }
  if (files.length === 0) {
    return {
      status: "error",
      message: "This video has no local files left. Check the module again.",
      retry: false,
    };
  }
  const named = paths
    .map(({ path }) => files.find((file) => file.localPath === path))
    .filter((file) => file !== undefined);
  const first = named[0] ?? files[0];
  const others = named.length - 1;
  const what = `${filenameOf(first.localPath)}${
    others > 0 ? ` and ${others} more ${others === 1 ? "file" : "files"}` : ""
  }`;
  if (located.kind === "field") {
    return {
      primary: {
        moduleFilePath: located.moduleFilePath,
        patch: videoFieldUploadPatch(located.patchPath, located.value, files),
      },
      referrers: [],
      what,
    };
  }
  const built = videosetEntryUploadPatches({
    moduleFilePath: located.moduleFilePath,
    patchPath: located.patchPath,
    key: located.key,
    entry: located.entry,
    existingKeys: located.existingKeys,
    referrers: located.referrers,
    files,
  });
  if (built.status === "error") {
    return { ...built, retry: false };
  }
  return withKeyRefs(
    { primary: built.primary, referrers: built.referrers, what },
    located.keyRefs,
    built.newKey,
  );
}

/**
 * The upload's patches, and the `s.keyOf()` fields naming the entry pointed
 * at its new key -- in the same patch as the module's other referrers, so a
 * module is written once.
 */
function withKeyRefs(
  patches: UploadPatches,
  keyRefs: readonly SourcePath[],
  newKey: string,
): UploadPatches {
  if (keyRefs.length === 0) {
    return patches;
  }
  const byModule = new Map<ModuleFilePath, Patch>(
    patches.referrers.map(({ moduleFilePath, patch }) => [
      moduleFilePath,
      [...patch],
    ]),
  );
  for (const keyRef of keyRefs) {
    const [moduleFilePath, modulePath] =
      Internal.splitModuleFilePathAndModulePath(keyRef);
    const patch = byModule.get(moduleFilePath) ?? [];
    patch.push({
      op: "replace",
      path: Internal.createPatchPath(modulePath),
      value: newKey,
    });
    byModule.set(moduleFilePath, patch);
  }
  return {
    ...patches,
    referrers: [...byModule].map(([moduleFilePath, patch]) => ({
      moduleFilePath,
      patch,
    })),
  };
}

/** A file a video's reader could not read, and whether reading again can help. */
/** "Could not read x (HTTP 404)": said as a file that is not there. */
function notThere(message: string): string {
  return `${message.replace(/\.$/, "")}: it is not where the site serves it, so nothing was uploaded.`;
}

class UnreadableFile extends Error {
  constructor(
    message: string,
    readonly retry: boolean,
    /** Not there at all: see `open` on the result. */
    readonly gone: boolean,
  ) {
    super(message);
  }
}

async function writeAll(
  patchStore: PatchStore,
  discard: (patchIds: PatchId[]) => Promise<{ status: string }>,
  { primary, referrers, what }: UploadPatches,
  fileType: "image" | "file",
): Promise<UploadLocalMediaResult> {
  const write = (moduleFilePath: ModuleFilePath, patch: Patch) =>
    patchStore.createPatch(
      moduleFilePath,
      patch,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fileType,
    );
  const written = await write(primary.moduleFilePath, primary.patch);
  if (written.status !== "created") {
    return {
      status: "error",
      message: `The file could not be uploaded, so nothing was changed: ${written.message}`,
      retry: true,
    };
  }
  const patchIds: PatchId[] = [written.record.patchId];
  const failed: string[] = [];
  for (const referrer of referrers) {
    const res = await write(referrer.moduleFilePath, referrer.patch);
    if (res.status === "created") {
      patchIds.push(res.record.patchId);
    } else {
      failed.push(`${referrer.moduleFilePath}: ${res.message}`);
    }
  }
  if (failed.length > 0) {
    // The fields that could not follow would name an entry that is gone, so
    // all of it is taken back: half a fix is worse than none, and a row that
    // read "fixed" over it would drop out of the count.
    const rolledBack = await discard(patchIds);
    if (rolledBack.status === "discarded") {
      return {
        status: "error",
        message: `Nothing was changed: the fields using ${what} could not be pointed at the upload (${failed.join("; ")}).`,
        retry: true,
      };
    }
    // Could not take it back either: say so, and leave Undo to do it.
    return {
      status: "ok",
      patchIds,
      summary: `Uploaded ${what}, but these could not be pointed at it and name an entry that is no longer there: ${failed.join("; ")}. Undo, then press Fix again.`,
    };
  }
  const using =
    referrers.length > 0
      ? `, and pointed ${referrers.length} ${referrers.length === 1 ? "module" : "modules"} using it at the upload`
      : "";
  return {
    status: "ok",
    patchIds,
    summary: `Uploads ${what} when published${using}.`,
  };
}

async function locate(
  sourcePath: SourcePath,
  fix: StudioUploadFix,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sourceStore: SourceStore,
  filePatchIds: ReadonlyMap<string, string>,
): Promise<Located | Failure> {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(sourcePath);
  // A read, before the module's source is looked at: inside a `.jsonValues()`
  // entry the source holds a marker until someone asks for the entry, and the
  // Validate page is often the first to. Without it, Fix on an image in an
  // entry that no editor had opened failed every time.
  const read = await sourceStore.get(sourcePath, null);
  if (read.status === "error") {
    return {
      status: "error",
      message: `Val could not read this file's content, so nothing was uploaded: ${read.message}`,
      retry: true,
    };
  }
  const moduleSchema = schemas[moduleFilePath];
  const moduleSource = sourceStore.moduleSource(moduleFilePath);
  if (moduleSchema === undefined || moduleSource === undefined) {
    return {
      status: "error",
      message: `${moduleFilePath} is not loaded, so nothing was uploaded.`,
      retry: true,
    };
  }
  if (
    fix === "image:upload-remote" ||
    fix === "file:upload-remote" ||
    fix === "video:upload-remote"
  ) {
    const resolved = Internal.resolvePath(
      modulePath,
      moduleSource,
      moduleSchema,
    );
    // A rich text image's `src` resolves to the RICH TEXT schema when the
    // schema is serialized: the image schema is its `img` option.
    const schema =
      resolved.schema.type === "richtext"
        ? richTextImageSchema(resolved.schema)
        : resolved.schema;
    const value = resolved.source;
    if (
      schema === null ||
      (schema.type !== "image" &&
        schema.type !== "file" &&
        schema.type !== "video") ||
      !isJsonObject(value) ||
      typeof value.path !== "string"
    ) {
      return {
        status: "error",
        message: "This is no longer a local file. Check the module again.",
        retry: false,
      };
    }
    return {
      kind: "field",
      mediaType: schema.type,
      moduleFilePath,
      patchPath: Internal.createPatchPath(modulePath),
      schema,
      value: { ...value, path: value.path },
    };
  }

  // An entry of a collection: its key is the last segment of its path.
  const segments = modulePath ? Internal.splitModulePath(modulePath) : [];
  const key = segments[segments.length - 1];
  const [, recordModulePath] = Internal.splitModuleFilePathAndModulePath(
    Internal.parentOfSourcePath(sourcePath),
  );
  const record = Internal.resolvePath(
    recordModulePath,
    moduleSource,
    moduleSchema,
  );
  const entries = record.source;
  const entry =
    isJsonObject(entries) && key !== undefined ? entries[key] : undefined;
  if (
    key === undefined ||
    record.schema.type !== "record" ||
    !isJsonObject(entries) ||
    !isJsonObject(entry)
  ) {
    return {
      status: "error",
      message: "This entry is no longer there. Check the module again.",
      retry: false,
    };
  }
  for (const kind of ["file", "keyOf"] as const) {
    const loaded = await loadForReferenceScan(
      sourceStore,
      jsonValuesLoadRequirements(schemas, { kind, module: moduleFilePath }),
      "upload this file",
    );
    if (loaded.status === "error") {
      return { status: "error", message: loaded.message, retry: true };
    }
  }
  // `getKeysOf` reads a module's root record, which a media directory is.
  const keyRefs = recordModulePath
    ? []
    : getKeysOf(schemas, sourceStore.allSources(), moduleFilePath, key);
  const referrers: MediaReferrer[] = [];
  for (const referrer of getFileReferrers(
    schemas,
    sourceStore.allSources(),
    moduleFilePath,
    key,
  )) {
    if (referrer.path !== null) {
      referrers.push({
        sourcePath: referrer.sourcePath,
        path: referrer.path,
        hasPatchId: referrer.hasPatchId || filePatchIds.has(referrer.path),
      });
    }
  }
  return {
    kind: "entry",
    moduleFilePath,
    patchPath: recordModulePath
      ? Internal.createPatchPath(recordModulePath)
      : [],
    mediaType:
      fix === "videos:upload-remote"
        ? "video"
        : fix === "files:upload-remote"
          ? "file"
          : "image",
    record: record.schema,
    key,
    entry,
    existingKeys: Object.keys(entries),
    referrers,
    keyRefs,
  };
}

function filenameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function isJsonObject(value: unknown): value is { [key: string]: Json } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
