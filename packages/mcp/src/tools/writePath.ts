import { randomUUID } from "node:crypto";
import { Internal } from "@valbuild/core";
import type {
  ModuleFilePath,
  PatchId,
  SourcePath,
  ValidationError,
} from "@valbuild/core";
import {
  JSONOps,
  applyPatch,
  deepClone,
  type Operation,
  type Patch,
  type ParentRef,
  type ReadonlyJSONValue,
  type JSONValue,
} from "@valbuild/core/patch";
import { result } from "@valbuild/core/fp";
import {
  chainHeadOf,
  filterBlockingValidationErrors,
} from "@valbuild/shared/internal";
import type {
  ExternalCallOpts,
  PatchAnalysis,
  Sources,
  ValOps,
} from "@valbuild/server";
import type { ValToolDeps, ValToolState } from "./defineTool";
import { externalOptsOf, refuseExternal, type ValToolError } from "./types";

/**
 * Everything the Studio does client-side before a patch can be saved, done
 * server-side.
 *
 * Three things had no server equivalent, and each is a way to be quietly wrong:
 * where the patch id comes from, what the patch says its parent is, and whether
 * the result would even be valid. `docs/plans/mcp.md` Part C is the design.
 */

const jsonOps = new JSONOps();

/**
 * A patch id, minted before the write is attempted.
 *
 * Same shape the Studio mints (a v4 UUID), and minting one that never gets used
 * costs nothing — ids are not registered anywhere until a patch carries them.
 */
export function mintPatchId(): PatchId {
  // A branded string has no constructor; this is the same conversion the Studio
  // and ValServer both make.
  return randomUUID() as PatchId;
}

/**
 * What the new patch should hang off: the HEAD of the chain, by the same rule
 * the Studio uses — see `chainHeadOf`.
 *
 * Note the asymmetry between the two backends: `ValOpsFS` ignores `parentRef`
 * entirely because its append-only ordering log defines order, while
 * `ValOpsHttp` sends it up as `parentPatchId` for optimistic concurrency. So a
 * wrong value here is invisible locally and a conflict in production — which is
 * why this is derived fresh rather than remembered.
 */
export async function deriveParentRef(
  // Only the base sha, for an empty chain — so a caller (or a test) need not
  // construct a whole store to ask.
  ops: Pick<ValOps, "getBaseSha">,
  // Only the ids matter, so this accepts either shape `fetchPatches` can
  // return — the metadata-only variant omits the ops but keeps the ids.
  patches: {
    patches: readonly { patchId: PatchId }[];
    headPatchId?: PatchId | null;
  },
): Promise<ParentRef> {
  const patchId = chainHeadOf(
    patches.headPatchId,
    patches.patches.map((patch) => patch.patchId),
  );
  if (patchId !== null) {
    return { type: "patch", patchId };
  }
  return { type: "head", headBaseSha: await ops.getBaseSha() };
}

/**
 * Would this patch leave the content valid?
 *
 * Applied to a **clone** of the sources, never the real ones: `applyPatch`
 * mutates the document it is given, and ValOps carries a standing note that
 * add operations misbehave without a clone. Validating in place would corrupt
 * the sources every later call in this process reads.
 *
 * Server-side this is strictly better than the Studio's speculative check.
 * `getSchemas()` returns real `Schema` instances, so the user's own `validate`
 * closures run — and those are not carried by the serialized schema the browser
 * has, which means the browser cannot run them at all.
 */
export async function validateSpeculatively(
  ops: ValOps,
  state: ValToolState,
  moduleFilePath: ModuleFilePath,
  patch: Patch,
  /** Bytes already staged for the patch this validates — see {@link PendingFiles}. */
  pendingFiles: PendingFiles = {},
  external: ExternalCallOpts = {},
): Promise<
  | { status: "valid" }
  /** Applicable, but the result would not be publishable. */
  | { status: "invalid"; errors: string }
  /** The patch does not fit the content at all, so there is nothing to judge. */
  | { status: "unapplicable"; result: ValToolError }
