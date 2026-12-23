import type {
  ModuleFilePath,
  PatchId,
  SerializedSchema,
  SourcePath,
} from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import { Internal } from "@valbuild/core";
import type { ValClient } from "@valbuild/shared/internal";
import type { System } from "../../stores/createSystem";
import { isStudioUploadFix } from "../../utils/uploadLocalMedia";
import type { StudioUploadFix } from "../../utils/uploadLocalMedia";
import type { ModuleCheckResult, RowTarget } from "./buildValidateGroups";
import type { CheckRun, ValidateSession } from "./validateSession";
import type { ValidateGroup } from "./ValidatePageView";
import type { UploadLocalMediaResult } from "./uploadLocalMediaFix";

/**
 * What the Validate page DOES, outside React: "Check everything", **Fix** on
 * a row, and **Try again** on a remote host. `ValidateRoute` binds them to
 * its hooks, and the scenarios call them as they are (`scenarios/`, "A test
 * drives the product's code"), so a check that comes back wrong after a fix
 * is caught against the page's own sequence of requests.
 */
export type ValidateActionsDeps = {
  client: ValClient;
  /** `null` while no store system is mounted: nothing can be fixed. */
  system: System | null;
  session: ValidateSession;
  /** The **Fix** for a local file in a project with remote files. */
  uploadLocalMedia: (
    sourcePath: SourcePath,
    fix: StudioUploadFix,
  ) => Promise<UploadLocalMediaResult>;
  /**
   * How long "Check everything" waits for this Studio's unpublished changes
   * before it says it could not check them (`PENDING_CHANGES_DEADLINE_MS`).
   */
  pendingChangesDeadlineMs: number;
};

/** One module, as `/validate` answered for it. */
export type ModuleCheckOutcome =
  | { status: "checked"; result: ModuleCheckResult }
  /** Not in the project any more. */
  | { status: "gone" }
  | { status: "signed-out" }
  | { status: "failed"; details: string; action: "try-again" | "none" };

const NOT_SAVED_CHECK =
  "Nothing was checked: your latest changes have not been saved yet, and a check without them would not be of what you see.";

export const SIGNED_OUT =
  "Your session has ended, so the check stopped. Sign in, then check again.";

/** The patches this Studio is showing, so the server checks the same content. */
export function shownPatchIds(system: System | null): PatchId[] | undefined {
  if (system === null) {
    return undefined;
  }
  const store = system.patchStore;
  // A patch still on its way to the server is one the server cannot apply:
  // naming it would make it check something else than it says it did.
  return store
    .chainRecords()
    .map((record) => record.patchId)
    .filter((patchId) => !store.isPending(patchId));
}

/**
 * What the server is to check: the patches this Studio shows, once they are
 * all on the server.
 *
 * - **Loaded**: this Studio's unpublished changes arrive a moment after the
 *   page does. Asked before that, it named none, the server checked the
 *   published content, and the page said it had checked everything.
 * - **Saved**: a patch still on its way cannot be named (the server does not
 *   have it), and leaving it out checks the content without it. That was
 *   "Check again" straight after a Fix: the fix's own patch was still being
 *   saved, so the row came back -- with a Fix that could no longer work,
 *   because the file was no longer local in the Studio. So everything unsaved
 *   is sent first, as Publish does (`patchSync.flush`).
 *
 * Neither forever: past `deadlineMs` it says which one it was waiting for.
 */
export type ChainToCheck =
  | { status: "ok"; patchIds: PatchId[] | undefined }
  | { status: "not-loaded" }
  | { status: "not-saved" };

export async function chainToCheck(
  system: System | null,
  deadlineMs: number,
): Promise<ChainToCheck> {
  if (system === null) {
    return { status: "ok", patchIds: undefined };
  }
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), deadlineMs);
  try {
    const loaded = await system.patchStore.whenChainSettled(giveUp.signal);
    if (!loaded) {
      return { status: "not-loaded" };
    }
    const gaveUp = new Promise<void>((resolve) => {
      if (giveUp.signal.aborted) resolve();
      giveUp.signal.addEventListener("abort", () => resolve());
    });
    // A save that fails is said where saves are said; here it is only a
    // patch that is still not on the server, which the check below sees.
    await Promise.race([
      system.patchSync.flush().catch(() => undefined),
      gaveUp,
    ]);
    if (system.patchStore.pendingPatchIds().length > 0) {
      return { status: "not-saved" };
    }
    return { status: "ok", patchIds: shownPatchIds(system) };
  } finally {
    clearTimeout(timer);
  }
}

