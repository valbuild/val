import type { ModuleFilePath, PatchId } from "@valbuild/core";
import { StoreBus } from "./StoreBus";
import type { SystemEvent } from "./types";
import { noopActivity, type ActivitySink } from "./activity";
import type { Problem } from "@valbuild/shared/internal";

/**
 * One transient, dismissable message to the editor.
 *
 * `id` so a UI can dismiss one without dismissing the queue, and `timestamp` so
 * it can expire. `details` is the underlying server message, kept separate from
 * `message` because the first is for the editor and the second is for whoever
 * they forward it to.
 */
export type TransientError = {
  id: string;
  message: string;
  timestamp: number;
  details?: string;
  /** The next step, where the Studio has one: a button beside the message. */
  action?: TransientErrorAction;
};

/**
 * A next step a store can name without knowing the UI: data, so it crosses
 * any seam, and the toast turns it into a button.
 *
 * - `show-held-edits`: the edits a publish was refused for, in their banner,
 *   where they are copied and discarded (`HeldEditsBanner`).
 * - `retry-save`: send a save the content service failed to take again
 *   (`PatchSync.retry`), the same as Try again in the status bar.
 * - `open-url`: a page somewhere else where the fix is, opened in a new tab --
 *   where a `Problem` from the content service says it is fixed
 *   ({@link problemAction}). Named by whoever raised the error, so the label
 *   says where.
 */
export type TransientErrorAction =
  | "show-held-edits"
  | "retry-save"
  | { kind: "open-url"; label: string; url: string };

/**
 * A `Problem`'s link as the button a toast draws: the one place a problem
 * from the content service becomes something a person can press. A problem
 * with no link has no button; its sentence is the whole of it.
 */
export function problemAction(
  problem: Problem,
): TransientErrorAction | undefined {
  return problem.action !== undefined
    ? { kind: "open-url", label: problem.action.label, url: problem.action.url }
    : undefined;
}

/**
 * An edit that stopped fitting its module when the module's code changed: a
 * field renamed or removed under a pending edit to it.
 *
 * Held, not deleted. Deleting is right for a patch that could never have
 * applied; this one did, until the schema moved, and it is somebody's work.
 * The editor sees it, and chooses: discard it, or have it moved to where the
 * field went. Until then it is in the chain, applies nowhere, and stops a
 * publish.
 */
export type HeldEdit = {
  patchId: PatchId;
  moduleFilePath: ModuleFilePath;
  /** Why it does not apply now, as the engine said it. */
  message: string;
};

export type StatusSnapshot = {
  errors: readonly TransientError[];
  /** When the network started failing, or `null`. See `reportNetworkError`. */
  networkErrorSince: number | null;
  schemaError: string | null;
  /** See {@link HeldEdit}. In chain order. */
  held: readonly HeldEdit[];
};

/**
 * REALM: host.
 *
 * Everything the editor needs to be TOLD, as opposed to everything it can read.
 * The engine spread these across a dozen `get*Snapshot` methods with their own
 * caches and invalidations; they are one store here because they are one
 * question — "is anything wrong, and can I still work?" — and because a UI that
 * shows them shows them together.
 *
 * Deliberately NOT where validation errors live. Those are per module, computed,
 * and cached against a schema version; these are announcements with no source of
 * truth other than the thing that raised them. Putting them together would make
 * `ValidationStore` the place errors of every kind accumulate, which is how it
 * would stop being about validation.
 */
export class StatusStore {
  readonly events = new StoreBus<SystemEvent>();

  private transient: TransientError[] = [];
  /**
   * The last value {@link current} returned, so repeated reads are `===`.
   *
   * The same contract every `peek` in this system has, and for the same reason: a
   * `useSyncExternalStore` consumer compares snapshots by identity and re-renders
   * forever if a fresh object comes back each time.
   *
   * Cleared by {@link announce}, which every mutator goes through — so the clear
   * cannot be forgotten, and it happens BEFORE the event rather than in a listener
   * racing the consumers of that same event.
   */
  private snapshot: StatusSnapshot | null = null;
  private networkErrorSince: number | null = null;
  private schemaError: string | null = null;
  private held: readonly HeldEdit[] = [];
  private nextId = 0;

  constructor(private readonly activity: ActivitySink = noopActivity) {}

  /**
   * Tell the editor something went wrong, once.
   *
   * De-duplicated by message: a retry loop that fails ten times has one thing to
   * say, and ten copies of it in a toast stack is worse than one. The timestamp
   * is refreshed so the newest occurrence is what expires.
   */
  reportError(
    message: string,
    details?: string,
    action?: TransientErrorAction,
  ): void {
    const existing = this.transient.find(
      (candidate) => candidate.message === message,
    );
    if (existing !== undefined) {
      existing.timestamp = Date.now();
      existing.details = details ?? existing.details;
      existing.action = action ?? existing.action;
      this.announce();
      return;
    }
    this.transient = [
      ...this.transient,
      {
        id: `status-${++this.nextId}`,
        message,
        timestamp: Date.now(),
        details,
        ...(action !== undefined ? { action } : {}),
      },
    ];
    this.activity.work("status:report-error");
    this.announce();
  }

  /** The editor dismissed these. */
  dismissErrors(ids: readonly string[]): void {
    const dismissed = new Set(ids);
    const kept = this.transient.filter((error) => !dismissed.has(error.id));
    if (kept.length === this.transient.length) return;
    this.transient = kept;
    this.announce();
  }

  /**
   * The network is failing, since when.
   *
   * A timestamp rather than a boolean, because "offline for 2 seconds" and
   * "offline for 5 minutes" are different messages and only the first should be
   * silent. Set once and left: repeated failures must not keep resetting the
   * clock, or a slow-failing connection never looks like an outage.
   */
  reportNetworkError(): void {
    if (this.networkErrorSince !== null) return;
    this.networkErrorSince = Date.now();
    this.announce();
  }

  clearNetworkError(): void {
    if (this.networkErrorSince === null) return;
    this.networkErrorSince = null;
    this.announce();
  }

  /** The schema itself could not be read or parsed. */
  reportSchemaError(message: string | null): void {
    if (this.schemaError === message) return;
    this.schemaError = message;
    this.announce();
  }

  /**
   * The edits held because their module's code changed under them: the whole
   * list, replaced. See {@link HeldEdit}.
   */
  reportHeld(held: readonly HeldEdit[]): void {
    if (
      held.length === this.held.length &&
      held.every(
        (edit, index) =>
          edit.patchId === this.held[index].patchId &&
          edit.message === this.held[index].message,
      )
    ) {
      return;
    }
    this.held = held;
    this.announce();
  }

  /** Everything the editor should be told, as one value. */
  current(): StatusSnapshot {
    if (this.snapshot === null) {
      this.snapshot = {
        errors: this.transient,
        networkErrorSince: this.networkErrorSince,
        schemaError: this.schemaError,
        held: this.held,
      };
    }
    return this.snapshot;
  }

  /**
   * Drop the cached snapshot, then say something changed.
   *
   * One method rather than two lines in five places, so the order cannot be got
   * wrong: dispatch is synchronous, so a consumer reading `current()` from inside
   * this event must not be able to get the value from before it.
   */
  private announce(): void {
    this.snapshot = null;
    this.events.emit({ type: "status:change" });
  }
}