> {
  const current = state.sources[moduleFilePath];
  if (current === undefined) {
    return {
      status: "unapplicable",
      result: {
        status: "error",
        code: "not-found",
        message: `No Val module at ${JSON.stringify(moduleFilePath)}.`,
      },
    };
  }

  const applied = applyPatch(
    deepClone(current as ReadonlyJSONValue) as JSONValue,
    jsonOps,
    // Without `file` ops: `JSONOps` refuses one outright ("Cannot apply a file
    // patch here"), and rightly — a file op carries bytes, not a change to the
    // document. The change those bytes belong to is the `replace` or `add`
    // beside them, which is in this list and is what there is to validate.
    patch.filter(Internal.notFileOp) as Operation[],
  );
  if (result.isErr(applied)) {
    return {
      status: "unapplicable",
      result: {
        status: "error",
        code: "invalid-args",
        message: `The patch cannot be applied to ${moduleFilePath}: ${applied.error.message}`,
      },
    };
  }

  const speculativeSources = {
    ...state.sources,
    [moduleFilePath]: applied.value,
  };
  const after = await blockingErrorsIn(
    ops,
    state,
    speculativeSources,
    moduleFilePath,
    pendingFiles,
    external,
  );
  if (after.length === 0) {
    return { status: "valid" };
  }

  // Only the errors this patch *introduces*. A module can already be broken for
  // reasons this change has nothing to do with -- the example app ships with a
  // missing image file -- and refusing on the total would make every such module
  // permanently read-only: an agent could not fix a typo in a file that also
  // holds a broken image reference. Paid for only when there is something to
  // refuse, so an ordinary clean edit still validates once.
  const before = await blockingErrorsIn(
    ops,
    state,
    state.sources,
    moduleFilePath,
    pendingFiles,
    external,
  );
  const existing = new Set(before.map(identify));
  const introduced = after.filter((error) => !existing.has(identify(error)));
  if (introduced.length === 0) {
    return { status: "valid" };
  }
  return { status: "invalid", errors: describeErrors(introduced) };
}

type LocatedError = { path: SourcePath; message: string };

/** Path and message together: the same message at another path is another problem. */
function identify(error: LocatedError): string {
  return `${error.path}\u0000${error.message}`;
}

/**
 * The publishing-blocking errors in one module, for a given set of sources.
 *
 * Scoped to one module by source path, which starts with the module file path.
 * Errors elsewhere in the project are somebody else's: refusing on them would
 * let the first broken module in a repo make every other module read-only.
 */
async function blockingErrorsIn(
  ops: ValOps,
  state: ValToolState,
  sources: Sources,
  moduleFilePath: ModuleFilePath,
  pendingFiles: PendingFiles,
  external: ExternalCallOpts,
): Promise<LocatedError[]> {
  const validation = await ops.validateSources(
    state.schemas,
    sources,
    // Every module, deliberately -- `patchesByModule` is a FILTER on which
    // modules get validated, not context for validating them. Passing the
    // analysis from before this write skips the very module being written
    // whenever it had no pending patch, so the first change to a module went
    // unchecked; and a change that breaks a `keyOf` or a router in a *different*
    // module reports its error there, which a filtered run never visits.
    undefined,
    undefined,
    undefined,
    external,
  );
  // `validateSources` hands back the files it could not check on its own;
  // running them is what turns "this path holds a file" into "that file is
  // actually there and matches its recorded metadata".
  const fileErrors = await ops.validateFiles(
    state.schemas,
    sources,
    validation.files,
    // The pending upload wins over the analysis, and has to: it is the newer
    // answer to "where are this path's bytes", and the analysis predates it.
    { ...state.analysis.fileLastUpdatedByPatchId, ...pendingFiles },
  );

  // Merged rather than overwritten: a path can pick up an error from validation
  // and another from its file.
  const bySourcePath: Record<SourcePath, ValidationError[]> = {};
  const add = (path: SourcePath, errors: ValidationError[]) => {
    bySourcePath[path] = (bySourcePath[path] ?? []).concat(errors);
  };
  for (const moduleErrors of Object.values(validation.errors)) {
    for (const [path, errors] of Object.entries(
      moduleErrors.validations ?? {},
    )) {
      add(path as SourcePath, errors);
    }
  }
  for (const [path, errors] of Object.entries(fileErrors)) {
    add(path as SourcePath, errors);
  }

  const blocking = filterBlockingValidationErrors(
    bySourcePath,
    state.serializedSchemas,
    sources,
  );
  const located: LocatedError[] = [];
  for (const [path, errors] of Object.entries(blocking)) {
    if (!path.startsWith(moduleFilePath)) {
      continue;
    }
    for (const error of errors) {
      located.push({ path: path as SourcePath, message: error.message });
    }
  }
  return located;
}

function describeErrors(errors: LocatedError[]): string {
  return errors.map((e) => `${e.path}: ${e.message}`).join("; ");
}

/**
 * What to do when the change would leave the content invalid.
 *
 * `"reject"` for a tool that is editing existing content: an agent should not be
 * able to break a site, and a rejected patch stores nothing.
 *
 * `"report"` for a tool whose whole purpose is to create something incomplete.
 * `empty_at_path` scaffolds an entry the caller is then expected to fill in, so
 * on most real schemas — anything with a non-empty string — the value it creates
 * is invalid by construction. Rejecting that would make the tool useless on
 * exactly the schemas it exists for, so instead the patch is saved and the
 * remaining errors come back as a to-do list. This mirrors the Studio, where
 * creating an empty entry is normal and the errors show until it is filled in.
 */