/** One module, as `/validate` answers for it. */
export async function checkModule(
  client: ValClient,
  moduleFilePath: ModuleFilePath,
  patchIds: PatchId[] | undefined,
): Promise<ModuleCheckOutcome> {
  const res = await client("/validate", "POST", {
    body: { moduleFilePath, ...(patchIds ? { patchIds } : {}) },
  });
  if (res.status === 200) {
    return {
      status: "checked",
      result:
        res.json.invalidSource !== undefined
          ? { status: "invalid-source", message: res.json.invalidSource }
          : {
              status: "ok",
              errors: res.json.errors,
              remoteHosts: res.json.remoteHosts ?? [],
            },
    };
  }
  if (res.status === 404) {
    return { status: "gone" };
  }
  if (res.status === 401) {
    return { status: "signed-out" };
  }
  return {
    status: "failed",
    action: retryCanHelp(res.status) ? "try-again" : "none",
    details:
      res.status === null
        ? "The server could not be reached."
        : `POST /validate → ${res.status}${"json" in res && res.json && "message" in res.json ? `: ${res.json.message}` : ""}`,
  };
}

/** "Check everything": every module, one at a time, in path order. */
export async function checkEverything(
  deps: ValidateActionsDeps,
  schemas: Record<ModuleFilePath, SerializedSchema>,
): Promise<void> {
  const { client, system, session } = deps;
  const order = (Object.keys(schemas) as ModuleFilePath[]).sort();
  session.start(order);
  // Of what the editor sees: see `chainToCheck`.
  const chain = await chainToCheck(system, deps.pendingChangesDeadlineMs);
  if (chain.status !== "ok") {
    session.fail(
      chain.status === "not-loaded"
        ? "Nothing was checked: this Studio's unpublished changes have not finished loading, and a check without them would not be of what you see."
        : NOT_SAVED_CHECK,
      undefined,
      "try-again",
    );
    return;
  }
  const patchIds = chain.patchIds;
  for (const moduleFilePath of order) {
    if (session.shouldStop) {
      break;
    }
    const outcome = await checkModule(client, moduleFilePath, patchIds);
    if (outcome.status === "checked") {
      session.recordModule(moduleFilePath, outcome.result);
    } else if (outcome.status === "gone") {
      // Gone since the schemas were read: nothing to check.
      session.skipModule();
    } else if (outcome.status === "signed-out") {
      session.fail(SIGNED_OUT, undefined, "sign-in");
      return;
    } else {
      const checked = progressOf(session.getSnapshot().run);
      session.fail(
        `The check stopped after ${checked} of ${order.length} files: Val could not check ${moduleFilePath}.`,
        outcome.details,
        outcome.action,
      );
      return;
    }
  }
  session.finish(Date.now());
}

/**
 * **Try again** on a host: the modules it holds files of are checked again,
 * and only what that host's files answered is taken from it. The rest of
 * each module stays as the run found it -- including a row fixed since,
 * which would otherwise vanish with its **Undo**.
 */
export async function recheckHost(
  deps: ValidateActionsDeps,
  rowId: string,
  host: string,
  moduleFilePaths: readonly ModuleFilePath[],
): Promise<void> {
  const { client, system, session } = deps;
  session.setFix(rowId, { status: "fixing" });
  const chain = await chainToCheck(system, deps.pendingChangesDeadlineMs);
  if (chain.status !== "ok") {
    session.setFix(rowId, {
      status: "failed",
      message: NOT_SAVED_CHECK,
      action: "try-again",
    });
    return;
  }
  const patchIds = chain.patchIds;
  for (const moduleFilePath of moduleFilePaths) {
    const outcome = await checkModule(client, moduleFilePath, patchIds);
    if (outcome.status === "checked") {
      session.retryHost(moduleFilePath, host, outcome.result);
    } else if (outcome.status !== "gone") {
      session.setFix(
        rowId,
        outcome.status === "signed-out"
          ? { status: "failed", message: SIGNED_OUT, action: "sign-in" }
          : {
              status: "failed",
              message: `Val could not check ${moduleFilePath} again. ${outcome.details}`,
              action: outcome.action,
            },
      );
      return;
    }
  }
  // Answered: the row is either gone, or back with the host's new answer.
  session.setFix(rowId, undefined);
}

