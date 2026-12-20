import {
  CommentsFollowChat,
  CommentsProvider,
} from "../comments/CommentsContext";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ValBuildAccess } from "./useValBuildAccess";
import {
  Internal,
  ModuleFilePath,
  SourcePath,
  hasPermission,
} from "@valbuild/core";
import { useAccess } from "../../hooks/useAccess";
import { SettingsNotShown } from "../access/SettingsNotShown";
import { useRequestNotices } from "../access/RequestNotices";
import type { JSONValue } from "@valbuild/core/patch";
import {
  isCanvasSelectionColor,
  relocateForLocale,
  ValCanvasElement,
  type PickedElement,
} from "@valbuild/shared/internal";
import { isListedUnder } from "../../utils/isAtLocation";
import {
  findShellSelection,
  Shell,
  ShellSelection,
  type ShellInstallTarget,
  type ShellProps,
} from "./Shell";
import { leaveProposalOffHomeScreen } from "../../studioApp/studioApp";
import type { PageWorkspaceProps } from "./canvas/PageWorkspace";
import {
  CanvasFrame,
  type InlineEditPlace,
  PageCamera,
  PageInteractor,
  PageLogReader,
  PageReader,
} from "./canvas/CanvasFrame";
import { useCanvasComponentEdits } from "./canvas/CanvasComponentEdits";
import { AssistantPage, AssistantPageContext } from "./canvas/AssistantPage";
import { canvasFallbackRoute } from "./canvasFallbackRoute";
import { SaveState } from "./StatusBar";
import { RemoteFilesCard, UploadsOffChip } from "./RemoteFilesNotice";
import {
  useStudioAccess,
  type StudioAccessState,
} from "./planLimits/useStudioAccess";
import { useResumeRefusedSaves } from "./planLimits/useResumeRefusedSaves";
import { usePlanNotice } from "./planLimits/usePlanNotice";
import { noticeCountsChanges } from "./planLimits/planNotices";
import { useRefusalToastRefresh } from "./planLimits/useRefusalToastRefresh";
import { PlanNoticeCard } from "./planLimits/PlanNoticeCard";
import { PlanStatusBar } from "./planLimits/PlanStatusBar";
import type { Owner } from "./planLimits/studioAccess";
import { planToastAction } from "./planLimits/planCopy";
import { useRemoteFiles } from "../ValRemoteProvider";
import { saveStateOf, useSteadySaveState } from "./useSteadySaveState";
import { SaveFailedNotice } from "./SaveFailedNotice";
import type { FloatingNoticeItem } from "./FloatingNotices";
import { AlertTriangle } from "lucide-react";
import { PublishState } from "./TopBar";
import {
  ShellBreakpoint,
  ShellData,
  ShellDestination,
  ShellExternalPage,
  ShellMediaGallery,
  ShellValidationError,
} from "./types";
import { useShellData, useShellLiveData } from "./useShellData";
import { sameItems } from "../../stores/react/useStoreValue";
import { useShellVersions } from "./useShellVersions";
import { pagesInLocale } from "./localePages";
import { ValSettingsSections } from "./ValSettingsSections";
import { SiteUpdateSection } from "./SiteUpdateSection";
import { ConnectedExternalPages } from "./ConnectedExternalPages";
import { useValPortal } from "../ValPortalProvider";
import { useContentSearch } from "./useContentSearch";
import {
  parseShellUrlState,
  ShellUrlState,
  useShellUrlState,
  useWriteShellUrlState,
} from "./useShellUrlState";
import { Module } from "../Module";
import { useRequestUpload } from "../UploadRequest";
import { useAddPage } from "../useAddPage";
import { useDuplicatePage } from "../useDuplicatePage";
import { useRenamePage } from "../useRenamePage";
import { PublishButton } from "../PublishButton";
import { ValidateRoute } from "../validate/ValidateRoute";
import { useValidateCount } from "../validate/useValidateCount";
import { ComparePatchSets, CompareLoading } from "../ComparePatchSets";
import { isPathWithin } from "../../utils/sourcePath";
import { cn } from "../designSystem/cn";
import { CLEAR_OF_BOTTOM_BARS } from "./MobileChrome";
import { useValDemo } from "../../demo/ValDemoContext";
import { DemoBanner } from "../../demo/DemoBanner";
import { DemoPublishButton } from "../../demo/DemoPublishButton";
import {
  demoTourSteps,
  demoTourStepsFromSite,
  readDemoTourSeen,
  writeDemoTourSeen,
} from "../../demo/demoTour";
import { demoScriptFromSite, markDemoTourDone } from "../../demo/demoScript";
import type { TourRun } from "./tourSteps";
import { PublishHandoffCard, handoffCardInStudio } from "./PublishHandoff";
import { usePublishIndicator } from "../../publish/usePublishIndicator";
import { LoginDialog } from "../LoginDialog";
import { PatchErrorsDialog } from "../PatchErrorsDialog";
import { GlobalErrors } from "../GlobalErrors";
import { TransientErrorToasts } from "../TransientErrorToasts";
import { Toaster } from "../designSystem/sonner";
import { useTheme } from "../ValThemeProvider";
import {
  VAL_ERRORS_ROUTE,
  VAL_HOME_ROUTE,
  VAL_HISTORY_ROUTE,
  VAL_COMPONENTS_ROUTE,
  VAL_CHECKS_ROUTE,
  VAL_REVIEW_ROUTE,
  scrollToStudioPath,
  useNavigation,
  useHistoryParams,
} from "../ValRouter";
import { HistoryPane } from "../../history/HistoryPane";
import { ReviewLoader, ReviewSurface } from "../../review/ReviewSurface";
import { useDiscardAll } from "../useDiscardAll";
import { historyEnabledFor } from "./historyEnabled";
import { CommitList } from "../../history/CommitList";
import { useStudioSketchpads } from "../sketchpad/useStudioSketchpads";
import { PanelEmptyState } from "./FloatingPanel";
import { useCommitList } from "../../history/useCommitList";
import { useSchemas, useValConfig } from "../ValFieldProvider";
import { RestoreControls } from "../../history/RestoreControls";
import { RestoreModeProvider } from "../../history/RestoreModeContext";
import { useDirectedRestore } from "../../history/useDirectedRestore";
import { HistorySplit } from "../../history/HistorySplit";
import { useHistoricalCommit } from "../../history/useHistoricalCommit";
import {
  useAllPatchErrors,
  useAuthenticationState,
  useConnectionStatus,
  useProfilesError,
  usePatchSets,
  usePendingClientSidePatchIds,
  useChangesToReview,
  useProfilesByAuthorId,
  usePublishCount,
  usePublishSummary,
  useStudioDeployState,
  useSiteHandoffState,
  useOtherPublishJobs,
  useStudioIsDeployer,
  useInitialPatchesApplied,
  usePatchFetchError,
  usePendingChangesProgress,
  useValMode,
  useAutoPublish,
  useCurrentProposal,
  useHistoryBranch,
  useReportError,
  useChangesWithoutModuleNotice,
  useGlobalTransientErrors,
  useAddModuleFilePatch,
  useCurrentProfileId,
  usePublishJobsState,
} from "../ValProvider";
import {
  useFilePatchIds,
  useGetNavPath,
  usePatchSyncState,
  useFailedSave,
  useResolveNavPath,
  useRetrySave,
} from "../ValFieldProvider";
import type { NavPathResolution } from "../getNavPath";
import { refToUrl } from "../MediaPicker/refToUrl";
import { useAllValidationErrors } from "../ValErrorProvider";
import { AIChatSurface } from "../AIChatSurface";
import { useAIChatActions, useInsertFieldRef } from "../AIChatActionsContext";
import { useValSystem } from "../../stores/react/SystemContext";
import { useProjectLocales } from "../../hooks/useProjectLocales";
import { useStudioSettings } from "../../hooks/useStudioSettings";
import { isTourOffered } from "../../hooks/studioSettings";
import { LocaleFilterProvider } from "../LocaleFilterProvider";
import { useProposalsBar } from "../proposals/useProposalsBar";
import { useBuildEpoch, useServingBuild } from "./canvas/useServedBuild";
import { useCanvasInlineEdit } from "./canvas/useCanvasInlineEdit";
import { useCanvasTextFields } from "./canvas/useCanvasTextFields";
import { CanvasInlineRichTextToolbar } from "./canvas/CanvasInlineRichTextToolbar";
import { CanvasInlineEditFloat } from "./canvas/CanvasInlineFieldErrors";
import { useSelectModePreference } from "../../hooks/selectModePreference";
import {
  useCodeModeQuickPreview,
  withQuickPreviewState,
} from "../proposals/useCodeModeQuickPreview";
import { useSiteChanges } from "../../proposals/useSiteChanges";
import { ReviewPageRoute } from "../../reviewPage/ReviewPageRoute";
import { CodeChangesConnected } from "../proposals/CodeChangesConnected";
import { CodeModeStatus } from "../proposals/CodeModeStatus";
import { AdeptView } from "./AdeptView";
import { ChecksView } from "../checks/ChecksView";
import { heldPublishNotices } from "../checks/HeldPublishNotice";
import { LogsInPreviewsPlace, useLogsTarget } from "./Logs";
import {
  ComponentsContent,
  ComponentsStage,
} from "../componentsView/ComponentsView";
import {
  collectComponents,
  componentUseAt,
  hasLinkedComponents,
} from "../../utils/collectComponents";
import { OpenInComponentsContext } from "../componentsView/openInComponents";
import { updateComponentsUrlState } from "../componentsView/componentsUrlState";
import {
  ComponentsCodeContext,
  storeQuickPreviewHere,
  type ComponentsCode,
} from "../componentsView/componentsCode";
import { ContentAnalyticsProvider } from "../../analytics/ContentAnalyticsProvider";
import { useRequestsForMe } from "../../requests/useRequests";
import { useRequestsApi } from "../../requests/useRequestsApi";
import { requestNotices as askNoticesOf } from "../../requests/RequestNotice";

/**
 * The Val studio on the floating shell.
 *
 * The shell itself is presentational: it takes `ShellData` and calls back. This
 * is the half that knows about Val — it reads the providers, hands the shell
 * the real field editor, and turns a selection into navigation. Everything the
 * shell cannot answer on its own (publishing, the compare and errors views,
 * signing out) is delegated to the components that already own it rather than
 * reimplemented against the new layout.
 */
/** Stable, so the proposals bar's callbacks do not move with every render. */
const NO_OWNERS: Owner[] = [];

export function ValShell() {
  const shellData = useShellData();
  const authenticationState = useAuthenticationState();
  /**
   * What the project's plan allows, from Val Build: the organization's
   * read-only state and the project's own limits. See `planLimits/`. Asked
   * only where the Studio is connected to Val Build (the same test that
   * mounts its web components): elsewhere the proxy has nothing to forward
   * to, and answers 404. Here rather than in the body because the toasts
   * below use it too, to put the next step beside a refused write.
   */
  const project = useValConfig()?.project;
  const valBuildConnected =
    authenticationState !== "login-required" &&
    shellData.status === "success" &&
    shellData.data.webComponentsUrl !== undefined;
  const studioAccess = useStudioAccess(valBuildConnected ? project : undefined);
  const { access } = studioAccess;
  useResumeRefusedSaves(access);
  const toastActionFor = useCallback(
    (error: { message: string; details?: string }) => {
      const action =
        planToastAction(access, error.details) ??
        planToastAction(access, error.message);
      if (action === null) return undefined;
      return {
        label: action.label,
        onClick: () => {
          if (action.external) window.open(action.href, "_blank", "noopener");
          else window.location.assign(action.href);
        },
      };
    },
    [access],
  );

  if (authenticationState === "login-required") {
    return (
      <div className="min-h-[100svh] bg-bg-primary">
        <LoginDialog />
      </div>
    );
  }

  return (
    <>
      <ValShellBody state={shellData} studioAccess={studioAccess} />
      <Toaster />
      <TransientErrorToasts actionFor={toastActionFor} />
      <PatchErrorsDialog />
      <GlobalErrors />
    </>
  );
}

/**
 * Split from `ValShell` so the login gate above returns before any of these
 * hooks run: a signed-out session has no profile, no patch sets and no
 * navigation to load, and asking for them only produces failing requests
 * behind the login dialog.
 *
 * A `memo`, so `ValShell` rendering -- for its own reasons, or for an answer
 * of `useShellData` that came out the same -- is not this rendering. And
 * nothing read in here may move with a field write: this builds the props of
 * the whole Studio, so a render here is a render of all of it. What a write
 * moves is read in `ValShellLive`, at the foot of this file.
 */
