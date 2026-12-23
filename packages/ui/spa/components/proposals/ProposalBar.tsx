import {
  AlertTriangle,
  Check,
  ChevronDown,
  GitCommit,
  Hammer,
  Package,
  Save,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../designSystem/cn";
import { useDismissOnOutsidePointer } from "../shell/useDismissOnOutsidePointer";
import type {
  ProposalCodeState,
  ProposalJobState,
  StudioLocation,
} from "./types";
import { Spinner } from "../designSystem/spinner";
import { hasPermission } from "@valbuild/core";
import { useAccess } from "../../hooks/useAccess";

type InProposal = Extract<StudioLocation, { kind: "proposal" }>;

/**
 * What the top bar does in a proposal. `docs/features/proposals.md`,
 * "Lifecycle".
 *
 * Save commits the proposal's changes, and its address serves them on the
 * next request; it is never a publish and never a push. Publish is the
 * proposal's way to the site -- merging it -- and saves first when there is
 * something unsaved, because only what was saved is ever published. What it
 * will publish is what Review shows: the proposal against the site.
 *
 * A save that failed says so on the button, as a failed publish does on the
 * site's.
 */
export function ProposalSaveButton({
  location,
  onSave,
  blockedBy,
  className,
}: {
  location: InProposal;
  onSave: () => void;
  /**
   * Validation errors a save would be refused for. With unsaved changes the
   * button is "Fix N" and goes to them, as the site's Publish is -- pressing
   * Save only to be told the content is invalid was the alternative.
   */
  blockedBy?: { errors: number; onShow: () => void };
  className?: string;
}) {
  const saving = location.save.state === "saving";
  const failed = location.save.state === "failed" ? location.save : null;
  const blocked =
    !saving &&
    location.unsaved > 0 &&
    blockedBy !== undefined &&
    blockedBy.errors > 0
      ? blockedBy
      : null;
  const canSave = location.unsaved > 0 && !saving;
  return (
    <button
      type="button"
      onClick={blocked !== null ? blocked.onShow : onSave}
      disabled={!canSave}
      title={
        blocked !== null
          ? `${blocked.errors} validation ${blocked.errors === 1 ? "error" : "errors"} to fix before saving. Press to see ${blocked.errors === 1 ? "it" : "them"}.`
          : failed !== null
            ? `${failed.error}. Press to try again.`
            : undefined
      }
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium",
        failed !== null || blocked !== null
          ? "bg-bg-error-primary text-fg-error-primary hover:bg-bg-error-primary-hover"
          : "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover",
        "disabled:bg-bg-disabled disabled:text-fg-disabled",
        className,
      )}
    >
      {saving ? (
        <Spinner size={14} />
      ) : failed !== null || blocked !== null ? (
        <AlertTriangle size={14} className="shrink-0" />
      ) : (
        <Save size={14} className="shrink-0" />
      )}
      <span className="truncate">
        {saving
          ? "Saving…"
          : blocked !== null
            ? `Fix ${blocked.errors > 9 ? "9+" : blocked.errors}`
            : failed !== null
              ? "Save failed"
              : "Save"}
      </span>
      {!saving &&
        failed === null &&
        blocked === null &&
        location.unsaved > 0 && (
          <span className="tabular-nums opacity-80">{location.unsaved}</span>
        )}
    </button>
  );
}

/**
 * Where the proposal's preview is, in the words a person is shown, once Save
 * updates it too (`onSaveAndBuild`). Every step that makes a preview -- the
 * packages' lockfile, the packages, the code -- is one "update", because
 * nobody editing a site needs to know there are steps.
 *
 * - `behind`: the code or the packages changed since the preview was made.
 * - `updating`: any of the steps is running.
 * - `failed`: it could not be made. Never shown on Save: see
 *   `PreviewProblem`. `canRetry` is false where trying again would fail the
 *   same way -- packages that could not be installed only install once
 *   something in the code changes -- so the app offers no "Try again" then.
 */
export type PreviewUpdate =
  | { state: "up-to-date" }
  | { state: "behind" }
  | { state: "updating" }
  | { state: "failed"; error: string; canRetry: boolean };