/** **Fix** on one row of the full check. */
export async function fixRow(
  deps: ValidateActionsDeps,
  rowId: string,
  target: RowTarget | undefined,
): Promise<void> {
  const { client, system, session } = deps;
  if (target?.kind !== "full" || !target.fix || system === null) {
    return;
  }
  // A second press while the first is at work, or after it is done -- Fix
  // everything pressed twice: each press listed the rows when it was pressed
  // -- would make the same change twice.
  const before = session.getSnapshot().fixes[rowId]?.status;
  if (before === "fixing" || before === "fixed" || before === "resolved") {
    return;
  }
  session.setFix(rowId, { status: "fixing" });
  if (isStudioUploadFix(target.fix)) {
    // Uploaded from the browser, as any Studio upload is: the server has
    // no credential to upload with in every mode, and the bytes have to
    // be stored with the patch anyway. See `uploadLocalMedia.ts`.
    const uploaded = await deps.uploadLocalMedia(target.sourcePath, target.fix);
    session.setFix(
      rowId,
      uploaded.status === "ok"
        ? {
            status: "fixed",
            summary: uploaded.summary,
            patchIds: uploaded.patchIds,
          }
        : {
            status: "failed",
            message: uploaded.message,
            action: uploaded.retry
              ? "try-again"
              : uploaded.open
                ? "open"
                : "none",
          },
    );
    return;
  }
  // Built on what the editor sees, like the check that found it: a fix
  // made on content without the newest change is a patch on the wrong thing.
  const chain = await chainToCheck(system, deps.pendingChangesDeadlineMs);
  if (chain.status !== "ok") {
    session.setFix(rowId, {
      status: "failed",
      message:
        "Nothing was changed: your latest changes have not been saved yet, and a fix made without them could undo them.",
      action: "try-again",
    });
    return;
  }
  const patchIds = chain.patchIds;
  const res = await client("/validate/fix", "POST", {
    body: {
      moduleFilePath: target.moduleFilePath,
      sourcePath: target.sourcePath,
      fix: target.fix,
      ...(patchIds ? { patchIds } : {}),
    },
  });
  if (res.status !== 200) {
    session.setFix(rowId, {
      status: "failed",
      message:
        res.status === null
          ? "Val could not be reached, so nothing was changed."
          : res.status === 401
            ? "Your session has ended, so nothing was changed. Sign in, then fix it again."
            : res.json.message,
      // A refusal (not fixable here, or no longer there) answers the same
      // way next time, so it offers nothing to press.
      action:
        res.status === 401
          ? "sign-in"
          : retryCanHelp(res.status)
            ? "try-again"
            : "none",
    });
    return;
  }
  if (res.json.patch.length === 0) {
    // Nothing to change can mean two things. Nothing is wrong any more --
    // someone fixed it, or put the file back. Or the fix could not be made,
    // and the server says why in `remainingErrors`: that row read "Fixed"
    // and was back on the next check, with the same Fix that had just done
    // nothing.
    const remaining = res.json.remainingErrors.map((error) => error.message);
    session.setFix(
      rowId,
      remaining.length === 0
        ? { status: "resolved" }
        : {
            status: "failed",
            message: `Nothing was changed: ${unique(remaining).join(" ")}`,
            // What is left is in the content: the field is where to fix it.
            action: "open",
          },
    );
    return;
  }
  const created = await system.patchStore.createPatch(
    target.moduleFilePath,
    res.json.patch,
  );
  if (created.status !== "created") {
    session.setFix(rowId, {
      status: "failed",
      message: `The change could not be saved, so nothing was changed: ${created.message}`,
    });
    return;
  }
  session.setFix(rowId, {
    status: "fixed",
    summary: summaryOf(res.json.patch),
    patchIds: [created.record.patchId],
  });
}