export type OnInvalid = "reject" | "report";

/**
 * Put the bytes a `file` op refers to where the patch can find them.
 *
 * Called with the ids the patch is about to be written under, because that is
 * the whole reason this is a hook rather than something the caller does first:
 * an upload is keyed by the patch id, and the patch id is minted here — once
 * per attempt, so a conflict retry uploads under the id that actually lands
 * rather than orphaning the bytes under the one that did not.
 *
 * Uploads run BEFORE `createPatch`, which is the order the Studio uses and the
 * only one that works: a `file` op carries a hash, not data, so a patch stored
 * before its bytes points at nothing, and a reader that arrives in between sees
 * a broken image rather than a missing one.
 */
export type UploadPatchFiles = (input: {
  patchId: PatchId;
  parentRef: ParentRef;
}) => Promise<
  | {
      status: "ok";
      /**
       * Which files this upload put where, keyed by the path the source refers
       * to — the same shape `PatchAnalysis.fileLastUpdatedByPatchId` has.
       *
       * Handed back rather than assumed, because speculative validation reads
       * exactly this to decide where a file's bytes are. Without it the check
       * looks for the new image on disk, does not find it, and rejects the very
       * write that was about to put it there.
       */
      files: PendingFiles;
    }
  | { status: "error"; result: ValToolError }
>;

/**
 * Files uploaded for a patch that does not exist yet.
 *
 * Deliberately the analysis's own type rather than a lookalike: the whole point
 * is that these merge over `fileLastUpdatedByPatchId`, and a second shape that
 * happens to fit today would drift the first time a field is added there.
 */
export type PendingFiles = PatchAnalysis["fileLastUpdatedByPatchId"];

export type SavePatchOptions = {
  onInvalid?: OnInvalid;
  uploadFiles?: UploadPatchFiles;
};

/**
 * What a successful write reports back.
 *
 * Named, rather than left as the `Json` that `ValToolResult` widens it to, so
 * that a tool building on `savePatch` — the image tool adds its own fields to
 * this — can spread it without re-narrowing `Json` and without an assertion.
 */
export type SavePatchData = {
  patchId: PatchId;
  moduleFilePath: ModuleFilePath;
  createdAt: string;
  /**
   * Always present, so a caller does not have to tell "absent" from "nothing
   * left to do" to know whether the content is publishable.
   */
  unresolvedValidationErrors: string | null;
};

export type SavePatchResult =
  | { status: "ok"; data: SavePatchData }
  | ValToolError;

/**
 * Upload, validate, then save — and retry once if someone else got there first.
 *
 * The retry exists because the parent ref is derived from a read that happened
 * before the write. A conflict means the chain moved underneath us, and
 * re-deriving is usually enough. Once only: a loop here would be an agent
 * fighting a human editor in the Studio, and losing slowly is worse than
 * failing clearly.
 *
 * The order of the first two is the part that is easy to get backwards. A
 * patch's `file` op carries a hash, not bytes, so validation asks the store
 * where those bytes are — and if they are not there yet, the check that was
 * supposed to say "this image is fine" says "this image is missing" and rejects
 * the write that would have uploaded it. So the bytes go up first, and the
 * upload says where it put them.
 *
 * The cost is that a REJECTED write leaves an upload no patch refers to. That
 * is a state the patch store already expects and already collects — see
 * `dropStaleUploads` in `patchStore.ts`, which exists because a browser can
 * abandon an upload the same way — so it is bounded rather than untidy, and it
 * is the cheaper of the two failures by a distance: the other one is a write
 * that cannot succeed at all.
 */
