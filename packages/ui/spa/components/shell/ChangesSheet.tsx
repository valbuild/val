import {
  AlertTriangle,
  GitBranch,
  GitCommit,
  GitCompare,
  Globe,
  Hammer,
  Package,
  Save,
  Upload,
} from "lucide-react";
import { FloatingPanel } from "./FloatingPanel";
import { SheetHeading, SheetRow } from "./PhoneSheet";
import type { TopBarProposals } from "./TopBar";
import { DiscardAllQuickAction, reviewChangesLabel } from "./UtilityPanel";
import { ShellBreakpoint } from "./types";
import {
  buildIsDue,
  describeDependencies,
  isDependenciesState,
  previewUpdateOf,
  publishRefusingErrors,
  type PreviewUpdate,
} from "../proposals/ProposalBar";

/**
 * What you can do with the changes, on a phone: the sheet behind the caret
 * beside the bottom bar's primary button.
 *
 * The bottom bar has room for ONE action, and which one depends on where you
 * are and what state the work is in (see `MobilePrimaryAction`). Everything
 * else you can do with the same changes is here, so pressing the caret always
 * finds the rest: Review and Discard everywhere, and in a proposal Save, Build
 * and Publish too -- publishing a proposal is merging its changes, so it
 * belongs with them rather than with the proposal's own name and settings in
 * `ProposalSheet`.
 */