/** **Fix everything** / **Fix all in this file**: one row after the other. */
export async function fixRows(
  deps: ValidateActionsDeps,
  rows: readonly { rowId: string; target: RowTarget | undefined }[],
): Promise<void> {
  for (const { rowId, target } of rows) {
    await fixRow(deps, rowId, target);
  }
}

/**
 * The rows **Fix everything** presses -- or, given a group, **Fix all in this
 * file**: every row offering Fix that has not been fixed yet, is not being
 * fixed, and did not fail in a way that pressing it again cannot change (the
 * row says what to do instead).
 */
export function fixableRowIds(
  groups: readonly ValidateGroup[],
  groupId?: string,
): string[] {
  return groups
    .filter((group) => groupId === undefined || group.id === groupId)
    .flatMap((group) => group.rows)
    .filter(
      (row) =>
        row.action.kind === "fix" &&
        row.fixState?.status !== "fixed" &&
        row.fixState?.status !== "resolved" &&
        row.fixState?.status !== "fixing" &&
        !(
          row.fixState?.status === "failed" &&
          (row.fixState.action ?? "try-again") !== "try-again"
        ),
    )
    .map((row) => row.id);
}

/**
 * **Undo** on a fixed row: the patches the fix wrote are discarded, and the
 * row is back to what the check found.
 */
export function undoFix(
  session: ValidateSession,
  rowId: string,
  discard: (patchIds: PatchId[]) => unknown,
): void {
  const patchIds = session.getSnapshot().fixes[rowId]?.patchIds;
  if (patchIds && patchIds.length > 0) {
    discard(patchIds);
  }
  session.setFix(rowId, undefined);
}

/**
 * Whether asking again can answer differently: the server did not answer, or
 * failed on its side. A refusal -- and a 501, a server without the check --
 * answers the same way every time.
 */
function retryCanHelp(status: number | null): boolean {
  return status === null || (status >= 500 && status !== 501);
}

function progressOf(run: CheckRun): number {
  return run.status === "running" ? run.checked : 0;
}

/**
 * What a fix wrote, in a line: `width 1, height 1`. A fix that replaces a
 * whole media value is summed up by what it read from the file.
 */
export function summaryOf(patch: Patch): string {
  return patch
    .flatMap((op) => {
      if (op.op === "remove" && op.path.length > 0) {
        // An entry of a media directory whose file is gone.
        return [`removed ${op.path[op.path.length - 1]}`];
      }
      if ((op.op !== "add" && op.op !== "replace") || op.path.length === 0) {
        return [];
      }
      const value = op.value;
      const field = op.path[op.path.length - 1];
      if (field === "path" && typeof value === "string") {
        // A ref pointed at another host: the host is the news, not the URL.
        const ref = Internal.remote.splitRemoteRef(value);
        return [
          ref.status === "success"
            ? `address on ${hostOf(ref.remoteHost)}`
            : `address ${value}`,
        ];
      }
      if (typeof value === "string" || typeof value === "number") {
        return [`${field} ${value}`];
      }
      if (
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value)
      ) {
        // `path` is an address, and `alt` is the editor's: a fix carries it
        // over, it never changes it.
        return Object.entries(value).flatMap(([key, field]) =>
          key !== "path" &&
          key !== "alt" &&
          (typeof field === "string" || typeof field === "number")
            ? [`${key} ${field}`]
            : [],
        );
      }
      return [];
    })
    .join(", ");
}

/** `3f9a2c1.valstart.dev`, from `https://3f9a2c1.valstart.dev/_val`. */
function hostOf(remoteHost: string): string {
  try {
    return new URL(remoteHost).host;
  } catch {
    return remoteHost;
  }
}

function unique(messages: readonly string[]): string[] {
  return [...new Set(messages)];
}