export function previewUpdateOf(code: ProposalCodeState | null): PreviewUpdate {
  if (code === null) return { state: "up-to-date" };
  switch (code.state) {
    case "required":
      return { state: "behind" };
    case "building":
    case "dependencies-building":
      return { state: "updating" };
    case "failed":
      return { state: "failed", error: code.error, canRetry: true };
    case "lockfile":
      return code.computing
        ? { state: "updating" }
        : code.error !== null
          ? { state: "failed", error: code.error, canRetry: true }
          : { state: "behind" };
    case "dependencies-failed":
      return {
        state: "failed",
        error: code.error ?? "The site's packages could not be installed.",
        canRetry: false,
      };
  }
}

/**
 * Whether pressing Save, with nothing unsaved, would update the preview: it
 * is behind. NOT when the last update failed: that is almost always
 * the code, so pressing Save again would fail the same way -- see
 * `PreviewProblem`, which is where a failure is shown and fixed.
 */
export function buildIsDue(code: ProposalCodeState | null): boolean {
  const update = previewUpdateOf(code);
  return update.state === "behind";
}

/**
 * Save, when it updates the preview too (`onSaveAndBuild`): ONE step where
 * there were three -- Save, Compute lockfile, Build -- and only Save's own
 * states. Five, where it had nine:
 *
 * - "Save" (the disk) -- content to save; nothing else happens.
 * - "Save" (a hammer) -- the preview is behind too, so pressing it saves
 *   what there is and then updates the preview, whatever that takes.
 * - "Saving…" / "Updating…" -- doing it.
 * - "Fix N" -- the content would be refused: the person's own edits.
 * - "Save failed" -- the save itself, which pressing tries again.
 *
 * When the PREVIEW could not be updated, Save does not say so. The change
 * that broke it was most likely an assistant's -- often someone else's -- and
 * a Save button that turns red at a person who did nothing, offering a retry
 * that cannot help, explains nothing. That is `PreviewProblem`'s, shown on
 * the switcher.
 */
export function ProposalSaveAndBuildButton({
  location,
  onSaveAndBuild,
  blockedBy,
  className,
}: {
  location: InProposal;
  onSaveAndBuild: () => void;
  /** As {@link ProposalSaveButton}'s: "Fix N" while a save would be refused. */
  blockedBy?: { errors: number; onShow: () => void };
  className?: string;
}) {
  const saving = location.save.state === "saving";
  const saveFailed = location.save.state === "failed" ? location.save : null;
  const updating = previewUpdateOf(location.code).state === "updating";
  const due = buildIsDue(location.code);
  const blocked =
    !saving &&
    location.unsaved > 0 &&
    blockedBy !== undefined &&
    blockedBy.errors > 0
      ? blockedBy
      : null;
  const busy = saving || updating;
  const canPress =
    !busy && (location.unsaved > 0 || due || saveFailed !== null);
  const error = saveFailed !== null || blocked !== null;
  const changes = `${location.unsaved} ${location.unsaved === 1 ? "change" : "changes"}`;
  return (
    <button
      type="button"
      onClick={blocked !== null ? blocked.onShow : onSaveAndBuild}
      disabled={!canPress}
      title={
        blocked !== null
          ? `${blocked.errors} validation ${blocked.errors === 1 ? "error" : "errors"} to fix before saving. Press to see ${blocked.errors === 1 ? "it" : "them"}.`
          : saveFailed !== null
            ? `${saveFailed.error}. Press to try again.`
            : updating
              ? "Updating the preview with the latest changes."
              : location.unsaved > 0 && due
                ? `Saves ${changes}, then updates the preview.`
                : location.unsaved > 0
                  ? `Saves ${changes} in the proposal. Nothing reaches the site.`
                  : due
                    ? "The preview is behind the latest changes. Press to update it."
                    : "Everything is saved."
      }
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium",
        error
          ? "bg-bg-error-primary text-fg-error-primary hover:bg-bg-error-primary-hover"
          : "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover",
        "disabled:bg-bg-disabled disabled:text-fg-disabled",
        busy && "disabled:cursor-progress",
        className,
      )}
    >
      {busy ? (
        <Spinner size={14} />
      ) : error ? (
        <AlertTriangle size={14} className="shrink-0" />
      ) : due ? (
        // One icon, not two: the hammer says the preview is updated too, and
        // the tooltip says it in words.
        <Hammer size={14} className="shrink-0" />
      ) : (
        <Save size={14} className="shrink-0" />
      )}
      <span className="truncate">
        {saving
          ? "Saving…"
          : updating
            ? "Updating…"
            : blocked !== null
              ? `Fix ${blocked.errors > 9 ? "9+" : blocked.errors}`
              : saveFailed !== null
                ? "Save failed"
                : "Save"}
      </span>
      {!busy && !error && location.unsaved > 0 && (
        <span className="tabular-nums opacity-80">{location.unsaved}</span>
      )}
    </button>
  );
}