const ValShellBody = memo(function ValShellBody({
  state,
  studioAccess,
}: {
  state: ReturnType<typeof useShellData>;
  studioAccess: StudioAccessState;
}) {
  /*
   * A demo (`docs/plans/demo-mode.md`): the same Studio, with its own tour,
   * a card saying what this is, Publish explained rather than done, and no
   * uploads. Read once at mount, as whether the tour has been seen in this
   * tab is.
   */
  const demo = useValDemo();
  const versions = useShellVersions();
  /*
   * The demo script (`ValDemoOptions.tours`): tours the card lists, for the
   * visitor to pick from. Where there is one, nothing opens by itself -- the
   * card asks first -- unless a link names a tour (`/val?tour=pages`).
   */
  const demoScript = useMemo(
    () =>
      demo === null ? null : demoScriptFromSite(demo.tours, demo.audiences),
    [demo],
  );
  /*
   * How a tour goes to the page it starts on: `openPath`, which is made
   * further down, with the navigation it needs. A ref, so a run can be made
   * up here -- before the first render, for a tour a link names.
   */
  const openPathForTour = useRef<((path: SourcePath) => void) | null>(null);
  const demoTourRun = useCallback(
    (tourId: string): TourRun | null => {
      const tour = demoScript?.tours.find((t) => t.id === tourId);
      if (!tour) return null;
      const { start } = tour;
      return {
        steps: tour.steps,
        ...(start ? { onStart: () => openPathForTour.current?.(start) } : {}),
        onFinish: () => markDemoTourDone(tour.id),
      };
    },
    [demoScript],
  );
  const [demoTourPending] = useState<boolean | TourRun>(() => {
    if (demo === null) return false;
    if (demoScript) {
      const named = readTourParam();
      return (named !== null && demoTourRun(named)) || false;
    }
    return !readDemoTourSeen();
  });
  /*
   * The site's own tour when it wrote one (`<ValApp demo={{ tour }}>`), so
   * what the demo says changes with the site rather than with a release; the
   * Studio's demo tour otherwise.
   */
  const buildDemoTourSteps = useMemo(
    () =>
      demo === null
        ? undefined
        : (project: { destinations: readonly ShellDestination[] }) =>
            // With a script, the tour Quick actions offers is its first.
            demoScript
              ? (demoScript.tours[0]?.steps ?? [])
              : demo.tour && demo.tour.length > 0
                ? demoTourStepsFromSite(demo.tour)
                : demoTourSteps({ ...project, uploads: demo.uploads }),
    [demo, demoScript],
  );
  /**
   * The place on the page the tour's step is about, outlined by the page in
   * front of the canvas's own selection: what the step points at is what the
   * visitor should look at.
   */
  const [tourPagePath, setTourPagePath] = useState<SourcePath | null>(null);
  /**
   * "Do it for me" for a step that asks for an edit: the same patch typing
   * the value into the field would make, through the same store.
   */
  const { addModuleFilePatch } = useAddModuleFilePatch();
  const writeForTour = useCallback(
    (path: SourcePath, value: JSONValue, add: boolean) => {
      const [moduleFilePath, modulePath] =
        Internal.splitModuleFilePathAndModulePath(path);
      const patchPath = Internal.createPatchPath(modulePath);
      addModuleFilePatch(
        moduleFilePath,
        [
          add
            ? { op: "add", path: patchPath, value }
            : { op: "replace", path: patchPath, value },
        ],
        // Unused by the store; see `useAddModuleFilePatch`.
        "string",
      );
    },
    [addModuleFilePatch],
  );
  const { resolvedTheme, setTheme, themeStyle } = useTheme();
  /**
   * The outline colours to hand the canvas frame.
   *
   * `themeStyle` holds them because `themeCustomProperties` writes
   * `--bg-page-selection` and its soft variant explicitly — see the note there
   * on why they cannot be left to `var()`. Taking them from the same object the
   * chrome uses is what keeps the page's outlines and the studio's pick button
   * the same colour.
   */
  const canvasSelectionColors = useMemo(() => {
    const selection = themeStyle["--bg-page-selection"];
    const selectionSoft = themeStyle["--bg-page-selection-soft"];
    if (typeof selection !== "string" || typeof selectionSoft !== "string") {
      return undefined;
    }
    return { selection, selectionSoft };
  }, [themeStyle]);
  const mode = useValMode();
  /**
   * Why there is no profile, when the studio expected one.
   *
   * Only once it has given up retrying — see `useProfilesError`. Nothing in the
   * editor depends on it, so this is reported beside the account rather than as
   * a banner: `/profiles` answering "Project not found" is a configuration
   * problem, not a reason to stop working.
   */
  const profilesError = useProfilesError();
  /**
   * Whether there is an assistant at all.
   *
   * `assistant.enabled` in the project's settings module, resolved by
   * `useAssistantAvailability` and carried here by `AIChatActionsProvider`. Not
   * the connection: an assistant that is currently offline still gets its
   * panel, which is where `aiConnectionError` and its retry are shown.
   */
  const { isAIChatEnabled, setOpenAIChatImpl } = useAIChatActions();
  /**
   * Whether this project offers the guided tour — `studio.tour` in
   * `s.settings()`. Unset means yes; see `isTourOffered`.
   */
  const studioSettings = useStudioSettings();
  const insertFieldRef = useInsertFieldRef();
  const navigation = useNavigation();
  const validateCount = useValidateCount();
  const { history } = useHistoryParams();
  const commitState = useHistoricalCommit(history.commitSha);
  /*
   * NOT read here: whether a write is saved yet, how many changes are
   * pending, what Discard all would discard. Each moves with every field
   * write, and this component renders the whole Studio. `ValShellLive`
   * reads them, below, and hands them to the shell's live store.
   */
  const failedSave = useFailedSave();
  const retrySave = useRetrySave();
  const validationErrors = useAllValidationErrors();
  // The query the search overlay is showing, so the content index can answer
  // it. Held here because the overlay is presentational and the index is not.
  const [searchQuery, setSearchQuery] = useState("");
  /**
   * Remote files unavailable: a card above the editor, folded into a chip in
   * the status bar once dismissed. See `RemoteFilesNotice`. Read from the
   * remote settings themselves rather than `useGlobalError`, which reports one
   * error at a time and would hide this behind a passing network blip.
   */
  const remoteFiles = useRemoteFiles();
  const [remoteNoticeDismissed, setRemoteNoticeDismissed] = useState(false);
  const remoteFilesNotice =
    remoteFiles.status === "inactive" && !remoteNoticeDismissed ? (
      <RemoteFilesCard
        reason={remoteFiles.reason}
        onDismiss={() => setRemoteNoticeDismissed(true)}
      />
    ) : undefined;
  /**
   * The plan: one notice above everything, most pressing first -- the
   * organization made the Studio read-only (a failed payment), a save or a
   * publish Val Build refuses, an upload it refuses, a Hosted month running
   * out -- and a compact status (a trial's days, Free's changes) in the top
   * bar. Each with the next step beside it. See `planLimits/planNotices.ts`.
   */
  const project = useValConfig()?.project;
  // Counted only while the one notice that says how many changes are waiting
  // can be showing: the count moves with every field write.
  const changesWaiting = useChangesToReview(
    noticeCountsChanges(studioAccess.access, studioAccess.refusal),
  );
  const plan = usePlanNotice(studioAccess, {
    project: project?.split("/")[1] || null,
    changesWaiting,
  });
  /*
   * A refused save, publish or upload reports an error. One whose words are
   * Val Build's refusal (they name its Billing) asks `/access` again, so the
   * notice that explains it appears. See `useRefusalToastRefresh`.
   */
  const { globalTransientErrors } = useGlobalTransientErrors();
  useRefusalToastRefresh(globalTransientErrors, studioAccess);
  const editorNotices = [
    plan.notice === null ? null : (
      <PlanNoticeCard
        key={`plan-${plan.notice.id}`}
        notice={plan.notice}
        onDismiss={() => {
          if (plan.notice !== null) plan.dismiss(plan.notice);
        }}
      />
    ),
    remoteFilesNotice === undefined ? null : (
      <div key="remote-files">{remoteFilesNotice}</div>
    ),
  ].filter((notice) => notice !== null);
  const editorNotice =
    editorNotices.length === 0 ? undefined : (
      <div className="flex flex-col gap-3">{editorNotices}</div>
    );
  const planStatusValue = plan.status;
  const planStatus =
    planStatusValue === null
      ? undefined
      : (placement: "top-bar" | "column") => (
          <PlanStatusBar status={planStatusValue} placement={placement} />
        );
  /**
   * Whether Val Build serves the site, which is what lets it see the site's
   * requests: Logs, in the account panel, is offered on Hosted only, since on
   * any other plan it could only ever say there is nothing to see. In dev
   * too: a developer working locally on a hosted project is the person most
   * likely to want to know what the live site is doing.
   */
  const hosted = studioAccess.access?.limits?.plan === "hosted";
  /** The account panel's Logs: the whole page in the preview's place. */
  const [logsOpen, setLogsOpen] = useState(false);
  const openLogs = useCallback(() => setLogsOpen(true), []);
  const remoteFilesStatusNotice =
    remoteFiles.status === "inactive" && remoteNoticeDismissed ? (
      <UploadsOffChip onClick={() => setRemoteNoticeDismissed(false)} />
    ) : undefined;

  /**
   * The view state, from the URL and back into it.
   *
   * Read once on mount — that is what a link restores — and written back as it
   * changes, so the address bar is always a link to what is on screen.
   */
  const urlState = useShellUrlState();
  // The project's languages, for the locale filter in the chrome. Empty for a
  // project that has not declared any, which hides the filter entirely.
  //
  // From the context, same as every field: the read is `ValProvider`'s, so the
  // shell is one more consumer rather than the owner. See
  // `ProjectLocalesProvider`.
  const projectLocales = useProjectLocales();
  // Owned here rather than in the shell: the filter has to reach the FIELDS,
  // which the shell renders through a slot and does not own. See
  // `LocaleFilterProvider`.
  const [locale, setLocale] = useState<string | null>(urlState.initial.locale);
  const [viewState, setViewState] = useState<
    Omit<ShellUrlState, "canvasRoute" | "locale">
  >(() => ({
    panel: urlState.initial.panel,
    canvasOpen: urlState.initial.canvasOpen,
    canvasView: urlState.initial.canvasView,
    canvasTransform: urlState.initial.canvasTransform,
  }));
  const { isPublishing } = usePublishSummary();
  const { state: deployState } = useStudioDeployState();
  const studioIsDeployer = useStudioIsDeployer();
  const handoff = useSiteHandoffState();
  /**
   * Whether the fields can be trusted yet.
   *
   * Latched once — see `useInitialPatchesApplied`: on the first paint a field
   * may be showing published content while the pending change to it is still on
   * its way, and an editor typing over that "fixes" something that was never
   * wrong.
   */
  const pendingChangesLoaded = useInitialPatchesApplied();
  // Changes left behind by a renamed or deleted file: told, with Discard.
  useChangesWithoutModuleNotice();
  const portalContainer = useValPortal();
  /*
   * The branch history is listed under, which decides whether History is
   * offered at all: the proposal's in a proposal, else the site's (see
   * `useHistoryBranch`). Null only for a deployment with no history.
   */
  const shellHistoryBranch = useHistoryBranch();
  // Only read when the wait has already gone on too long — see
  // `PendingChangesGate`.
  const pendingChangesProgress = usePendingChangesProgress();
  const pendingChangesError = usePatchFetchError();

  /**
   * Back and forward, for the canvas.
   *
   * Opening or closing the canvas pushes a history entry — see
   * `useWriteShellUrlState` — so the button has to actually take you there. The
   * URL is re-parsed on `popstate` and handed to the shell as a state to adopt;
   * `epoch` is what marks it as a command rather than as the URL becoming a
   * controlled prop, which would fight every move the user makes.
   */
  const [restoreViewState, setRestoreViewState] = useState<{
    epoch: number;
    panel: ShellUrlState["panel"];
    canvasOpen: boolean;
    canvasView: ShellUrlState["canvasView"];
  }>();
  useEffect(() => {
    const listener = () => {
      const state = parseShellUrlState(window.location.search);
      setRestoreViewState((previous) => ({
        epoch: (previous?.epoch ?? 0) + 1,
        panel: state.panel,
        canvasOpen: state.canvasOpen,
        canvasView: state.canvasView,
      }));
      // Adopted directly rather than through `restoreViewState`: the locale is
      // owned here, not by the shell. Without this, going back to an entry with
      // a different `?locale=` left the filter on the language it had been
      // moved to — and the next URL write put that language back into the
      // address bar, so the entry could not be reached at all.
      setLocale(state.locale);
    };
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);

  /**
   * Open the assistant from outside the shell.
   *
   * Through the same `restoreViewState` command channel `popstate` uses,
   * because it is the only way in: the shell owns which panel is open, and a
   * mention on a field — or on the canvas — has to be able to say "the
   * assistant, now" without becoming a controlled prop that fights every panel
   * the user opens themselves.
   *
   * The canvas half of the command is carried through unchanged, from a ref
   * rather than from `viewState` directly: this is registered once, and
   * rebuilding it whenever the canvas moves would re-register on every pan.
   * Without it, mentioning a field would shut the canvas the field is on.
   */
  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;
  const openAIPanel = useCallback(() => {
    setRestoreViewState((previous) => ({
      epoch: (previous?.epoch ?? 0) + 1,
      panel: "ai",
      canvasOpen: viewStateRef.current.canvasOpen,
      canvasView: viewStateRef.current.canvasView,
    }));
  }, []);
  useEffect(() => {
    if (!isAIChatEnabled) return;
    setOpenAIChatImpl(openAIPanel);
    return () => setOpenAIChatImpl(null);
  }, [isAIChatEnabled, setOpenAIChatImpl, openAIPanel]);

  /**
   * The language being shown, or null for all of them — one the project has,
   * or none. The same normalising `LocaleFilterProvider` does, for the reads
   * here that happen outside it.
   */
  const activeLocale =
    locale !== null && projectLocales.includes(locale) ? locale : null;
  // Down here rather than beside `searchQuery`: a hit in another language is
  // left out, so the search needs the language. See `useContentSearch`.
  const contentSearch = useContentSearch(
    searchQuery,
    activeLocale,
    projectLocales,
    navigation.currentSourcePath || null,
  );
  const unfilteredData: ShellData =
    state.status === "success" ? state.data : EMPTY_SHELL_DATA;
  /**
   * The shell's data, with the pages and modules the picked language hides
   * taken out.
   *
   * Here, before anything reads `pages`, so the Pages tree, the canvas's route
   * bar and the route the canvas falls back to all list the same pages — the
   * three of them disagreeing is how an editor working in Norwegian ends up on
   * an English page they never chose. See `pagesInLocale`.
   */
  const data: ShellData = useMemo(() => {
    const location = navigation.currentSourcePath || null;
    const pages = pagesInLocale(unfilteredData.pages, activeLocale, location);
    // A data module is in a language as a whole only where its root has a
    // locale field; everything finer is filtered inside it, row by row.
    const modules =
      activeLocale === null
        ? unfilteredData.data
        : unfilteredData.data.filter((module) =>
            isListedUnder(
              activeLocale,
              module.locale,
              location,
              module.moduleFilePath,
            ),
          );
    return pages === unfilteredData.pages &&
      modules.length === unfilteredData.data.length
      ? unfilteredData
      : { ...unfilteredData, pages, data: modules };
  }, [unfilteredData, activeLocale, navigation.currentSourcePath]);

  /*
   * The project's sketchpads: the top bar's button, "Sketch changes" on a
   * page, the workspace while one is open, and the state the assistant's
   * tools share with them. See `sketchpad/useStudioSketchpads.tsx`.
   */
  /** Bumped when the sketch asks for its page to be looked at. */
  const [revealPreview, setRevealPreview] = useState(0);
  const showRouteRef = useRef<((route: string) => void) | null>(null);
  const sketchpads = useStudioSketchpads({
    openAssistant: isAIChatEnabled ? openAIPanel : null,
    pages: data.pages,
    pageTypes: data.newPage?.routes.map((route) => route.patternString),
    currentProfileId: useCurrentProfileId(),
    // The page the sketch is about, in the Studio's one preview -- as
    // picking it in Pages would (`onCanvasRouteChange`, below). Pressed in
    // the sketch, it is also a request to look at it: on a phone, the
    // preview pane comes to the front (`ShellProps.revealPreview`).
    onShowRoute: (route, how) => {
      showRouteRef.current?.(route);
      if (how.pressed) setRevealPreview((count) => count + 1);
    },
  });
  const otherPublishJobs = useOtherPublishJobs();
  const servingBuild = useServingBuild();
  const publishIndicatorState = usePublishIndicator({
    own: deployState,
    builder:
      handoff.state?.kind === "running"
        ? {
            step: handoff.state.step,
            percent: handoff.state.percent ?? null,
          }
        : null,
    jobs: otherPublishJobs,
    deployments: data.deployments,
    studioIsDeployer,
    servingBuild,
  });

  /**
   * The route, as a selection id.
   *
   * Ids are the thing a row opens, so most of the time this is the route
   * itself. It is not always equal, though: navigating to a field inside a
   * module gives a path that extends the row's id, so the longest id that the
   * route starts with is the row we are on.
   */
  const selectionId = useMemo(
    () => resolveSelectionId(data, navigation.currentSourcePath),
    [data, navigation.currentSourcePath],
  );

  // The selection itself, for the things that need more than its id: the
  // canvas needs the URL the page is on.
  const selection = useMemo(
    () => (selectionId === null ? null : findShellSelection(data, selectionId)),
    [data, selectionId],
  );

  // The router is the single source of truth for what is open, so a selection
  // is a navigation rather than a state change: a reload lands where you were.
  const onSelectionChange = useCallback(
    (selection: ShellSelection) => {
      navigation.navigate(selection.sourcePath as SourcePath);
    },
    [navigation],
  );

  /**
   * The field the canvas points at.
   *
   * The route's focus when it has one, and the route itself otherwise. The two
   * differ exactly when a field was opened in context: the editor is on the
   * page and this is the field inside it, which is what the outline on the page
   * and the mark in the fields list follow — so they stay on the field being
   * edited rather than jumping to the whole page.
   */
  const focusedPath: SourcePath | null =
    navigation.focusedSourcePath ??
    ((navigation.currentSourcePath as SourcePath | "") || null);

  /**
   * Coming back to the module editor lands on the field you were editing.
   *
   * The fields view and the module editor are two ways of looking at the same
   * field, so switching between them should not lose your place — and the scroll
   * the navigation did happened when the field was opened, which for a switch is
   * long past. Also covers a cold load on a link that named a field, where the
   * module's own content arrives after the route does.
   */
  useEffect(() => {
    if (viewState.canvasView !== "normal") return;
    const focused = navigation.focusedSourcePath;
    if (!focused) return;
    scrollToStudioPath(focused);
  }, [viewState.canvasView, navigation.focusedSourcePath]);

  /**
   * The editor for what the route points at.
   *
   * The *route*, not the selection's own path. A selection is a row in the
   * navigation, and a row is a whole module; the route can be deeper —
   * `?p="image"` inside it, which is what a deep link, a search result, a
   * validation error and a pick on the canvas all produce. Rendering the row's
   * path instead opened the module every time and quietly ignored the rest of
   * the route, so every one of those landed on the right module and the wrong
   * place in it.
   */
  const renderEditor = useCallback(
    (selection: ShellSelection) => (
      <Module
        path={
          (navigation.currentSourcePath || selection.sourcePath) as SourcePath
        }
        showModuleGalleryChild={null}
      />
    ),
    [navigation.currentSourcePath],
  );

  /**
   * The external pages dialog.
   *
   * Only called while it is open - `Shell` owns that state - so the reference
   * index it builds over the whole project does not exist until someone asks
   * for it. Absent when the project has no external router, and then the Pages
   * panel has no button for it either.
   *
   * Not a `useCallback`, for the same reason `renderHistory` is not one: the
   * whole thing is absent in the case that matters, and a hook cannot be.
   */
  const renderExternalPages =
    data.externalModuleFilePath === undefined
      ? undefined
      : ({
          close,
          onSelectExternalPage,
          breakpoint,
        }: {
          close: () => void;
          onSelectExternalPage: (page: ShellExternalPage) => void;
          breakpoint: ShellBreakpoint;
        }) => (
          <ConnectedExternalPages
            pages={data.externalPages}
            moduleFilePath={data.externalModuleFilePath}
            // Empty means "none yet" only once the record has arrived. Opened
            // during the fetch it said the project had no external pages,
            // which is the one answer the dialog must not guess at.
            isLoading={data.externalPagesLoading}
            schemes={data.externalSchemes}
            breakpoint={breakpoint}
            portalContainer={portalContainer}
            onClose={close}
            onSelectExternalPage={onSelectExternalPage}
          />
        );

  /**
   * The route the canvas opens on.
   *
   * A page selection is a router entry, and a route pointing anywhere inside one
   * resolves back to that entry — see `resolveSelectionId` — so "on a route, or
   * somewhere under one" is exactly a page selection, and there the canvas opens
   * on that page.
   *
   * Everywhere else it opens on the root: a data module, a gallery, the compare
   * view, the errors view, nothing selected at all. This used to remember the
   * last page instead, which made sense while the canvas stayed open across a
   * non-page selection — but it does not any more (see `Shell`), so what
   * remembering produced was a canvas opening on a page you had left, from a
   * screen with no relationship to it.
   */
  /** The page the editor is on, or null when it is not on one. */
  const selectedPageRoute =
    selection?.kind === "page" ? selection.urlPath : null;

  /**
   * A route typed into the canvas's address bar.
   *
   * Kept apart from the selection because the two are allowed to disagree: the
   * canvas can be pointed at a route that has no content module at all — a
   * page not built yet, a route Val does not track — while the editor stays on
   * whatever is selected. Cleared whenever the selection moves, so picking a
   * page in the navigation takes the canvas there too, which is what picking a
   * page means.
   */
  const [typedRoute, setTypedRoute] = useState<string | null>(
    urlState.initial.canvasRoute,
  );
  // Cleared when the selection moves, but not on the first render: a link that
  // named a route meant it, and the selection it arrives with is the one the
  // route was saved beside.
  const isFirstSelection = useRef(true);
  useEffect(() => {
    if (isFirstSelection.current) {
      isFirstSelection.current = false;
      return;
    }
    setTypedRoute(null);
  }, [selectedPageRoute]);

  /**
   * Pick a language, and leave anything that is in another one.
   *
   * Picking Norsk while on an English page would otherwise leave the editor on
   * the one page the filter exists to hide. Where they go is
   * `relocateForLocale`'s answer: the same entry in Norsk where Val knows it
   * for certain, else the nearest parent that is not English, else the
   * Studio's start with nothing selected. Not a page: even `/` can be English.
   *
   * Only here, on a pick. A link or a reference that OPENS something English
   * while Norsk is picked is the editor asking for exactly that, and it stays
   * open — see `isAtLocation`.
   *
   * A navigation, not a replace: the entry before it still has the old
   * language in its URL, so Back undoes both at once.
   *
   * Below `typedRoute`, which it clears when that route is in another
   * language.
   */
  const valSystem = useValSystem();
  const changeLocale = useCallback(
    (next: string | null) => {
      setLocale(next);
      // A route typed into the canvas bar is a location too. One in another
      // language goes, and the canvas falls back to a route the filter lists.
      const typedPage =
        typedRoute === null || next === null
          ? undefined
          : findPageByUrl(unfilteredData.pages, typedRoute);
      if (!isListedUnder(next, typedPage?.locale, null, undefined)) {
        setTypedRoute(null);
      }
      const path = navigation.currentSourcePath;
      if (next === null || !projectLocales.includes(next) || !path) {
        return;
      }
      const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(path);
      const schema = valSystem?.system.schemaStore.get(moduleFilePath);
      const source = valSystem?.system.sourceStore.moduleSource(moduleFilePath);
      if (schema === undefined || source === undefined) {
        return;
      }
      const relocation = relocateForLocale(
        path,
        next,
        schema,
        source,
        projectLocales,
      );
      if (relocation.type === "path") {
        navigation.navigate(relocation.path);
      } else if (relocation.type === "home") {
        navigation.navigate(VAL_HOME_ROUTE);
      }
    },
    [navigation, projectLocales, valSystem, typedRoute, unfilteredData.pages],
  );

  /** The routes Val resolves, for the address bar's suggestions. */
  /**
   * Every route Val resolves, and the module behind it.
   *
   * One walk for both, because the address bar needs both answers about the same
   * row: which routes to offer, and — when one is picked — what to open in the
   * editor.
   */
  const routeSourcePaths = useMemo(() => {
    const byRoute = new Map<string, SourcePath>();
    const walk = (pages: ShellData["pages"]) => {
      for (const page of pages) {
        if (page.sourcePath !== undefined) {
          // First wins: two rows can resolve to the same URL, and the shallower
          // one is the page rather than a nested re-statement of it.
          if (!byRoute.has(page.urlPath)) {
            byRoute.set(page.urlPath, page.sourcePath as SourcePath);
          }
        }
        walk(page.children ?? []);
      }
    };
    walk(data.pages);
    return byRoute;
  }, [data.pages]);

  /**
   * Point the canvas somewhere, and follow it when Val knows the route.
   *
   * The editor used to stay where it was: picking `/blogs/blog-7` in the address
   * bar moved the frame and left `p` on whichever page was open, so the fields
   * beside the canvas were a different page's — which reads as the bar having
   * picked the wrong route rather than as the two having come apart.
   *
   * Only for a route Val resolves. Typing a path with no content module behind
   * it is a deliberate use of the bar — looking at a page that does not exist
   * yet — and there is nothing to open for it.
   */
  const onCanvasRouteChange = useCallback(
    (route: string) => {
      setTypedRoute(route);
      const sourcePath = routeSourcePaths.get(route);
      if (sourcePath !== undefined) {
        navigation.navigate(sourcePath);
      }
    },
    [routeSourcePaths, navigation],
  );
  showRouteRef.current = onCanvasRouteChange;

  /**
   * The page went somewhere by itself: a link followed on it, or a redirect.
   *
   * The canvas is pointed there, so the address bar says where the page
   * really is and a reload reloads that -- without the frame loading it a
   * second time (`CanvasFrame`'s `onAddress`).
   *
   * The editor goes along when it was on a page, as picking the route in
   * the address bar takes it: otherwise the fields beside the page are
   * another page's. Not after a redirect, which nobody chose -- a site that
   * sends `/` on to `/en` must not take the editor off `/` every time it is
   * opened -- and not from a data module or the media panel, which were
   * open on their own account, with the page beside them only as context.
   */
  const onCanvasRouteFollowed = useCallback(
    (route: string, how: { redirected: boolean }) => {
      setTypedRoute(route);
      if (how.redirected || selectedPageRoute === null) return;
      const sourcePath = routeSourcePaths.get(route);
      if (sourcePath !== undefined) {
        navigation.navigate(sourcePath);
      }
    },
    [routeSourcePaths, navigation, selectedPageRoute],
  );

  /**
   * The routes the address bar offers, in URL order.
   *
   * From the map above, so they are deduplicated by construction. A duplicate is
   * not merely untidy: the bar keys its options by route, so two options with
   * the same key make React reuse one of them for the other's handler, and
   * picking a route can commit its neighbour.
   *
   * Sorted because the map is in tree order, which puts `/blogs/blog1` and
   * `/blogs/blog-2` in whatever order the router happened to enumerate them. A
   * list you are scanning for a URL should be in URL order.
   */
  const canvasRoutes = useMemo(
    () =>
      Array.from(routeSourcePaths.keys()).sort((a, b) => a.localeCompare(b)),
    [routeSourcePaths],
  );

  /**
   * Where the canvas points when the editor is not on a page.
   *
   * Compare, Errors, a data module, the media panel — none of them names a page,
   * and the canvas still has to point somewhere. The root is the honest default:
   * it is the page every site has and the one an editor recognises.
   *
   * Unless the project does not TRACK the root, which is common enough — a site
   * whose home page is static, or one whose content starts at `/blog`. Loading
   * `/` then puts a page Val knows nothing about on the canvas: no fields,
   * nothing selectable, which reads as the canvas being broken rather than as
   * the page not being Val's. The first route it does track is a page the editor
   * can actually work on, and the route bar above it lists the rest to pick
   * from.
   */
  const fallbackRoute = useMemo(
    () => canvasFallbackRoute(canvasRoutes),
    [canvasRoutes],
  );

  /** The page the canvas is showing. Never null — see `fallbackRoute`. */
  const selectedRoute = selectedPageRoute ?? fallbackRoute;
  const canvasUrl = typedRoute ?? selectedRoute;

  /**
   * The URL, kept in step with the view.
   *
   * The typed route is only recorded when it differs from the selected page's
   * own: otherwise every link would carry a route that says nothing the route
   * it is already on does not.
   */
  useWriteShellUrlState(
    urlState.write,
    useMemo(
      (): ShellUrlState => ({
        ...viewState,
        locale,
        canvasRoute:
          typedRoute !== null && typedRoute !== selectedRoute
            ? typedRoute
            : null,
      }),
      [viewState, locale, typedRoute, selectedRoute],
    ),
  );

  /**
   * What the page says is on it.
   *
   * Held here rather than in the frame because it is what makes the canvas part
   * of the editor: a click on the page has to become a navigation, and the
   * column beside it has to list the same things.
   */
  /**
   * The reported paths, deduplicated and in the order they appear on the page.
   *
   * Reading order, because that is the order someone works down the page in.
   * Deduplicated because one path can be on several elements — a value used
   * twice is tagged twice — and the same field twice in a list is noise.
   *
   * The paths are what is held, not the elements, and the list it already
   * is when the page reports the same ones: the page reports again after
   * every edit it shows, with each element's new place on it, and nothing
   * here reads the places. Held as elements, every edit rendered the whole
   * Studio a second time, for a list that said what it had said.
   */
  const [canvasPaths, setCanvasPaths] = useState<SourcePath[]>([]);
  const setCanvasElements = useCallback((elements: ValCanvasElement[]) => {
    const seen = new Set<string>();
    const ordered: SourcePath[] = [];
    for (const element of elements) {
      for (const path of element.paths) {
        if (seen.has(path)) continue;
        seen.add(path);
        ordered.push(path);
      }
    }
    setCanvasPaths((current) =>
      sameItems(current, ordered) ? current : ordered,
    );
  }, []);

  /**
   * Open the page in a new tab, with preview mode on.
   *
   * Through the enable endpoint rather than straight to the page, so the tab
   * shows the unpublished work rather than what is live — which is the only
   * reason to open a preview rather than the site. The endpoint sets the
   * cookies and redirects, so the new tab lands on the page already in preview.
   */
  const previewHref = useMemo(() => {
    const target = new URL(canvasUrl, window.location.origin).toString();
    return `/api/val/enable?redirect_to=${encodeURIComponent(target)}`;
  }, [canvasUrl]);
  const openPreviewTab = useCallback(() => {
    window.open(previewHref, "_blank", "noopener,noreferrer");
  }, [previewHref]);

  /**
   * A thumbnail URL for a file in a gallery.
   *
   * The same resolution the media picker uses, which is the part that has to be
   * shared: a just-uploaded file is only readable through `/api/val/files` with
   * its patch id, and a published one is served straight from `/public`. Doing
   * it a second way here is how a freshly uploaded image comes to render as a
   * broken one.
   */
  const filePatchIds = useFilePatchIds();
  const getMediaFileUrl = useCallback(
    (ref: string) => refToUrl(ref, filePatchIds),
    [filePatchIds],
  );

  /**
   * Upload into the gallery the navigation picked.
   *
   * Opens it, then asks it to open its file dialog. The panel knows which
   * gallery you meant; only `ModuleGallery` knows how to upload into one — the
   * ref from the file's hash and the gallery's directory, local or remote, the
   * metadata entry and the file op as one patch — so the upload stays there
   * rather than existing twice. See `UploadRequest`.
   */
  /**
   * Create a page, and open it.
   *
   * The same write the classic nav menu does — one `add` op at the new URL key,
   * with a value shaped by the router's item schema — so the two entry points
   * cannot come to disagree about what an empty page is. See `useAddPage`.
   */
  const addPage = useAddPage();
  /**
   * "Do it for me" for a step that asks for a new page: the New page form's
   * own call, with the key the step names.
   */
  const addPageForTour = useCallback(
    (path: SourcePath) => {
      const [moduleFilePath, modulePath] =
        Internal.splitModuleFilePathAndModulePath(path);
      const [key] = Internal.createPatchPath(modulePath);
      if (key !== undefined) addPage(moduleFilePath, key);
    },
    [addPage],
  );
  /**
   * Copy a page to another URL, and open the copy.
   *
   * The router module IS the record, so the two URLs are the two keys and the
   * copy is one `copy` op - see `useDuplicateRecordEntry`, which the page's own
   * toolbar goes through as well.
   */
  const duplicatePage = useDuplicatePage();
  /**
   * Change a page's URL, and open it there.
   *
   * More than a rename of a key: everything pointing at the old URL has to be
   * rewritten in the same breath, which is what `useRenamePage` is for - and
   * what makes it worth a hook of its own rather than a second call to
   * `useRenameRecordEntry` here.
   */
  const renamePage = useRenamePage();

  const requestUpload = useRequestUpload();
  const uploadInto = useCallback(
    (gallery: ShellMediaGallery) => {
      // The same boundary cast `renderEditor` makes: the shell's own types are
      // plain strings so the layout can be built without the providers, and the
      // brand is put back on at the edge.
      const moduleFilePath = gallery.moduleFilePath as ModuleFilePath;
      navigation.navigate(moduleFilePath);
      requestUpload(moduleFilePath);
    },
    [navigation, requestUpload],
  );

  /**
   * Open one field, from the page or from the list beside it.
   *
   * The editor opens at the nearest sensible ancestor of the field rather than
   * at the field itself, and the field is scrolled to inside it. Opening the
   * exact path put one field on screen and nothing else — pick a page's title
   * on the canvas and the whole rest of the page vanished from the editor,
   * which is the opposite of what picking something is for.
   *
   * `getNavPath` is the same resolution the rest of the studio's navigation
   * uses, so a canvas pick lands where a search hit or a validation error on
   * the same field would. The field itself travels as the route's focus, which
   * is what keeps it outlined on the page and marked in the fields list — so
   * switching between the two canvas views stays on the field being edited.
   */
  const getNavPath = useGetNavPath();
  const openPath = useCallback(
    (path: SourcePath) => {
      const navPath = (getNavPath(path) ?? path) as SourcePath;
      navigation.navigate(navPath, { scrollToPath: path });
    },
    [navigation, getNavPath],
  );
  openPathForTour.current = openPath;

  /**
   * A pick on the page opens the field it belongs to, or says why it cannot.
   *
   * An element can carry more than one path — a heading built from two fields
   * is one element with two paths — and nothing says which was meant, so the
   * first is opened. The overlay makes the same choice.
   *
   * ## Why this returns something
   *
   * A pick is one act with two halves in two owners: the shell opens the field,
   * because it owns navigation, and the canvas goes to the fields column,
   * because where to LOOK is its business. They used to run one after the other
   * unconditionally, so a pick that could not be opened still moved the whole
   * workspace — on a phone, off the page and onto a fields column that did not
   * contain the field, because the field had not been openable in the first
   * place. That is the state that reads as the studio having broken.
   *
   * So the first half reports whether it happened, and the second half only
   * runs if it did. A pick either lands completely or changes nothing and says
   * why.
   */
  const resolveNavPath = useResolveNavPath();
  const reportError = useReportError();

  /**
   * Which document of the page the canvas holds, beyond its own reloads.
   *
   * The canvas is the one preview in every mode -- the content editor, code
   * mode, the Sketchpad -- so it is what has to follow the code: when the
   * server serves another build, whoever built it, the page in the frame is
   * the old build's document until it is loaded again. Content needs nothing
   * here: the frame relays every edit as it is made.
   */
  const buildEpoch = useBuildEpoch();
  /**
   * In a proposal, the proposal's client code shown on the page in seconds
   * after each change, before a build: see `useCodeModeQuickPreview`. The
   * canvas opens the page as the quick preview while one is shown.
   */
  const [canvasLive, setCanvasLive] = useState(false);
  const quickPreview = useCodeModeQuickPreview({
    // The Components view's previews are pages of the site too, and follow
    // the quick preview as the canvas does: see `componentsCode.ts`
    pageLive: canvasLive || navigation.isComponentsView,
    buildEpoch,
  });
  const quickId = quickPreview.quickId;
  const setQuickStorer = quickPreview.setStorer;
  const onQuickDocument = quickPreview.onDocument;
  /*
   * In the Components view there is no canvas page to store a quick
   * preview's files, so the Studio stores them itself: same origin, same
   * worker (`storeQuickPreviewHere`).
   */
  useEffect(() => {
    if (!navigation.isComponentsView) return;
    setQuickStorer(storeQuickPreviewHere);
    return () => setQuickStorer(null);
  }, [navigation.isComponentsView, setQuickStorer]);
  /** Code mode's status asked for the page again. */
  const [codeReloads, setCodeReloads] = useState(0);

  /**
   * The Assistant's Select: picking on the page for the assistant, once, and
   * what was picked, which goes with the next message. See `AssistantPage`.
   */
  const [assistantSelecting, setAssistantSelecting] = useState(false);
  const [pointedAt, setPointedAt] = useState<PickedElement | null>(null);
  /**
   * How it picks: any element in code mode, outlined in the proposal's
   * colour, and fields otherwise. Set once code mode is known, below.
   */
  const [assistantPick, setAssistantPick] = useState<{
    codeMode: boolean;
    color?: string;
  }>({ codeMode: false });
  /** The page in the frame, for the assistant's `read_page`. */
  const pageReader = useRef<PageReader | null>(null);
  const pageCamera = useRef<PageCamera | null>(null);
  const pageLogReader = useRef<PageLogReader | null>(null);
  const pageInteractor = useRef<PageInteractor | null>(null);
  const assistantPage = useMemo(
    (): AssistantPage => ({
      codeMode: assistantPick.codeMode,
      selecting: assistantSelecting,
      setSelecting: setAssistantSelecting,
      pointedAt,
      setPointedAt,
      readPage: () => pageReader.current,
      screenshotPage: () => pageCamera.current,
      readPageLog: () => pageLogReader.current,
      interactPage: () => pageInteractor.current,
    }),
    [assistantPick.codeMode, assistantSelecting, pointedAt],
  );
  const documentKey = `${buildEpoch}:${codeReloads}`;

  /**
   * What Content's Select does with a pick. In its "Select & edit" mode a
   * pick of a text puts the caret in it where the page shows it, and only
   * what cannot be typed there opens in the column. See
   * `useCanvasInlineEdit`.
   */
  const [selectMode, setSelectMode] = useSelectModePreference();
  const inlineEditEnabled = selectMode === "edit" && pendingChangesLoaded;
  const inlineEdit = useCanvasInlineEdit({ enabled: inlineEditEnabled });
  const componentsCode = useMemo<ComponentsCode>(
    () => ({
      quickId,
      documentKey,
      onDocument: onQuickDocument,
      selection: canvasSelectionColors,
      select: { mode: selectMode, onModeChange: setSelectMode },
      inlineEdit,
    }),
    [
      quickId,
      documentKey,
      onQuickDocument,
      canvasSelectionColors,
      selectMode,
      setSelectMode,
      inlineEdit,
    ],
  );
  /*
   * What the page is told of its texts ahead of a click: so that a click
   * on one starts the edit in the click, and an emptied one stays
   * pointable. See `canvasTextFields.ts`.
   */
  const textFields = useCanvasTextFields(canvasPaths, inlineEditEnabled);
  const offerInlineEdit = inlineEdit.offer;
  const inlineEditRequest = inlineEdit.request;
  const inlineEditingPath = inlineEdit.editingPath;
  const inlineEditApplied = inlineEdit.applied;
  const inlineEditMarked = inlineEdit.marked;
  const onInlineEditSelection = inlineEdit.onSelection;
  /**
   * Where the text being typed in is, and how to get back to it: the
   * frame's to say (`CanvasFrame`'s `onInlineEditPlace`), and the floating
   * controls' to ask. In a ref, behind two functions that never change, so
   * the controls are not rebuilt every time the frame hands it over.
   */
  const inlineEditPlace = useRef<InlineEditPlace | null>(null);
  const onInlineEditPlace = useCallback((place: InlineEditPlace | null) => {
    inlineEditPlace.current = place;
  }, []);
  const locateInlineEdit = useCallback(
    () => inlineEditPlace.current?.locate() ?? null,
    [],
  );
  const refocusInlineEdit = useCallback(() => {
    inlineEditPlace.current?.focus();
  }, []);
  const onInlineEditStarted = inlineEdit.onStarted;
  const onInlineEdit = inlineEdit.onEdit;
  const onInlineEditEnded = inlineEdit.onEnded;
  const takeUnavailableInlineEdit = inlineEdit.onUnavailable;
  const openPickedPath = useCallback(
    (paths: SourcePath[]): boolean => {
      const path = paths[0];
      if (path === undefined) {
        // The page tags an element with at least one path, so an empty list
        // means the two sides disagree about the attribute's format — a version
        // skew between `@valbuild/next` and the studio, most likely.
        reportError(
          "That element on the page has no content behind it",
          "The page reported a selection with no source path. Check that @valbuild/next and @valbuild/ui are on the same version.",
        );
        return false;
      }
      const resolution = resolveNavPath(path);
      if (resolution.status === "resolved") {
        // No assertion: what it resolves to is a module as often as a path
        // inside one — a field whose nearest nav stop is the module root gives
        // the former — and `navigate` takes either. Narrowing it to a
        // `SourcePath` here would be claiming something this does not know.
        navigation.navigate(resolution.path, { scrollToPath: path });
        return true;
      }
      reportError(...describeUnopenablePick(resolution, path));
      return false;
    },
    [navigation, resolveNavPath, reportError],
  );

  /*
   * Edits made on the page itself: `ValComponentEditor` asks, this writes.
   * A section that was just added is opened as a picked field is, with the
   * cursor in it (see `onComponentEdit` on the frame below).
   */
  const { onComponentEdit, dialog: componentEditDialog } =
    useCanvasComponentEdits();

  /**
   * Open a value in the Components view, at its component and that use: from
   * the controls over a component in the canvas, and from the icon beside a
   * linked object's fields. Read on demand, as a click handler should.
   */
  const openInComponents = useCallback(
    (path: SourcePath) => {
      const use =
        valSystem === null
          ? null
          : componentUseAt(
              collectComponents(
                valSystem.system.schemaStore.all(),
                valSystem.system.sourceStore.allSources(),
              ),
              path,
            );
      navigation.navigate(VAL_COMPONENTS_ROUTE);
      updateComponentsUrlState({
        mode: "components",
        page: null,
        block: null,
        component: use?.component.id ?? null,
        instance: use?.instance ?? 0,
        example: null,
        layout: "one",
      });
    },
    [valSystem, navigation],
  );
  /**
   * The running site, in a frame.
   *
   * The site itself rather than a reconstruction of it: the studio is served
   * from the same origin as the app, so the frame renders the real route with
   * the real components — which is the only version of the page worth looking
   * at. `CanvasFrame` owns the rest: preview mode, and the message protocol
   * that lets a page in a different document be part of the editor.
   */
  const renderCanvas = useMemo(() => {
    return ({
      width,
      height,
      setDevice,
      reloadKey,
      isPicking,
      onRefreshingChange,
      onPinch,
      onZoom,
      onPicked,
      enableKey,
      onStatusChange,
      onCodeChanged,
      onAddress,
      onPickingStopped,
    }: Parameters<NonNullable<PageWorkspaceProps["renderCanvas"]>>[0]) => (
      <CanvasFrame
        url={canvasUrl}
        quickPreviewId={quickId}
        onQuickPreviewStorer={setQuickStorer}
        onDocument={onQuickDocument}
        width={width}
        height={height}
        reloadKey={reloadKey}
        documentKey={documentKey}
        isPicking={isPicking}
        /*
         * The project's accent, for the outlines drawn on the page itself.
         *
         * Read off `themeStyle` rather than recomputed: those are the very
         * custom properties the rest of the studio resolves its outlines from,
         * so the page and the chrome cannot end up a shade apart. Undefined
         * when the project has no accent, which leaves Val's green.
         */
        selectionColors={canvasSelectionColors}
        /*
         * The field being edited is the one the route points at, so the outline
         * on the page follows the editor without a second source of truth for
         * "what is selected".
         *
         * Only while SELECTING, though. Turning select mode off drops the
         * resting outlines on every editable node, and the one on the selected
         * field used to stay behind — a single box floating on a page that is
         * otherwise back to being a page. Leaving the mode means leaving all of
         * it.
         *
         * And not while a field is being typed in on the page (Select & edit):
         * the page outlines that one itself, and the column may have
         * another open.
         */
        highlightedPath={
          tourPagePath ??
          (isPicking && inlineEditingPath === null ? focusedPath : null)
        }
        onElements={setCanvasElements}
        /*
         * Two things happen on a pick, and they belong to different owners.
         * The shell opens the field, because it owns navigation; the canvas is
         * told one happened, because where to LOOK afterwards is its business —
         * the fields column, and on a phone the pane that holds it.
         *
         * In that order, and the second only if the first worked. See
         * `openPickedPath`: a workspace moved for a field that never opened is
         * the broken-looking state this used to leave behind.
         */
        onPick={(paths) => {
          // Select & edit first: a text is edited where it is. What the page
          // cannot edit in place comes back as `onInlineEditUnavailable`,
          // and is opened as below.
          if (offerInlineEdit(paths)) return;
          if (!openPickedPath(paths)) return;
          onPicked(paths[0] ?? null);
        }}
        onPickingStopped={onPickingStopped}
        inlineEdit={inlineEditRequest}
        inlineEditApply={inlineEditApplied}
        inlineEditMarks={inlineEditMarked}
        onInlineEditSelection={onInlineEditSelection}
        onInlineEditPlace={onInlineEditPlace}
        onInlineEditStarted={onInlineEditStarted}
        textFields={textFields}
        onInlineEdit={onInlineEdit}
        onInlineEditEnded={onInlineEditEnded}
        onInlineEditUnavailable={(requestId, keys) => {
          // What a pick does, a round trip late: the page has no element
          // that shows one of the picked fields and nothing else. What was
          // typed on the page meanwhile is typed into the field it opens.
          const paths = takeUnavailableInlineEdit(requestId);
          if (paths === null || !openPickedPath(paths)) return;
          onPicked(paths[0] ?? null, { typed: keys });
        }}
        /*
         * The Assistant's Select: any element in code mode, a field
         * otherwise, once. `null` rather than absent while it is off, so a
         * page that was picking is told to stop.
         */
        elementPicking={
          assistantSelecting
            ? {
                active: true,
                modifier: "alt",
                keepPicked: false,
                fieldsOnly: !assistantPick.codeMode,
                ...(assistantPick.color !== undefined
                  ? { color: assistantPick.color }
                  : {}),
              }
            : null
        }
        onPickElement={(element) => {
          setPointedAt(element);
          setAssistantSelecting(false);
        }}
        onElementPickingStopped={() => setAssistantSelecting(false)}
        onPageReader={(reader) => {
          pageReader.current = reader;
        }}
        onPageCamera={(camera) => {
          pageCamera.current = camera;
        }}
        onPageLogReader={(reader) => {
          pageLogReader.current = reader;
        }}
        onPageInteractor={(interactor) => {
          pageInteractor.current = interactor;
        }}
        // The toolbar's device switch: `interact_page`'s `viewport`.
        {...(setDevice !== undefined ? { onDeviceChange: setDevice } : {})}
        onPinch={onPinch}
        onZoom={onZoom}
        /*
         * Preview mode, both ways. The button that turns it on is in the
         * notice above the canvas - outside the zoom, where a status bar has
         * to be - and the navigation that does it has to happen here, where
         * the frame is. See `CanvasPreviewNotice`.
         */
        enableKey={enableKey}
        onStatusChange={(status) => {
          onStatusChange(status);
          setCanvasLive(status === "live");
        }}
        onRefreshingChange={onRefreshingChange}
        onCodeChanged={onCodeChanged}
        onAddress={onAddress}
        onOpenComponent={openInComponents}
        onComponentEdit={(edit) =>
          onComponentEdit(edit, (path) => {
            if (openPickedPath([path])) onPicked(path, { added: true });
          })
        }
      />
    );
  }, [
    openInComponents,
    canvasUrl,
    documentKey,
    focusedPath,
    openPickedPath,
    onComponentEdit,
    tourPagePath,
    assistantSelecting,
    assistantPick,
    quickId,
    setQuickStorer,
    onQuickDocument,
    offerInlineEdit,
    inlineEditRequest,
    inlineEditingPath,
    inlineEditApplied,
    inlineEditMarked,
    onInlineEditSelection,
    onInlineEditPlace,
    onInlineEditStarted,
    onInlineEdit,
    onInlineEditEnded,
    takeUnavailableInlineEdit,
    textFields,
  ]);

  /**
   * Every field with a validation error, as source paths.
   *
   * The errors view takes the fields it should show rather than reading them
   * itself, because it is also used to review a subset — one module's errors,
   * or the ones that blocked a publish. Navigating there with none shows "No
   * errors selected", which is what happened every time the shell opened it.
   */
  const allValidationErrorPaths = useMemo(
    (): SourcePath[] =>
      validationErrors === undefined
        ? []
        : (Object.keys(validationErrors) as SourcePath[]),
    [validationErrors],
  );

  /** One module's errors, from the row in the utility panel. */
  const onSelectValidationError = useCallback(
    (error: ShellValidationError) => {
      const forModule = allValidationErrorPaths.filter((path) =>
        path.startsWith(error.id),
      );
      navigation.navigate(VAL_ERRORS_ROUTE, {
        errorFields: forModule.length > 0 ? forModule : allValidationErrorPaths,
      });
    },
    [navigation, allValidationErrorPaths],
  );

  /*
   * The Review button goes to the review page, not the compare dialog.
   *
   * Its badge counts this user's pending changes and it sits beside Publish, so
   * it is read as "what am I about to ship" — which is the question the review
   * page answers and the compare view deliberately does not. Compare is one
   * button further in, from the page itself.
   */
  const showReview = useCallback(() => {
    navigation.navigate(VAL_REVIEW_ROUTE);
  }, [navigation]);

  /**
   * Signing out, where there is a session to end.
   *
   * Only in `http` mode. Running against the working copy on disk there is no
   * session at all, so the control is absent rather than present and inert —
   * and a Sign out button that does nothing is worse than none, because the
   * only way to find out is to press it.
   *
   * `/api/val/logout` rather than the app host's: it is this studio's session
   * cookies that decide whether you are signed in here, and the app host's
   * logout does not clear them. `redirect_to` brings you back to where you
   * were, where the studio now finds itself unauthenticated and asks you to
   * sign in — which is what signing out is supposed to look like. It used to
   * point at the app host, which signed you out of Val's own site and left this
   * studio exactly as it was.
   *
   * Not conditional on the profile any more. The profile is a display name and
   * an avatar; it can fail to load (see `profilesError`) while the session it
   * belongs to is perfectly valid, and hiding the way out of a session because
   * its owner's name did not arrive left no way out at all.
   */
  const onSignOut = useMemo(() => {
    if (mode !== "http") return undefined;
    return () => {
      const redirectTo = encodeURIComponent(window.location.href);
      window.location.href = `/api/val/logout?redirect_to=${redirectTo}`;
    };
  }, [mode]);

  /**
   * A save the content service would not take: said where it stays until it
   * is fixed, with Try again beside it. One id for the whole spell, so a
   * dismissed notice folds into the status bar and is not pushed back up by
   * every timed retry that fails the same way.
   */
  const saveFailedNotice: FloatingNoticeItem | null = useMemo(
    () =>
      failedSave !== null
        ? {
            id: "save-failed",
            label: "Not saved",
            icon: <AlertTriangle size={13} />,
            content: (
              <SaveFailedNotice
                message={failedSave.message}
                details={failedSave.details}
                changeCount={failedSave.patches.length}
                onRetry={retrySave}
                {...(failedSave.problem?.action !== undefined
                  ? { action: failedSave.problem.action }
                  : {})}
                retryable={failedSave.problem?.retryable !== false}
              />
            ),
          }
        : null,
    [failedSave, retrySave],
  );

  const publishState: PublishState = isPublishing ? "publishing" : "idle";

  /*
   * Proposals, where the project has them: the switcher, and in a proposal
   * Save where Publish is. The unsaved count is Review's, for the same reason
   * Review's is what it is: changes that cancel out are nothing to save.
   */
  /*
   * In a proposal, Review is Compare with the site: what Publish -- merging
   * it -- would change, saved and unsaved alike, against what visitors see.
   * The review page lists pending patches, and a proposal's saved changes are
   * not patches the Studio holds.
   */
  const inProposal = useCurrentProposal() !== null;
  const siteChanges = useSiteChanges(inProposal);
  /** Review opened on the code changes, from code mode's menu. */
  const [reviewOnCode, setReviewOnCode] = useState(false);
  const openSiteCompare = useCallback(() => {
    setReviewOnCode(false);
    navigation.navigate(VAL_REVIEW_ROUTE);
  }, [navigation]);
  const openCodeChanges = useCallback(() => {
    setReviewOnCode(true);
    navigation.navigate(VAL_REVIEW_ROUTE);
  }, [navigation]);
  const {
    proposals: proposalsBar,
    dialogs: proposalDialogs,
    notices: proposalNotices,
    restoreDestination,
    upgrade,
    upgradeSettings,
    siteUrl: proposalSiteUrl,
    codeChanges,
  } = useProposalsBar({
    // Save's count, so counted only in a proposal: see `changesWaiting`.
    unsaved: useChangesToReview(inProposal),
    portalContainer,
    onCompare: openSiteCompare,
    owners: studioAccess.access?.owners ?? NO_OWNERS,
    projectUrl: studioAccess.access?.projectUrl ?? null,
    assistant: isAIChatEnabled,
  });
  /*
   * Where "Add to home" installs from. A proposal is not added -- its address
   * is temporary -- so in one the app's tags come off this page and the
   * button leads to the site's Studio. Held by value: `ShellFrame` is memoized.
   */
  const installTarget = useMemo<ShellInstallTarget>(
    () => (inProposal ? { at: "site", url: proposalSiteUrl } : { at: "here" }),
    [inProposal, proposalSiteUrl],
  );
  useEffect(() => {
    if (inProposal) leaveProposalOffHomeScreen();
  }, [inProposal]);
  // Requests made of this person, and the answers to theirs.
  // Requests made of this person, and the answers to theirs.
  const requestNotices = useRequestNotices();
  /*
   * What people asked of the signed-in person through the Ask picker, from
   * Val Build: one notice each, until they follow it or say no (valbuild/home
   * `docs/features/requests.md`). Nothing where the Studio is not connected.
   */
  const asksForMe = useRequestsForMe(useRequestsApi());
  const askedOfMe = useMemo(
    () => askNoticesOf(asksForMe.requests, asksForMe),
    [asksForMe],
  );
  /*
   * This tab's publishes whose checks run before they go live, or wait for
   * this person after one failed (valbuild/home `docs/plans/checks.md`,
   * decision 13). One notice each, while content says so.
   */
  const publishRequests = usePublishJobsState().requests;
  const heldCodeMode = proposalsBar?.codeMode !== undefined;
  const held = useMemo(
    () =>
      heldPublishNotices(publishRequests, {
        codeMode: heldCodeMode,
        assistant: isAIChatEnabled,
      }),
    [publishRequests, heldCodeMode, isAIChatEnabled],
  );
  const floatingNotices = useMemo(
    () => [
      ...(saveFailedNotice === null ? [] : [saveFailedNotice]),
      ...held,
      ...proposalNotices,
      ...requestNotices,
      ...askedOfMe,
    ],
    [saveFailedNotice, held, proposalNotices, requestNotices, askedOfMe],
  );
  /*
   * Code mode holds the preview open: what the code changes is seen there,
   * and the changes themselves are in Review (`openCodeChanges`).
   */
  const inCodeMode = codeChanges !== null;
  /*
   * In code mode the Assistant's Select takes any element, outlined in the
   * proposal's colour: the one the chrome wears, read off the Studio's own
   * stylesheet so a project's theme reaches the page too. A colour the page
   * would refuse (`isCanvasSelectionColor`) is left out, and the page uses
   * its selection colour.
   */
  const codeModeOn = proposalsBar?.codeMode?.on === true;
  useEffect(() => {
    if (!codeModeOn) {
      setAssistantPick((current) =>
        current.codeMode ? { codeMode: false } : current,
      );
      return;
    }
    const color =
      portalContainer !== null && portalContainer !== undefined
        ? getComputedStyle(portalContainer)
            .getPropertyValue("--border-proposal")
            .trim()
        : "";
    setAssistantPick((current) =>
      current.codeMode && current.color === color
        ? current
        : {
            codeMode: true,
            ...(isCanvasSelectionColor(color) ? { color } : {}),
          },
    );
  }, [codeModeOn, portalContainer]);

  /**
   * The settings panel's sections.
   *
   * The connected half is mounted only while the panel is open (the shell calls
   * this from inside it), which is what keeps a project without a settings
   * module from calling hooks with a path it does not have.
   */
  const updates = studioIsDeployer ? upgradeSettings : null;
  // What the shell already asked Val Build (`useShellData`), handed on so
  // Settings does not ask again. A stable object, or the callback below
  // changes on every render.
  const shellConnected = data.webComponentsUrl !== undefined;
  const shellStudioMode = data.studioMode;
  const valBuild = useMemo<ValBuildAccess>(
    () => ({ connected: shellConnected, studioMode: shellStudioMode }),
    [shellConnected, shellStudioMode],
  );
  const settingsModule = data.settings?.moduleFilePath;
  /*
   * Settings are shown to someone who may see them (`val:settings:read`). The
   * panel is still offered -- it is where everyone looks -- and says why it is
   * empty rather than that the project has none.
   */
  const maySeeSettings = hasPermission(useAccess().access, "val:settings:read");
  const renderSettings = useCallback(
    () =>
      !maySeeSettings ? (
        <SettingsNotShown />
      ) : (
        <>
          {/*
           * First, and only where the Studio is what builds the site: an
           * upgrade is made in a proposal and published from there, which is
           * the Studio's job for a managed project and nobody's here for a
           * connected one.
           */}
          {updates !== null && <SiteUpdateSection upgrade={updates} />}
          {/*
           * A hosted project made from a template has no settings module, and
           * Updates is what it opened Settings for: telling it how to add one
           * is for a developer, who would see it in a project without Updates.
           * Its variables and secrets are still shown -- a hosted site is
           * where they are set from here.
           */}
          <ValSettingsSections
            moduleFilePath={settingsModule}
            explainMissingModule={updates === null}
            valBuild={valBuild}
          />
        </>
      ),
    [settingsModule, updates, valBuild, maySeeSettings],
  );
  const logsTarget = useLogsTarget(valBuild, hosted);
  const logsPage =
    logsOpen && logsTarget !== null ? (
      <LogsInPreviewsPlace
        target={logsTarget}
        onClose={() => setLogsOpen(false)}
      />
    ) : undefined;
  const proposals = useMemo(
    () =>
      proposalsBar && inProposal
        ? {
            ...proposalsBar,
            onCompare: openSiteCompare,
            // The code changes are in Review, with the content changes, not
            // a view of their own (the plan's open question 8).
            ...(proposalsBar.codeMode !== undefined
              ? {
                  codeMode: {
                    ...proposalsBar.codeMode,
                    onShowCode: openCodeChanges,
                  },
                }
              : {}),
          }
        : proposalsBar,
    [proposalsBar, inProposal, openSiteCompare, openCodeChanges],
  );

  /**
   * The real auto-save setting, not one of the shell's own.
   *
   * The shell used to hold its own `useState(true)` for this: a checkbox that
   * showed on, changed nothing when clicked, and disagreed with the setting
   * that actually governs saving, whose default is off.
   */
  const { autoPublish, setAutoPublish } = useAutoPublish();

  /**
   * Where Content was before the Components view: what choosing Page in the
   * Preview switch's menu goes back to.
   */
  const lastPagePath = useRef<SourcePath | null>(null);
  if (!navigation.isComponentsView && navigation.currentSourcePath) {
    lastPagePath.current = navigation.currentSourcePath;
  }
  /** Whether the project links any components: what puts them in the rail. */
  const schemasForComponents = useSchemas();
  const hasComponents = useMemo(
    () =>
      schemasForComponents.status === "success" &&
      hasLinkedComponents(schemasForComponents.data),
    [schemasForComponents],
  );
  /**
   * Something in the editor column that is not a selection.
   *
   * The compare and errors views are the whole column and have no row in the
   * navigation to be selected. A module the navigation has no row for is the
   * third case: a router's own module root is a record of every URL under it,
   * which is not a page and so not a row — and the shell showed "no item
   * selected" for it, which is why the header's link appeared to go nowhere.
   * It is a real module and renders like any other record, so it renders.
   */
  const unlistedModulePath =
    !navigation.isCompareView &&
    !navigation.isErrorsView &&
    !navigation.isHistoryView &&
    !navigation.isReviewView &&
    !navigation.isChangesView &&
    !navigation.isAdeptView &&
    !navigation.isComponentsView &&
    !navigation.isChecksView &&
    selectionId === null &&
    navigation.currentSourcePath
      ? (navigation.currentSourcePath as SourcePath)
      : null;
  const overrideEditor = navigation.isCompareView ? (
    <CompareView />
  ) : navigation.isReviewView ? (
    /*
     * What is going out, as what would change: the whole editor column. On
     * the site, pending against published; in a proposal, the proposal
     * against the site, with its code. See `ReviewPageRoute`.
     */
    <ReviewPageRoute
      siteChanges={siteChanges}
      siteUrl={proposalSiteUrl}
      onCode={reviewOnCode}
      /*
       * In code mode the code changes keep the view code mode has for them,
       * with the state of the build and the way to reload the preview.
       */
      renderCode={
        codeChanges !== null
          ? () => (
              <CodeChangesConnected
                name={codeChanges.name}
                build={withQuickPreviewState(codeChanges.build, quickPreview)}
                onReload={() => setCodeReloads((count) => count + 1)}
                // Back to the content, where the Studio was.
                onEditContent={() => navigation.navigate(VAL_HOME_ROUTE)}
              />
            )
          : undefined
      }
    />
  ) : navigation.isChangesView ? (
    /*
     * The pending changes as steps, and the way to take steps back: what
     * Review's "Changes and revert" leads to.
     */
    <ReviewRoute canPublishSelected={restoreDestination.kind === "proposal"} />
  ) : navigation.isErrorsView ? (
    <ValidateRoute />
  ) : navigation.isHistoryView ? (
    /*
     * The list of publishes, as the whole editor column.
     *
     * Mounted only on this route, so opening the Studio does not fetch a list
     * nobody asked for — the head of it moves on every publish, so it is not
     * cached and there would be nothing to warm. That was the one good
     * property of it being a panel, and a route keeps it.
     */
    <HistoryView />
  ) : navigation.isAdeptView ? (
    // Unlinked: see VAL_ADEPT_ROUTE.
    <AdeptView />
  ) : navigation.isChecksView ? (
    // The project's checks: run on this machine in local development, on
    // Val's platform for a hosted app. See VAL_CHECKS_ROUTE.
    <ChecksView
      access={{
        // Code mode is offered where `</>` is: see `mayChangeCodeWithAssistant`.
        codeMode: proposalsBar?.codeMode !== undefined,
        assistant: isAIChatEnabled,
      }}
    />
  ) : navigation.isComponentsView ? (
    // EXPERIMENTAL: see VAL_COMPONENTS_ROUTE. The components themselves are
    // the `stage`, in the preview's place; this is the Content pane beside it.
    <ComponentsContent />
  ) : unlistedModulePath ? (
    <Module path={unlistedModulePath} showModuleGalleryChild={null} />
  ) : null;

  /*
   * History, when a commit is in the URL.
   *
   * The left half is the editor exactly as it is - the shell hands it back to
   * us - so opening history changes what is BESIDE the Studio and nothing about
   * the Studio itself. Under lock (the default) the right pane follows the
   * editor's own path, which is what people want almost every time: they came
   * to compare one field with its older self.
   */
  /*
   * The restore being aimed, shared by both panes.
   *
   * Held here because it spans them: the value is picked on the right and the
   * destination on the left, and neither pane can hold state the other needs.
   * The URL is still the source of truth for WHICH stage we are at — the picked
   * VALUE is carried alongside it because a path alone would mean re-reading the
   * commit to answer every compatibility question.
   */
  const restore = useDirectedRestore(
    commitState?.status === "success" ? commitState.patchSet : undefined,
    restoreDestination,
  );

  /**
   * The past, in its two parts: "now" is the editor, in the mode a restore
   * gives it, and the past is the module at the commit. Above a phone the
   * past takes the preview's place (`ShellProps.history`); on a phone the two
   * are one pane and a toggle (`HistorySplit`).
   */
  const historyParts = history.commitSha
    ? {
        label: `At ${history.commitSha.slice(0, 7)}`,
        now: (editor: React.ReactNode) => (
          <RestoreModeProvider mode={restore.nowMode}>
            {editor}
          </RestoreModeProvider>
        ),
        past: (
          <HistoryPane
            wrapModule={(module) => (
              <RestoreModeProvider mode={restore.commitMode}>
                {module}
              </RestoreModeProvider>
            )}
            restoreSlot={
              <RestoreControls
                patchSet={
                  commitState?.status === "success"
                    ? commitState.patchSet
                    : undefined
                }
                path={navigation.currentSourcePath as SourcePath | null}
                restore={restore}
              />
            }
            patchSet={
              commitState?.status === "success"
                ? commitState.patchSet
                : undefined
            }
            path={
              history.locked
                ? (navigation.currentSourcePath as SourcePath | null)
                : history.rightPath
            }
            loading={commitState?.status === "loading"}
            error={commitState?.status === "error" ? commitState.message : null}
          />
        ),
      }
    : undefined;
  const renderHistory = historyParts
    ? (
        editor: React.ReactNode,
        breakpoint: "mobile" | "tablet" | "desktop",
      ) => (
        <HistorySplit
          editor={historyParts.now(editor)}
          breakpoint={breakpoint}
          commitLabel={historyParts.label}
          history={historyParts.past}
        />
      )
    : undefined;

  return sketchpads.wrap(
    <AssistantPageContext.Provider value={assistantPage}>
      <CommentsProvider enabled={isAIChatEnabled}>
        <CommentsFollowChat />
        <ContentAnalyticsProvider>
          <LocaleFilterProvider
            locale={locale}
            location={navigation.currentSourcePath || null}
          >
            <OpenInComponentsContext.Provider
              value={hasComponents ? openInComponents : null}
            >
              <ValShellLive
                sketchpad={sketchpads.sketchpad}
                onSketchPage={sketchpads.onSketchPage}
                /*
                 * The Sketchpad when it is open. Code mode no longer replaces the
                 * workspace: the canvas is the same in every mode, and code mode's
                 * view is the code changes in the editor's column, beside it.
                 */
                sketchPane={sketchpads.sketchPane}
                /*
                 * Code mode's view is the code changes beside the page: the canvas
                 * is held open, and the assistant that changes the page is docked
                 * beside it rather than over it.
                 */
                // Held open while code mode is on, and while a sketchpad is: the
                // sketch is about a page, and the preview is where it is shown.
                canvasPinned={inCodeMode || sketchpads.sketchPane !== undefined}
                revealPreview={revealPreview}
                assistantSelect={
                  isAIChatEnabled
                    ? {
                        pressed: assistantSelecting,
                        onPressedChange: setAssistantSelecting,
                        codeMode: assistantPick.codeMode,
                        // As Content's: a page that has not reported is one
                        // whose picker is not listening yet. In code mode any
                        // element can be picked, so a page with no Val fields
                        // on it -- a new route being built -- is enough once it
                        // answers.
                        ...((
                          assistantPick.codeMode
                            ? !canvasLive
                            : canvasPaths.length === 0
                        )
                          ? {
                              unavailable:
                                "Nothing on the page can be selected until the preview has loaded it",
                            }
                          : {}),
                      }
                    : undefined
                }
                previewStatus={
                  codeChanges !== null ? (
                    <CodeModeStatus
                      build={withQuickPreviewState(
                        codeChanges.build,
                        quickPreview,
                      )}
                      onReload={() => setCodeReloads((count) => count + 1)}
                    />
                  ) : undefined
                }
                renderHistory={renderHistory}
                history={historyParts}
                logsPage={logsPage}
                onOpenLogs={logsTarget !== null ? openLogs : undefined}
                data={data}
                theme={resolvedTheme}
                themeStyle={themeStyle}
                onThemeChange={setTheme}
                mode={mode}
                selectionId={overrideEditor ? null : selectionId}
                onSelectionChange={onSelectionChange}
                renderEditor={renderEditor}
                renderSettings={renderSettings}
                renderExternalPages={renderExternalPages}
                tourEnabled={demo !== null || isTourOffered(studioSettings)}
                buildTourSteps={buildDemoTourSteps}
                autoStartTour={demoTourPending}
                tourLook={demo !== null ? "ring" : undefined}
                onTourHighlightPage={setTourPagePath}
                onTourWrite={demo !== null ? writeForTour : undefined}
                // Everywhere, not only in the demo: the assistant's guide
                // (`show_guide`) can wait for a page to be added, and its "Do
                // it for me" adds it as the New page form would.
                onTourAddPage={addPageForTour}
                onTourClose={demo !== null ? writeDemoTourSeen : undefined}
                renderDemoBanner={
                  demo !== null
                    ? (startTour) => (
                        <DemoBanner
                          script={demoScript}
                          onStartTour={(tourId) => {
                            const run =
                              tourId === undefined ? null : demoTourRun(tourId);
                            startTour(run ?? undefined);
                          }}
                          // The demo's edits live in this page's memory, so a reload
                          // is a reset: there is nothing stored to clear.
                          onReset={() => window.location.reload()}
                        />
                      )
                    : undefined
                }
                editorOverride={overrideEditor}
                stage={
                  navigation.isComponentsView ? (
                    <ComponentsCodeContext.Provider value={componentsCode}>
                      <ComponentsStage />
                    </ComponentsCodeContext.Provider>
                  ) : undefined
                }
                previewSource={
                  hasComponents
                    ? {
                        current: navigation.isComponentsView
                          ? "components"
                          : "page",
                        onChange: (source) =>
                          source === "components"
                            ? navigation.navigate(VAL_COMPONENTS_ROUTE)
                            : navigation.navigate(
                                lastPagePath.current ?? VAL_HOME_ROUTE,
                              ),
                      }
                    : undefined
                }
                components={
                  hasComponents
                    ? {
                        active: navigation.isComponentsView,
                        onOpen: () => navigation.navigate(VAL_COMPONENTS_ROUTE),
                      }
                    : undefined
                }
                notice={editorNotice}
                floatingNotices={floatingNotices}
                renderPlanStatus={planStatus}
                statusNotice={remoteFilesStatusNotice}
                publishSlot={
                  demo !== null ? <DemoPublishButton /> : <PublishButton />
                }
                publishState={publishState}
                publishIndicator={publishIndicatorState}
                autoSave={autoPublish}
                onAutoSaveChange={demo !== null ? undefined : setAutoPublish}
                selectMode={selectMode}
                onSelectModeChange={setSelectMode}
                /*
                 * In a proposal, Review counts what Publish would change on the
                 * site. Outside one it is the pending changes, which move with
                 * every field write: `ValShellLive` counts those.
                 */
                proposalReviewCount={
                  inProposal
                    ? siteChanges.status === "ready"
                      ? siteChanges.changeCount
                      : 0
                    : undefined
                }
                portalContainer={portalContainer}
                isLoading={state.status === "loading"}
                loadError={state.status === "error" ? state.error : undefined}
                renderCanvas={renderCanvas}
                canvasPaths={canvasPaths}
                onSelectCanvasPath={openPath}
                selectedCanvasPath={focusedPath}
                editingCanvasPath={inlineEditingPath}
                canvasRoute={canvasUrl}
                onCanvasRouteChange={onCanvasRouteChange}
                onCanvasRouteFollowed={onCanvasRouteFollowed}
                canvasRoutes={canvasRoutes}
                initialPanel={urlState.initial.panel}
                locales={projectLocales}
                locale={locale}
                onLocaleChange={changeLocale}
                initialCanvasOpen={urlState.initial.canvasOpen}
                initialCanvasView={urlState.initial.canvasView}
                restoreViewState={restoreViewState}
                initialCanvasTransform={urlState.initial.canvasTransform}
                onViewStateChange={setViewState}
                onNewPage={addPage}
                onDuplicatePage={duplicatePage}
                onRenamePage={renamePage}
                // Where the demo cannot relay uploads (see `ValDemoRuntime.uploads`).
                onUploadMedia={
                  demo !== null && !demo.uploads ? undefined : uploadInto
                }
                onPreview={openPreviewTab}
                // Also as an href, so the menu item is a link that can be copied. The URL
                // enables preview and redirects, so it is worth sending to someone.
                previewHref={previewHref}
                onSelectValidationError={onSelectValidationError}
                onCompare={inProposal ? openSiteCompare : showReview}
                // Recent activity rows did nothing: the panel listed them and no handler
                // was passed. They carry a real source path, so opening one is the same
                // act as opening a search hit.
                onSelectActivity={(entry) =>
                  openPath(entry.sourcePath as SourcePath)
                }
                getMediaFileUrl={getMediaFileUrl}
                searchContentResults={contentSearch.results}
                isSearchingContent={contentSearch.isSearching}
                searchContentLoad={contentSearch.load}
                onSearchQueryChange={setSearchQuery}
                // A content hit is a path inside a module, so it is opened directly.
                onOpenSearchResult={(result) =>
                  openPath(result.id as SourcePath)
                }
                onSignOut={onSignOut}
                accountError={
                  profilesError
                    ? {
                        message: profilesError.message,
                        onRetry: profilesError.retry,
                      }
                    : undefined
                }
                aiEnabled={isAIChatEnabled}
                /*
                 * The real assistant, not a stand-in.
                 *
                 * Mounted only while the panel is open — same as the on-page overlay.
                 * The socket is not: it belongs to `ValProvider`, so closing the panel
                 * does not disconnect, and the conversation comes back because
                 * `AIChatSurface` seeds itself from the session id in the URL.
                 */
                aiSlot={
                  isAIChatEnabled ? (
                    <AIChatSurface className="h-full" />
                  ) : undefined
                }
                /*
                 * Whether to offer History at all.
                 *
                 * False in FS mode: local dev has git rather than a commit archive, so
                 * there is no published history to list and `/history/commits` answers
                 * `not-supported-in-fs-mode`. The button is hidden rather than leading
                 * to a page whose only content is an apology.
                 *
                 * And false without a resolved branch, for the same reason rather than
                 * a second one: history is listed PER BRANCH, so `HistoryView` has no
                 * request to make and says so. The server names the branch it lists
                 * -- a proposal's, a git mirror's or a managed project's -- so this
                 * is the deployment that has none. Offering the button there is the
                 * dead affordance this comment exists to forbid.
                 */
                historyEnabled={historyEnabledFor({
                  mode,
                  historyBranch: shellHistoryBranch,
                })}
                historyActive={navigation.isHistoryView}
                onOpenHistory={() => navigation.navigate(VAL_HISTORY_ROUTE)}
                /*
                 * Checks run on the developer's machine in local development,
                 * and on Val's platform for a hosted app. Not in the demo, whose
                 * server runs in the tab.
                 */
                checks={
                  (mode === "fs" || mode === "http") && demo === null
                    ? {
                        active: navigation.isChecksView,
                        onOpen: () => navigation.navigate(VAL_CHECKS_ROUTE),
                      }
                    : undefined
                }
                // In the demo the page has only the Studio's own errors to show (its
                // server has no full check), so the button is there while it has some.
                onOpenValidate={
                  demo === null || validateCount > 0 || navigation.isErrorsView
                    ? () => navigation.navigate(VAL_ERRORS_ROUTE)
                    : undefined
                }
                {...(upgrade !== null ? { upgrade } : {})}
                versions={versions}
                installTarget={installTarget}
                validateActive={navigation.isErrorsView}
                validateCount={validateCount}
                onMentionField={(sourcePath) =>
                  insertFieldRef(sourcePath as SourcePath)
                }
                // Held until the first load's patches are in — see `PendingChangesGate`.
                pendingChangesLoaded={pendingChangesLoaded}
                pendingChangesProgress={pendingChangesProgress}
                pendingChangesError={pendingChangesError}
                proposals={proposals}
              />
            </OpenInComponentsContext.Provider>
            {proposalDialogs}
            {/*
             * What floats by a text being typed in on the page: its
             * validation errors, and the formatting controls of a richtext.
             * The Studio's own, over the preview where the text is. In the
             * portal, outside the preview's zoom.
             */}
            {inlineEdit.editingPath !== null &&
              portalContainer !== null &&
              portalContainer !== undefined &&
              createPortal(
                <CanvasInlineEditFloat
                  key={inlineEdit.editingPath}
                  path={inlineEdit.editingPath}
                  locate={locateInlineEdit}
                  toolbar={
                    inlineEdit.richText !== null ? (
                      <CanvasInlineRichTextToolbar
                        key={inlineEdit.richText.path}
                        path={inlineEdit.richText.path}
                        value={inlineEdit.richText.value}
                        selection={inlineEdit.richText.selection}
                        onApply={inlineEdit.apply}
                        onMarks={inlineEdit.mark}
                        onRefocus={refocusInlineEdit}
                      />
                    ) : null
                  }
                />,
                portalContainer,
              )}
            {handoff.state !== null && handoffCardInStudio(handoff.state) && (
              /*
               * A publish this Studio handed to a builder tab, because it cannot
               * build here -- only when something needs doing about it: the tab was
               * blocked, or it failed. While it builds, the status bar's indicator
               * says so, with the tab's step; once it is content's, this Studio's
               * own indicator and toast follow it. See `handoffCardInStudio`.
               */
              <div
                className={cn("fixed right-4 z-window", CLEAR_OF_BOTTOM_BARS)}
              >
                <PublishHandoffCard
                  state={handoff.state}
                  onReload={() => window.location.reload()}
                  onOpenStudio={handoff.openStudio}
                  onDismiss={
                    handoff.state.kind === "opening" ||
                    handoff.state.kind === "running"
                      ? undefined
                      : handoff.dismiss
                  }
                />
              </div>
            )}
            {componentEditDialog}
          </LocaleFilterProvider>
        </ContentAnalyticsProvider>
      </CommentsProvider>
    </AssistantPageContext.Provider>,
  );
});

/**
 * The shell, with what a field write moves read HERE rather than in
 * `ValShellBody`: whether the write is saved yet, how many changes are
 * pending and to review, Recent activity, and what Discard all would
 * discard.
 *
 * Every one of those moves with every write, and `ValShellBody` builds the
 * props of the whole Studio: read there, each write rendered all of it, nine
 * times over (`docs/plans/studio-write-lag.md`). This component is small,
 * and what it hands `Shell` goes into the shell's live store, so a write
 * renders this, `Shell`'s split, and the few components that show what
 * moved. The props it passes through are `ValShellBody`'s own, untouched,
 * which is what lets the shell's frame see that nothing of its own moved.
 *
 * Add a read here, not in `ValShellBody`, when what it answers moves per
 * write and the shell shows it.
 */
function ValShellLive({
  proposalReviewCount,
  data: frameData,
  ...shell
}: Omit<
  ShellProps,
  | "saveState"
  | "onRetrySave"
  | "pendingChanges"
  | "reviewCount"
  | "onDiscardAll"
  | "discardAllDescription"
> & {
  /** Review's count in a proposal; `undefined` outside one. */
  proposalReviewCount: number | undefined;
}) {
  const connectionStatus = useConnectionStatus();
  const pendingClientSidePatchIds = usePendingClientSidePatchIds();
  const syncState = usePatchSyncState();
  const retrySave = useRetrySave();
  const { patchErrors } = useAllPatchErrors();
  /**
   * What the status bar says about saving.
   *
   * A patch that has not reached the server yet is the only thing that means
   * "saving": patches are applied locally first, so the editor is never
   * waiting on a round trip to show your change.
   */
  const rawSaveState: SaveState = useMemo(
    () =>
      saveStateOf({
        sync: syncState,
        unsavedCount: pendingClientSidePatchIds.length,
        hasPatchErrors: Object.values(patchErrors ?? {}).some(
          (forModule) => Object.keys(forModule ?? {}).length > 0,
        ),
        serviceUnavailable: connectionStatus === "service-unavailable",
      }),
    [syncState, patchErrors, connectionStatus, pendingClientSidePatchIds],
  );
  /** Held through a burst of writes, so typing does not blink the bar. */
  const saveState = useSteadySaveState(rawSaveState);
  const live = useShellLiveData(
    frameData.deployments,
    frameData.studioIsDeployer,
  );
  const data = useMemo(() => ({ ...frameData, ...live }), [frameData, live]);
  /*
   * Zeroed when the pending patches cancel out, so Review does not put a
   * number on changes that will not ship. The button itself stays: that
   * view is where Discard is, and Publish is disabled until something
   * changes.
   */
  const changesToReview = useChangesToReview();
  const discardAll = useDiscardAll();
  return (
    <Shell
      {...shell}
      data={data}
      saveState={saveState}
      onRetrySave={syncState?.status === "failed" ? retrySave : undefined}
      pendingChanges={live.pendingChanges}
      reviewCount={proposalReviewCount ?? changesToReview}
      /*
       * Offered only once the metadata behind the confirm has arrived.
       *
       * The confirm names the other people whose work would go, and those
       * names come from the patch sets. While those are still grouping the
       * list is empty — so an eager button could throw away a colleague's
       * work having promised, and shown, nothing about it. A row that appears
       * a moment late is the cheaper mistake.
       */
      onDiscardAll={discardAll.enabled ? discardAll.discardAll : undefined}
      discardAllDescription={discardAll.description}
    />
  );
}

/**
 * The `/val/history` page: the commit list, wired up.
 *
 * Separated from `ValShell` so the fetch lives with the thing that shows it —
 * and so it unmounts with the route, which is what keeps the list from being
 * fetched on every Studio load.
 *
 * Picking a commit here sets `?commit=` and the two-pane view opens over
 * whatever the editor is on. That is the same layering the panel had: history
 * is a LAYER over a route, and this page is only the place you pick from.
 */
function HistoryView() {
  const config = useValConfig();
  const { history, setHistory } = useHistoryParams();
  const branch = useHistoryBranch();
  const { state, loadMore } = useCommitList(branch);
  /*
   * History is listed per branch, and the server names none for a project
   * with no history to list. Said out loud rather than left as a spinner: the
   * hook has no request to make, so it would otherwise sit on "Reading the
   * history…" forever. `config` being undefined is the different, transient
   * case - it is still loading - and keeps the spinner.
   */
  if (config !== undefined && branch === null) {
    return (
      <PanelEmptyState>
        This project has no history to show here. History is listed per branch,
        and this deployment names none: set <code>gitBranch</code> in{" "}
        <code>val.config</code> if it publishes to git.
      </PanelEmptyState>
    );
  }
  return (
    <CommitList
      state={state}
      selectedCommitSha={history.commitSha}
      onSelect={(commitSha) =>
        /*
         * Locked, and with no restore in progress.
         *
         * Picking a different commit from the list is starting again, not
         * continuing: carrying a half-aimed restore across would leave a source
         * path pointing into a commit that is no longer on screen.
         */
        setHistory({
          commitSha,
          locked: true,
          rightPath: null,
          restore: { mode: "off" },
        })
      }
      onStopComparing={() =>
        setHistory({
          commitSha: null,
          locked: true,
          rightPath: null,
          restore: { mode: "off" },
        })
      }
      onLoadMore={loadMore}
    />
  );
}

/** The compare view, in the editor column. */
function CompareView() {
  const val = useValSystem();
  /**
   * Everything typed reaches the server before the comparison is computed.
   *
   * A field writes on a pause in typing, so clicking Compare a moment after
   * editing could group a chain that is missing the last word — and the view
   * would then show a diff that is not the one about to be published. Once, on
   * mount: the grouping is re-read whenever the chain moves, so the save landing
   * brings it in.
   */
  useEffect(() => {
    if (val === null) return;
    void val.system.patchSync.flush();
  }, [val]);
  const patchSetsResult = usePatchSets();
  const profilesByAuthorIds = useProfilesByAuthorId();
  const mode = useValMode();
  // A publish commits the patches this view is diffing and moves the base they
  // are diffed against, so the rendered comparison is stale as soon as one goes
  // through: rebuild it instead of leaving the pre-publish diff on screen.
  const publishCount = usePublishCount();
  if (patchSetsResult.status === "not-asked") {
    return <CompareLoading />;
  }
  if (patchSetsResult.status === "error") {
    return (
      <div className="text-sm text-fg-error-on-surface py-8 text-center">
        Failed to load changes: {patchSetsResult.error}
      </div>
    );
  }
  return (
    <ComparePatchSets
      patchSets={patchSetsResult.data}
      profilesByAuthorIds={profilesByAuthorIds}
      mode={mode}
      canDiscard
      reloadKey={publishCount}
    />
  );
}

/**
 * `/val/review`, wired to the same patch sets the compare view diffs.
 *
 * The flush is the same one `CompareView` does and for the same reason: a
 * field writes on a pause in typing, so arriving here a moment after editing
 * could list a chain that is missing the last word — and this page's whole job
 * is to be the truth about what is going out.
 */
function ReviewRoute({
  canPublishSelected,
}: {
  /** On the site of a project with proposals: see `ReviewSurface`. */
  canPublishSelected: boolean;
}) {
  const val = useValSystem();
  useEffect(() => {
    if (val === null) return;
    void val.system.patchSync.flush();
  }, [val]);
  const navigation = useNavigation();
  const portalContainer = useValPortal();
  const discardAll = useDiscardAll();
  const mode = useValMode();
  /*
   * The branch history is listed under. Read here as well as in the shell
   * because Restore and the History button are two doors to one page, and a
   * door that opens onto an apology should not be there.
   */
  const reviewHistoryBranch = useHistoryBranch();
  return (
    <ReviewLoader>
      {(patchSets) => (
        <ReviewSurface
          patchSets={patchSets}
          /*
           * The same test the top bar's History button uses, from the same
           * function — see `historyEnabledFor` for why the two doors to
           * that page cannot be allowed to answer differently.
           */
          onRestore={
            historyEnabledFor({ mode, historyBranch: reviewHistoryBranch })
              ? () => navigation.navigate(VAL_HISTORY_ROUTE)
              : undefined
          }
          /*
           * Only while there is something a revert could take back. Same
           * test the shell's own Discard all uses — a committed patch is in
           * a commit and cannot be dropped from here, so a page whose rows
           * have all shipped would otherwise offer a button that confirms
           * and does nothing.
           */
          onDiscardAll={discardAll.enabled ? discardAll.discardAll : undefined}
          discardAllDescription={discardAll.description}
          canPublishSelected={canPublishSelected}
          portalContainer={portalContainer}
        />
      )}
    </ReviewLoader>
  );
}

/**
 * Which row the current route belongs to.
 *
 * Exported for the test: this is the one place where a route that is not
 * exactly a row's id still has to resolve to that row, and getting it wrong
 * shows up as a navigation that selects nothing.
 */
export function resolveSelectionId(
  data: ShellData,
  currentSourcePath: string,
): string | null {
  if (!currentSourcePath) return null;
  let best: string | null = null;
  const consider = (id: string) => {
    if (!isPathWithin(currentSourcePath, id)) return;
    if (best === null || id.length > best.length) best = id;
  };
  const walkPages = (pages: ShellData["pages"]) => {
    for (const page of pages) {
      if (page.sourcePath !== undefined) consider(page.id);
      walkPages(page.children ?? []);
    }
  };
  walkPages(data.pages);
  for (const external of data.externalPages) {
    if (external.sourcePath !== undefined) consider(external.id);
  }
  for (const gallery of data.media) consider(gallery.id);
  for (const module of data.data) consider(module.id);
  return best;
}

/**
 * What to tell someone whose click on the page opened nothing.
 *
 * The failure is entirely invisible from where they are standing: the thing
 * they pointed at is right there on the page, drawn by the app, outlined by
 * Val. Every one of these has a different next step, which is the reason they
 * are told apart at all — and the details line carries the path, because the
 * person who can act on two of the three is a developer reading it over their
 * shoulder.
 */
function describeUnopenablePick(
  resolution: Exclude<NavPathResolution, { status: "resolved" }>,
  path: SourcePath,
): [message: string, details: string] {
  if (resolution.status === "schemas-not-loaded") {
    return [
      "Still loading — try that again in a moment",
      `The content schema had not arrived yet, so ${path} could not be opened.`,
    ];
  }
  if (resolution.status === "module-not-loaded") {
    return [
      "That field's content file is not loaded",
      `The page points at ${resolution.moduleFilePath}, which the studio does not have. It may have been deleted or renamed since the page was built.`,
    ];
  }
  return [
    "That field is no longer where the page says it is",
    `${path} does not resolve in ${resolution.moduleFilePath}: ${resolution.reason}. The page is probably rendering content from before a change to the schema — reload the canvas.`,
  ];
}

/**
 * What the shell renders before the navigation has loaded.
 *
 * The shell needs a `ShellData` to render its chrome at all, and showing the
 * chrome with empty panels is the point of its loading state — the alternative
 * is a blank screen while the first request is in flight.
 */
const EMPTY_SHELL_DATA: ShellData = {
  projectName: "Val",
  // Unknown rather than false, but the shell only reads this once loading is
  // over — `isLoading` puts every destination on the rail until then.
  hasRouters: false,
  pages: [],
  externalPages: [],
  media: [],
  data: [],
  validationErrors: [],
};

/**
 * The tour a link names, `/val?tour=<id>`: the docs, the home page or an
 * email can send someone straight into one of the demo's tours.
 */
function readTourParam(): string | null {
  try {
    return new URLSearchParams(window.location.search).get("tour");
  } catch {
    return null;
  }
}

/** The page at a URL, anywhere in the tree, or `undefined` where none is. */
function findPageByUrl(
  pages: ShellData["pages"],
  urlPath: string,
): ShellData["pages"][number] | undefined {
  for (const page of pages) {
    if (page.urlPath === urlPath && page.sourcePath !== undefined) {
      return page;
    }
    const below = findPageByUrl(page.children ?? [], urlPath);
    if (below !== undefined) {
      return below;
    }
  }
  return undefined;
}