export async function savePatch(
  deps: ValToolDeps,
  moduleFilePath: ModuleFilePath,
  patch: Patch,
  options: SavePatchOptions = {},
): Promise<SavePatchResult> {
  const { ops, ctx, state } = deps;
  const onInvalid = options.onInvalid ?? "reject";

  const external = refuseExternal(state.serializedSchemas, moduleFilePath);
  if (external !== null) return external;

  const unapplied = state.unappliedPatches[moduleFilePath];
  if (unapplied && unapplied.length > 0) {
    // Refused before anything is validated, because the state to validate
    // against is wrong. `sources` for this module silently lacks these pending
    // changes, so a patch built on it would be based on content that will never
    // exist -- and its parent ref would chain onto changes that do not apply.
    return {
      status: "error",
      code: "internal",
      message: `Cannot write to ${moduleFilePath}: it has ${
        unapplied.length
      } pending change${
        unapplied.length === 1 ? "" : "s"
      } that will not apply, so what is stored is not what publishing would produce. Resolve or discard ${unapplied
        .map((u) => u.patchId)
        .join(", ")} first -- get_patches shows them.`,
    };
  }

  // Minted once for the whole call, not once per attempt: an id is not
  // registered anywhere until a patch carries it, so a conflicted attempt has
  // not spent it — and reusing it keeps the upload below valid instead of
  // orphaning it under an id nothing will ever refer to.
  const patchId = mintPatchId();
  let parentRef = await deriveParentRef(ops, state.patches);

  let pendingFiles: PendingFiles = {};
  if (options.uploadFiles) {
    const uploaded = await options.uploadFiles({ patchId, parentRef });
    if (uploaded.status === "error") {
      // Not retried: a failed upload is not a lost race, and the patch that
      // would refer to those bytes is never written, so nothing is left
      // pointing at a file that is not there.
      return uploaded.result;
    }
    pendingFiles = uploaded.files;
  }

  const speculative = await validateSpeculatively(
    ops,
    state,
    moduleFilePath,
    patch,
    pendingFiles,
    externalOptsOf(ctx),
  );
  if (speculative.status === "unapplicable") {
    // Never negotiable: the patch does not fit the content, so there is nothing
    // to save whatever the caller's tolerance for invalid results.
    return speculative.result;
  }
  let unresolved: string | null = null;
  if (speculative.status === "invalid") {
    if (onInvalid === "reject") {
      return {
        status: "error",
        code: "validation-failed",
        message: `The change was rejected and nothing was saved, because it would leave the content invalid: ${speculative.errors}`,
      };
    }
    unresolved = speculative.errors;
  }

  /**
   * The verified profile, or null when there was nothing to verify.
   *
   * An author is written only when somebody checked it. On the token path the
   * host verified a signature over a key it does not hold, so the profile is
   * checked rather than claimed, and the backend has no token of its own to
   * attribute from — the call reaches it under the app's API key. If this
   * stayed null there, every edit made through a signed-in editor's own session
   * would land with no author at all, which is worse than useless on a CMS
   * whose review screen is organised by who changed what.
   *
   * Null is what local filesystem mode gets, where there is no credential to
   * resolve, exactly as the Studio does locally. It is also what the removed
   * personal-access-token path got, and for a reason worth keeping in view: an
   * id derived from a credential the app cannot resolve is an unverified claim
   * dressed up as a checked one. Should another unverified credential ever
   * reach here, null remains its only honest author.
   */
  const authorId =
    ctx.auth?.type === "verified-profile" ? ctx.auth.profileId : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) {
      // Re-derived on the retry rather than reused: reusing the ref that just
      // conflicted would conflict again by definition.
      parentRef = await deriveParentRef(
        ops,
        await ops.fetchPatches({ excludePatchOps: true }),
      );
    }

    const saved = await ops.createPatch(
      moduleFilePath,
      patch,
      patchId,
      parentRef,
      ctx.sessionId,
      authorId,
    );
    if (result.isOk(saved)) {
      return {
        status: "ok",
        data: {
          patchId: saved.value.patchId,
          moduleFilePath,
          createdAt: saved.value.createdAt,
          unresolvedValidationErrors: unresolved,
        },
      };
    }
    if (saved.error.errorType === "patch-head-conflict") {
      continue;
    }
    if (saved.error.errorType === "plan-refused") {
      // The project's plan does not allow the write (the Free week's changes
      // are used, a trial is over). Val Build's sentence says what an owner
      // can do about it, Billing link included; retrying will not help.
      return {
        status: "error",
        code: "forbidden",
        message: saved.error.error.message,
      };
    }
    if (saved.error.errorType === "proposal-finished") {
      // The proposal this server is at was merged or closed: nothing more
      // is written to it, and calling again cannot change that.
      return {
        status: "error",
        code: "forbidden",
        message: `This proposal was ${saved.error.finished.status}${saved.error.finished.at ? ` (${saved.error.finished.at})` : ""}: nothing more can be written to it. Start a new proposal${saved.error.finished.status === "closed" ? ", or reopen this one," : ""} in the Studio.`,
      };
    }
    if (saved.error.errorType === "service-error") {
      // The content service failed, not the patch: worth calling again once
      // it recovers. Its own words go along, so the caller can say which.
      return {
        status: "error",
        code: "internal",
        message: `${saved.error.message} (${saved.error.details})`,
      };
    }
    return {
      status: "error",
      code: "internal",
      // Note the nesting: createPatch wraps the underlying flat error as
      // `{ errorType: "other", error: <that> }`.
      message: saved.error.error.message,
    };
  }

  return {
    status: "error",
    code: "conflict",
    message:
      "Another change was saved while this one was being written, twice in a row. Read the content again before retrying — it has moved.",
  };
}