/**
 * Build, in a proposal with staged files: what makes its address show them
 * (valbuild/home `docs/technical/proposals.md`, "Staged files"). Shown only
 * while there is something to build -- "Build required" is the button itself --
 * and a failed build says so on it, with the reason, and builds again when
 * pressed.
 */
export function ProposalBuildButton({
  location,
  onBuild,
  className,
}: {
  location: InProposal;
  onBuild: () => void;
  className?: string;
}) {
  const code = location.code;
  if (code === null) return null;
  if (isDependenciesState(code)) {
    return (
      <DependenciesButton code={code} onPress={onBuild} className={className} />
    );
  }
  const building = code.state === "building";
  const failed = code.state === "failed" ? code : null;
  return (
    <button
      type="button"
      onClick={onBuild}
      disabled={building}
      title={
        failed !== null
          ? `The build failed: ${failed.error}. Press to build again.`
          : building
            ? "Building the proposal's code, so its preview shows it."
            : "Code has changed in this proposal. Build it so the preview shows the change."
      }
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-3 text-xs font-medium",
        failed !== null
          ? "border-transparent bg-bg-error-primary text-fg-error-primary hover:bg-bg-error-primary-hover"
          : "border-border-proposal text-fg-primary hover:bg-bg-proposal-soft",
        "disabled:text-fg-disabled",
        className,
      )}
    >
      {building ? (
        <Spinner size={14} />
      ) : failed !== null ? (
        <AlertTriangle size={14} className="shrink-0" />
      ) : (
        <Hammer size={14} className="shrink-0" />
      )}
      <span className="truncate">
        {building
          ? "Building…"
          : failed !== null
            ? "Build failed"
            : "Build required"}
      </span>
    </button>
  );
}

/**
 * What Build says while the proposal's dependencies stand in its way, in the
 * bar and in the phone's sheet alike. `busy` and `failed` cannot be pressed:
 * nothing here makes a failed build of the dependencies work -- the package
 * files do -- so it says why rather than offering the same failure again.
 */
export function describeDependencies(
  code: Extract<
    ProposalCodeState,
    {
      state: "lockfile" | "dependencies-building" | "dependencies-failed";
    }
  >,
): { label: string; detail: string; busy: boolean; failed: boolean } {
  switch (code.state) {
    case "dependencies-building":
      return {
        label: "Building dependencies…",
        detail:
          "The proposal's dependencies changed, and they are being built. Build can be pressed once they are.",
        busy: true,
        failed: false,
      };
    case "dependencies-failed":
      return {
        label: "Dependencies failed",
        detail: `The proposal's dependencies could not be built${code.error ? `: ${code.error}` : ""}. Change its package.json to build them again.`,
        busy: false,
        failed: true,
      };
    case "lockfile":
      return code.computing
        ? {
            label: "Computing lockfile…",
            detail:
              "Computing the lockfile for the proposal's dependencies. They are built from it next.",
            busy: true,
            failed: false,
          }
        : {
            label: "Compute lockfile",
            detail: `Build required: dependencies changed. Their lockfile does not match them${code.error ? ` (${code.error})` : ""}. Press to compute it, and the dependencies are built from it.`,
            busy: false,
            failed: false,
          };
  }
}

/** The dependency states of Build, which {@link describeDependencies} words. */
export function isDependenciesState(
  code: ProposalCodeState,
): code is Extract<
  ProposalCodeState,
  { state: "lockfile" | "dependencies-building" | "dependencies-failed" }
> {
  return (
    code.state === "lockfile" ||
    code.state === "dependencies-building" ||
    code.state === "dependencies-failed"
  );
}

/**
 * Build, while the proposal's dependencies stand in its way (valbuild/home
 * `docs/technical/builds.md`, "Computing a lockfile"): they changed and the
 * lockfile does not match them -- "Build required: dependencies changed", and
 * the button computes the lockfile -- or they are being built, or they could
 * not be.
 */