export function ChangesSheet({
  breakpoint,
  proposals,
  onCompare,
  reviewCount,
  pendingChanges,
  onDiscardAll,
  discardAllDescription,
  portalContainer,
  onClose,
}: {
  breakpoint: ShellBreakpoint;
  proposals?: TopBarProposals;
  onCompare?: () => void;
  reviewCount?: number;
  pendingChanges: number;
  onDiscardAll?: () => void;
  discardAllDescription?: string;
  portalContainer?: HTMLElement | null;
  onClose: () => void;
}) {
  const here =
    proposals?.location.kind === "proposal" ? proposals.location : null;
  // Save updates the preview too, where the app offers it.
  const saveAndUpdate =
    proposals?.onBuild !== undefined ? proposals.onSaveAndBuild : undefined;
  const update: PreviewUpdate = previewUpdateOf(here?.code ?? null);
  const updateDue = buildIsDue(here?.code ?? null);
  const choose = (action: () => void) => () => {
    onClose();
    action();
  };
  const errors =
    proposals?.saveBlockedBy !== undefined && proposals.saveBlockedBy.errors > 0
      ? proposals.saveBlockedBy
      : null;
  // In code mode a save is never refused for the content (`ProposalActionButton`).
  const codeMode = proposals?.codeMode?.on === true;
  const blocked =
    here !== null && here.unsaved > 0 && !codeMode ? errors : null;
  const commit = proposals?.commit;
  const publishErrors = publishRefusingErrors(proposals?.saveBlockedBy, {
    codeMode,
    saveBuilds: saveAndUpdate !== undefined,
  });
  const publishRefusedBy =
    here === null
      ? null
      : (here.publishBlockedBy ??
        (publishErrors !== null
          ? `Fix the ${publishErrors.errors === 1 ? "validation error" : `${publishErrors.errors} validation errors`} first: only valid content is published.`
          : null));
  return (
    <FloatingPanel
      side="right"
      width={320}
      title="Changes"
      mobileVariant="bottom-sheet"
      breakpoint={breakpoint}
      onClose={onClose}
      tone={here !== null ? "proposal" : undefined}
      heading={
        here !== null ? (
          <SheetHeading
            proposal
            kicker={
              <>
                <GitBranch size={12} /> Proposal
              </>
            }
            title="Changes"
            detail={`${here.unsaved} unsaved · ${here.proposal.changes} saved`}
          />
        ) : (
          <SheetHeading
            kicker={
              <>
                <Globe size={12} /> The site
              </>
            }
            title="Changes"
            detail={
              pendingChanges > 0
                ? `${pendingChanges} not published`
                : "Nothing waiting to be published"
            }
          />
        )
      }
    >
      <div className="py-1 pb-4">
        {proposals !== undefined && here !== null && here.unsaved > 0 && (
          <>
            {blocked !== null ? (
              <SheetRow
                icon={
                  <AlertTriangle
                    size={16}
                    className="text-fg-error-on-surface"
                  />
                }
                detail="They have to be fixed before the proposal can be saved"
                onClick={choose(blocked.onShow)}
              >
                {`Fix ${blocked.errors} validation ${blocked.errors === 1 ? "error" : "errors"}`}
              </SheetRow>
            ) : (
              <SheetRow
                icon={<Save size={16} />}
                trailing={here.unsaved}
                disabled={here.save.state === "saving"}
                detail={
                  here.save.state === "failed"
                    ? `${here.save.error}. Press to try again.`
                    : undefined
                }
                onClick={choose(saveAndUpdate ?? proposals.onSave)}
              >
                {here.save.state === "saving" ? "Saving…" : "Save"}
              </SheetRow>
            )}
          </>
        )}
        {onCompare !== undefined && (
          <SheetRow
            icon={<GitCompare size={16} />}
            detail="Side by side with what they replace"
            onClick={choose(onCompare)}
            // Where Review is on a phone: the tour's Review step opens this
            // sheet and outlines it (`tourReveal.ts`).
            tourTarget="review"
          >
            {reviewChangesLabel(pendingChanges, reviewCount)}
          </SheetRow>
        )}
        {/*
         * Save updates the preview too: one row for whatever that takes,
         * offered on its own only while there is nothing to save first.
         */}
        {saveAndUpdate !== undefined &&
          here !== null &&
          here.unsaved === 0 &&
          (updateDue || update.state === "updating") && (
            <SheetRow
              icon={<Hammer size={16} />}
              disabled={!updateDue}
              detail={previewUpdateDetail(update)}
              onClick={choose(saveAndUpdate)}
            >
              {previewUpdateLabel(update)}
            </SheetRow>
          )}
        {saveAndUpdate === undefined &&
          proposals?.onBuild !== undefined &&
          here !== null &&
          here.code !== null &&
          isDependenciesState(here.code) && (
            <SheetRow
              icon={<Package size={16} />}
              disabled={
                describeDependencies(here.code).busy ||
                describeDependencies(here.code).failed
              }
              detail={describeDependencies(here.code).detail}
              onClick={choose(proposals.onBuild)}
            >
              {describeDependencies(here.code).label}
            </SheetRow>
          )}
        {saveAndUpdate === undefined &&
          proposals?.onBuild !== undefined &&
          here !== null &&
          here.code !== null &&
          !isDependenciesState(here.code) && (
            <SheetRow
              icon={<Hammer size={16} />}
              disabled={here.code.state === "building"}
              detail={
                here.code.state === "failed"
                  ? `The build failed: ${here.code.error}. Press to build again.`
                  : here.code.state === "blocked"
                    ? "This browser builds the proposal in a new tab, and did not let it open. Press to open it."
                    : "Code changed in this proposal. Build it so the preview shows it."
              }
              onClick={choose(proposals.onBuild)}
            >
              {here.code.state === "building"
                ? "Building…"
                : here.code.state === "blocked"
                  ? "Open the tab to build"
                  : "Build"}
            </SheetRow>
          )}
        {commit !== undefined && here !== null && (
          <SheetRow
            icon={<GitCommit size={16} />}
            disabled={commit.state === "committing" || commit.upToDate === true}
            detail={
              commit.state === "committing"
                ? "Committing the proposal to its branch…"
                : commit.upToDate === true
                  ? `Everything saved is committed to ${commit.branch}.`
                  : `Commits the proposal to ${commit.branch}, for developers to find in git.`
            }
            onClick={choose(commit.onCommit)}
          >
            {commit.state === "committing" ? "Committing…" : "Commit"}
          </SheetRow>
        )}
        {proposals !== undefined && here !== null && (
          <SheetRow
            icon={<Upload size={16} />}
            disabled={publishRefusedBy !== null}
            detail={
              publishRefusedBy ??
              (here.unsaved > 0
                ? "Saves the proposal, then publishes it"
                : "Merges the proposal into the site")
            }
            onClick={choose(proposals.onPublish)}
          >
            Publish to the site
          </SheetRow>
        )}
        {onDiscardAll !== undefined && pendingChanges > 0 && (
          <DiscardAllQuickAction
            variant="sheet"
            count={pendingChanges}
            description={discardAllDescription}
            onConfirm={() => {
              onClose();
              onDiscardAll();
            }}
            portalContainer={portalContainer}
          />
        )}
      </div>
    </FloatingPanel>
  );
}

function previewUpdateLabel(update: PreviewUpdate): string {
  switch (update.state) {
    case "updating":
      return "Updating the preview…";
    case "blocked":
      return "Open the tab to update";
    default:
      return "Update the preview";
  }
}

function previewUpdateDetail(update: PreviewUpdate): string {
  switch (update.state) {
    case "updating":
      return "Showing the latest changes in the preview.";
    case "blocked":
      return "This browser updates the preview in a new tab, and did not let it open.";
    default:
      return "Show the latest changes in the preview.";
  }
}