function DependenciesButton({
  code,
  onPress,
  className,
}: {
  code: Extract<
    ProposalCodeState,
    {
      state: "lockfile" | "dependencies-building" | "dependencies-failed";
    }
  >;
  onPress: () => void;
  className?: string;
}) {
  const { label, detail: title, busy, failed } = describeDependencies(code);
  return (
    <button
      type="button"
      onClick={onPress}
      disabled={busy || failed}
      title={title}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-3 text-xs font-medium",
        failed
          ? "border-transparent bg-bg-error-primary text-fg-error-primary"
          : "border-border-proposal text-fg-primary hover:bg-bg-proposal-soft",
        "disabled:cursor-default",
        busy && "disabled:text-fg-disabled",
        className,
      )}
    >
      {busy ? (
        <Spinner size={14} />
      ) : failed ? (
        <AlertTriangle size={14} className="shrink-0" />
      ) : (
        <Package size={14} className="shrink-0" />
      )}
      <span className="truncate">{label}</span>
    </button>
  );
}

/**
 * Publish, in a proposal: merging it into the site. Once everything is saved
 * (and built) it is the next thing to do, so it is the primary -- the main
 * half of `ProposalActionButton` above a phone, the bottom bar's one action on
 * one -- and wears the proposal's colour rather than the site's green.
 *
 * At a published proposal's address it says so instead, and does nothing: a
 * merged proposal is finished. A closed one says Closed.
 */
export function ProposalPublishButton({
  location,
  onPublish,
  blockedBy,
  className,
}: {
  location: InProposal;
  /** Opens the publish dialog, which asks before anything is published. */
  onPublish: () => void;
  /**
   * Validation errors Publish would be refused for. The button is "Fix N"
   * and goes to them, as the site's Publish is: a disabled Publish with the
   * reason only on hover was the alternative.
   */
  blockedBy?: { errors: number; onShow: () => void };
  className?: string;
}) {
  const mayMerge = hasPermission(useAccess().access, "val:proposal:merge");
  if (location.proposal.status === "merged") {
    return (
      <button
        type="button"
        disabled
        title={location.publishBlockedBy ?? "Published to the site"}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-proposal px-3 text-xs font-medium text-fg-proposal",
          className,
        )}
      >
        <Check size={14} className="shrink-0" />
        <span className="truncate">Published</span>
      </button>
    );
  }
  if (location.proposal.status === "closed") {
    // Closed: nothing is saved, built or published from it until it is
    // reopened (`MergedProposalDialog` offers that).
    return (
      <button
        type="button"
        disabled
        title={location.publishBlockedBy ?? "This proposal is closed"}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-primary px-3 text-xs font-medium text-fg-secondary",
          className,
        )}
      >
        <span className="truncate">Closed</span>
      </button>
    );
  }
  if (!mayMerge) {
    /*
     * Not an action, so not a button that pretends to be one: where Publish
     * would be, the proposal's state, and who it is waiting for.
     */
    return (
      <span
        title="Saved. Someone who can merge proposals publishes it to the site."
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-border-proposal px-3 text-xs font-medium text-fg-proposal",
          className,
        )}
      >
        <Check size={14} className="shrink-0" />
        <span className="truncate">Saved</span>
      </span>
    );
  }
  if (
    blockedBy !== undefined &&
    blockedBy.errors > 0 &&
    location.publishBlockedBy === null
  ) {
    return (
      <button
        type="button"
        onClick={blockedBy.onShow}
        title={`${blockedBy.errors} validation ${blockedBy.errors === 1 ? "error" : "errors"} to fix before publishing. Press to see ${blockedBy.errors === 1 ? "it" : "them"}.`}
        className={cn(
          "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium",
          "bg-bg-error-primary text-fg-error-primary hover:bg-bg-error-primary-hover",
          className,
        )}
      >
        <AlertTriangle size={14} className="shrink-0" />
        <span className="truncate">
          {`Fix ${blockedBy.errors > 9 ? "9+" : blockedBy.errors}`}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onPublish}
      disabled={location.publishBlockedBy !== null}
      title={
        location.publishBlockedBy ??
        (location.unsaved > 0
          ? "Saves the proposal, then publishes it to the site"
          : "Publishes the proposal to the site")
      }
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-xs font-medium",
        "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover",
        "disabled:bg-bg-disabled disabled:text-fg-disabled",
        className,
      )}
    >
      <Upload size={14} className="shrink-0" />
      <span className="truncate">Publish</span>
    </button>
  );
}

/**
 * Commit, in a project connected to git (valbuild/home
 * `docs/technical/proposals.md`, "Commit"):
 * saves are commits on the proposal's content line, and only this -- or
 * Publish -- pushes the proposal as one commit to its git branch, where a
 * developer finds it. Commit and Publish use the project's commit message
 * setting (`studio.commitMessage`).
 */
export type ProposalCommit = {
  onCommit: () => void;
  state: "idle" | "committing";
  /** Its git branch: `val/p/<name>`. */
  branch: string;
  /** Everything saved is on the branch already: nothing to commit. */
  upToDate?: boolean;
};

/**
 * The validation errors that refuse Publish, or `null`. Only where a save
 * does not stop them first: in code mode, where a save takes invalid content,
 * and where Save updates the preview too. Otherwise Save is "Fix N" while
 * there are errors, and nothing unsaved means nothing invalid is waiting.
 * One rule for the top bar's button, the phone's and the changes sheet.
 */
export function publishRefusingErrors(
  saveBlockedBy: { errors: number; onShow: () => void } | undefined,
  { codeMode, saveBuilds }: { codeMode: boolean; saveBuilds: boolean },
): { errors: number; onShow: () => void } | null {
  if (saveBlockedBy === undefined || saveBlockedBy.errors === 0) return null;
  return codeMode || saveBuilds ? saveBlockedBy : null;
}

/** What a proposal's one primary action is: whichever step comes next. */
export type ProposalNextAction = "save" | "build" | "publish";

/**
 * The step that comes next, the same rule on every screen: Save while
 * anything is unsaved (or a save is running or failed), then Build while the
 * proposal has code its preview does not show yet, then Publish. Only what
 * was saved is ever published, and a proposal is built before it goes live.
 */
export function nextProposalAction(
  location: InProposal,
  canBuild: boolean,
  /**
   * Save updates the preview too (`onSaveAndBuild`): until the preview is up
   * to date -- whatever that takes, the packages included -- the next step
   * is Save's, and there is no Build step at all.
   */
  saveBuilds = false,
): ProposalNextAction {
  if (location.unsaved > 0 || location.save.state !== "idle") return "save";
  if (saveBuilds) {
    // A failed update is not Save's: see `ProposalSaveAndBuildButton`.
    return buildIsDue(location.code) ||
      previewUpdateOf(location.code).state === "updating"
      ? "save"
      : "publish";
  }
  if (location.code !== null && canBuild) return "build";
  return "publish";
}

type Tone = "primary" | "error" | "outline" | "muted";

const CARET_TONES: Record<Tone, string> = {
  primary:
    "bg-bg-proposal text-fg-on-proposal hover:bg-bg-proposal-hover border-l border-l-[color-mix(in_srgb,currentColor_30%,transparent)]",
  error:
    "bg-bg-error-primary text-fg-error-primary hover:bg-bg-error-primary-hover border-l border-l-[color-mix(in_srgb,currentColor_30%,transparent)]",
  outline:
    "border border-border-proposal text-fg-primary hover:bg-bg-proposal-soft",
  muted:
    "border border-border-float text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary",
};

/**
 * Save, Build and Publish, above a phone: ONE split button where Publish is
 * on the site. The main half is the step that comes next
 * ({@link nextProposalAction}) -- Save while there is something to save, so
 * it becomes Publish once there is not -- and the caret offers every step,
 * Publish among them, so publishing never waits for the button to get there:
 * Publish saves first. Shaped like `PreviewButton` beside it.
 *
 * Only the steps: what is done with the proposal's CHANGES. What is done
 * with the proposal itself -- compare, rename, copy its link, close -- is in
 * the switcher, as it is in the phone's sheet behind the location chip.
 *
 * At a published proposal's address there is nothing left to do, and it
 * says "Published", with no menu.
 */
export function ProposalActionButton({
  location,
  onSave,
  onBuild,
  onSaveAndBuild,
  onPublish,
  saveBlockedBy,
  codeMode = false,
  commit,
  defaultMenuOpen = false,
}: {
  location: InProposal;
  onSave: () => void;
  /** Absent: this proposal is not built here (an upgrade, in Val Build). */
  onBuild?: () => void;
  /**
   * Save, then update the preview: given (with `onBuild`), Save is the one
   * step for everything a preview takes, the packages included -- see
   * {@link ProposalSaveAndBuildButton}.
   */
  onSaveAndBuild?: () => void;
  onPublish: () => void;
  saveBlockedBy?: { errors: number; onShow: () => void };
  /**
   * The proposal is in code mode: Save saves whatever there is, invalid
   * content too, because a proposal is not the site and the errors stay
   * shown -- so there is no "Fix N". Publish is still refused with errors.
   */
  codeMode?: boolean;
  /** Commit, in a project connected to git. See {@link ProposalCommit}. */
  commit?: ProposalCommit;
  defaultMenuOpen?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(defaultMenuOpen);
  const containerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  useDismissOnOutsidePointer(containerRef, isOpen, close);
  // Publishing a proposal merges it into the site, which needs its own
  // permission: without it the steps stop at Save (`docs/plans/permissions.md`).
  const mayMerge = hasPermission(useAccess().access, "val:proposal:merge");
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  if (
    location.proposal.status === "merged" ||
    location.proposal.status === "closed"
  ) {
    return <ProposalPublishButton location={location} onPublish={onPublish} />;
  }
  const saveAndBuild =
    onSaveAndBuild !== undefined && onBuild !== undefined
      ? onSaveAndBuild
      : null;
  /*
   * The main half is whichever step comes next. With Save that updates the
   * preview, that is Save while there is anything to save or update, and
   * Publish once there is not -- a disabled Save with nothing to do hid the
   * one step left behind the caret.
   */
  // Without `val:proposal:merge` the "publish" step is `ProposalPublishButton`
  // saying "Saved": the state, not an action.
  const action: ProposalNextAction = nextProposalAction(
    location,
    onBuild !== undefined,
    saveAndBuild !== null,
  );
  const saving = location.save.state === "saving";
  const saveFailed = location.save.state === "failed";
  const errors =
    saveBlockedBy !== undefined && saveBlockedBy.errors > 0
      ? saveBlockedBy
      : null;
  // In code mode a save is never refused for the content: see `codeMode`.
  const blocked = !codeMode && location.unsaved > 0 ? errors : null;
  const code = location.code;
  const build =
    code === null || onBuild === undefined
      ? null
      : isDependenciesState(code)
        ? describeDependencies(code)
        : {
            label:
              code.state === "building"
                ? "Building…"
                : code.state === "failed"
                  ? "Build again"
                  : "Build",
            detail:
              code.state === "failed"
                ? `The build failed: ${code.error}`
                : "Code changed in this proposal. Build it so the preview shows it.",
            busy: code.state === "building",
            failed: code.state === "failed",
          };

  const publishErrors = publishRefusingErrors(saveBlockedBy, {
    codeMode,
    saveBuilds: saveAndBuild !== null,
  });
  const mainDisabled =
    action === "save"
      ? saving ||
        (saveAndBuild !== null && previewUpdateOf(code).state === "updating")
      : action === "build"
        ? build === null ||
          build.busy ||
          (build.failed && isDependenciesCode(code))
        : location.publishBlockedBy !== null;
  const mainTone: Tone =
    action === "save"
      ? blocked !== null || saveFailed
        ? "error"
        : "primary"
      : action === "build"
        ? build?.failed
          ? "error"
          : "outline"
        : publishErrors !== null && location.publishBlockedBy === null
          ? "error"
          : "primary";
  const caretTone: Tone = mainDisabled ? "muted" : mainTone;

  const choose = (act: () => void) => () => {
    setIsOpen(false);
    act();
  };
  const publishRefusedBy =
    location.publishBlockedBy ??
    (publishErrors !== null
      ? `Fix the ${publishErrors.errors === 1 ? "validation error" : `${publishErrors.errors} validation errors`} first: only valid content is published.`
      : blocked !== null
        ? "Fix the validation errors first: publishing saves the changes."
        : null);
  const committing = commit?.state === "committing";

  return (
    <div ref={containerRef} className="relative h-8 shrink-0">
      <div className="inline-flex h-full items-stretch">
        {action === "save" && saveAndBuild !== null ? (
          <ProposalSaveAndBuildButton
            location={location}
            onSaveAndBuild={saveAndBuild}
            blockedBy={codeMode ? undefined : saveBlockedBy}
            className="rounded-r-none"
          />
        ) : action === "save" ? (
          <ProposalSaveButton
            location={location}
            onSave={onSave}
            blockedBy={saveBlockedBy}
            className="rounded-r-none"
          />
        ) : action === "build" && onBuild !== undefined ? (
          <ProposalBuildButton
            location={location}
            onBuild={onBuild}
            className="rounded-r-none"
          />
        ) : (
          <ProposalPublishButton
            location={location}
            onPublish={onPublish}
            blockedBy={publishErrors ?? undefined}
            className="rounded-r-none"
          />
        )}
        <button
          type="button"
          aria-label="More ways to save and publish"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          onClick={() => setIsOpen((open) => !open)}
          className={cn(
            "grid w-7 place-items-center rounded-r-md",
            CARET_TONES[caretTone],
            // Outlined halves share the border between them.
            (caretTone === "outline" || caretTone === "muted") && "-ml-px",
          )}
        >
          <ChevronDown size={13} />
        </button>
      </div>
      {isOpen && (
        <div
          role="menu"
          className="absolute right-0 top-full z-full mt-1 w-64 rounded-md border border-border-float bg-bg-float py-1 shadow-lg"
        >
          {saveAndBuild === null &&
            location.unsaved > 0 &&
            (blocked !== null ? (
              <MenuItem
                icon={
                  <AlertTriangle
                    size={14}
                    className="text-fg-error-on-surface"
                  />
                }
                onClick={choose(blocked.onShow)}
                detail="They have to be fixed before the proposal can be saved"
              >
                {`Fix ${blocked.errors} validation ${blocked.errors === 1 ? "error" : "errors"}`}
              </MenuItem>
            ) : (
              <MenuItem
                icon={saving ? <Spinner size={14} /> : <Save size={14} />}
                onClick={choose(onSave)}
                disabled={saving}
                detail={
                  saveFailed && location.save.state === "failed"
                    ? `${location.save.error}. Press to try again.`
                    : saveAndBuild !== null && buildIsDue(code)
                      ? "Then updates the preview. Nothing reaches the site."
                      : "Keep them in the proposal. Nothing reaches the site."
                }
              >
                {saving
                  ? "Saving…"
                  : `Save ${location.unsaved} ${location.unsaved === 1 ? "change" : "changes"}`}
              </MenuItem>
            ))}
          {saveAndBuild !== null && errors !== null && (
            <MenuItem
              icon={
                <AlertTriangle size={14} className="text-fg-error-on-surface" />
              }
              onClick={choose(errors.onShow)}
              detail={
                codeMode
                  ? "Saved as they are. They have to be fixed before the proposal is published."
                  : "They have to be fixed before the proposal can be saved"
              }
            >
              {`Show ${errors.errors} validation ${errors.errors === 1 ? "error" : "errors"}`}
            </MenuItem>
          )}
          {commit !== undefined && (
            <MenuItem
              icon={
                committing ? <Spinner size={14} /> : <GitCommit size={14} />
              }
              onClick={choose(commit.onCommit)}
              disabled={committing || commit.upToDate === true}
              detail={
                committing
                  ? "Committing the proposal to its branch…"
                  : commit.upToDate === true
                    ? `Everything saved is committed to ${commit.branch}.`
                    : location.unsaved > 0
                      ? `Saves the changes, then commits the proposal to ${commit.branch}, for developers to find in git.`
                      : `Commits the proposal as it stands to ${commit.branch}, for developers to find in git.`
              }
            >
              {committing ? "Committing…" : "Commit"}
            </MenuItem>
          )}
          {build !== null && onBuild !== undefined && saveAndBuild === null && (
            <MenuItem
              icon={
                build.busy ? (
                  <Spinner size={14} />
                ) : build.failed ? (
                  <AlertTriangle
                    size={14}
                    className="text-fg-error-on-surface"
                  />
                ) : (
                  <Hammer size={14} />
                )
              }
              onClick={choose(onBuild)}
              disabled={
                build.busy || (build.failed && isDependenciesCode(code))
              }
              detail={build.detail}
            >
              {build.label}
            </MenuItem>
          )}
          {mayMerge && (
            <MenuItem
              icon={<Upload size={14} />}
              onClick={choose(onPublish)}
              disabled={publishRefusedBy !== null}
              detail={
                publishRefusedBy ??
                (location.unsaved > 0
                  ? commit !== undefined
                    ? "Saves the changes, commits them, then merges the proposal into the site"
                    : "Saves the changes first, then publishes the proposal"
                  : commit !== undefined
                    ? "Commits what is not on the branch yet, then merges the proposal into the site"
                    : "Merges the proposal into the site, as one change")
              }
            >
              Publish to the site
            </MenuItem>
          )}
        </div>
      )}
    </div>
  );
}

function isDependenciesCode(code: ProposalCodeState | null): boolean {
  return code !== null && isDependenciesState(code);
}

/**
 * What the proposal's address is doing after a save, in a few words: being
 * made, catching up with the last save, checking that it still renders, or
 * failing at one of those. `null` when it is all done, which is most of the
 * time.
 */
export function proposalProgress(
  location: InProposal,
): { busy: boolean; label: string; detail: string } | null {
  const running = (job: ProposalJobState | null | undefined) =>
    job?.status === "pending" || job?.status === "running";
  const failure = (job: ProposalJobState | null | undefined) =>
    job?.status === "failed" ? { error: job.error } : null;
  const { setup } = location.proposal;
  if (running(setup)) {
    return {
      busy: true,
      label: "Setting up…",
      detail:
        "Making the proposal's own address. You can edit meanwhile; the preview follows when it is ready.",
    };
  }
  const setupFailed = failure(setup);
  if (setupFailed !== null) {
    return {
      busy: false,
      label: "Setup failed",
      detail: `The proposal's address could not be made${setupFailed.error ? `: ${setupFailed.error}` : "."} Your changes are kept.`,
    };
  }
  if (running(location.overlay)) {
    return {
      busy: true,
      label: "Updating the preview…",
      detail: "Bringing the proposal's address up to the last save.",
    };
  }
  const overlayFailed = failure(location.overlay);
  if (overlayFailed !== null) {
    return {
      busy: false,
      label: "Preview not updated",
      detail: `The proposal's address could not be brought up to the last save${overlayFailed.error ? `: ${overlayFailed.error}` : "."} The save itself is kept.`,
    };
  }
  if (running(location.renderCheck)) {
    return {
      busy: true,
      label: "Checking the preview…",
      detail: "Checking that the proposal's pages still render after the save.",
    };
  }
  const renderFailed = failure(location.renderCheck);
  if (renderFailed !== null) {
    return {
      busy: false,
      label: "Preview did not render",
      detail: `After the last save, the proposal's pages did not render${renderFailed.error ? `: ${renderFailed.error}` : "."} Fix what changed and save again.`,
    };
  }
  return null;
}

/** {@link proposalProgress}, beside the switcher: nothing while all is done. */
export function ProposalProgress({ location }: { location: InProposal }) {
  const progress = proposalProgress(location);
  if (progress === null) return null;
  return (
    <span
      role="status"
      title={progress.detail}
      aria-label={`${progress.label} ${progress.detail}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 px-1 text-xs",
        progress.busy ? "text-fg-secondary" : "text-fg-warning-primary",
      )}
    >
      {progress.busy ? (
        <Spinner size={12} />
      ) : (
        <AlertTriangle size={13} className="shrink-0" />
      )}
      <span className="hidden lg:inline">{progress.label}</span>
    </span>
  );
}

function MenuItem({
  icon,
  onClick,
  destructive = false,
  disabled = false,
  detail,
  children,
}: {
  icon: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  detail?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex w-full items-start gap-2 px-3 py-1.5 text-left text-xs hover:bg-bg-float-raised disabled:hover:bg-transparent",
        destructive
          ? "text-fg-error-on-surface"
          : disabled
            ? "text-fg-disabled"
            : "text-fg-primary",
      )}
    >
      <span className="grid w-4 shrink-0 place-items-center pt-0.5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{children}</span>
        {detail !== undefined && (
          <span className="block text-[0.6875rem] text-fg-secondary-alt">
            {detail}
          </span>
        )}
      </span>
    </button>
  );
}
