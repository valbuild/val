import { CommentMode } from "../comments/CommentMode";
import { CommentCountBadge } from "../comments/CommentTray";
import { useCommentModeOn, useComments } from "../comments/CommentsContext";
import {
  CSSProperties,
  Fragment,
  ReactNode,
  SetStateAction,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { PublishIndicator } from "../../publish/publishIndicatorView";
import { ModuleFilePath, SourcePath } from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";
import { AIChatPanel } from "./AIChatPanel";
import { SelectButton } from "./SelectButton";
import {
  ChevronDown,
  History as HistoryIcon,
  MousePointerSquareDashed,
} from "lucide-react";
import { cn } from "../designSystem/cn";
import { DataPanel } from "./DataPanel";
import { checkExternalUrls } from "./externalUrlChecks";
import { toRows } from "./externalPageGroups";
import { ShellPanelProvider } from "./shellPanelLink";
import { ShellTourProvider } from "./shellTour";
import { EmptyEditorState, PageEditor } from "./EditorCanvas";
import {
  CanvasView,
  PageWorkspace,
  PageWorkspaceProps,
  WorkspacePane,
} from "./canvas/PageWorkspace";
import { CanvasPageData, CanvasTransform } from "./canvas/types";
import {
  canvasModulesFromKey,
  canvasModulesKey,
  canvasShowsEditedContent,
} from "./canvasPageScope";
import {
  SearchResult,
  collectSearchResults,
  useGlobalSearchShortcut,
} from "./GlobalSearch";
import { sameFields, useKept } from "../../stores/react/useStoreValue";
import {
  LiveActivitySheet,
  LiveChangesSheet,
  LiveGlobalSearch,
  LiveLeftRail,
  LivePublishButton,
  LiveStatusBar,
  LiveStudioTour,
  LiveTopBar,
  LiveUtilityPanel,
  ShellLiveProvider,
  type ShellLive,
} from "./ShellLive";
import { MediaPanel } from "./MediaPanel";
import { NavSwitcher, needsNavSwitcher } from "./NavSwitcher";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { ProjectMembersButton, orgOfProject } from "./ProjectMembersButton";
import { HeadingToolsProvider } from "./headingTools";
import { LocaleFilter } from "./LocaleFilter";
import { PendingChangesGate } from "./PendingChangesGate";
import type { ChainProgress } from "../../utils/describePendingChangesStall";

import { NotificationsPanel } from "./NotificationsPanel";
import { ProposalSheet } from "../proposals/ProposalSheet";
import { PagesPanel } from "./PagesPanel";
import {
  useStudioInstall,
  useStudioInstallGuide,
} from "../../studioApp/useStudioInstall";
import {
  canInstallStudio,
  closeStudioInstallGuide,
  isIosSafari,
  openStudioInstallGuide,
  studioAppIosIconSrc,
} from "../../studioApp/studioApp";
import { InstallAppGuide } from "./InstallAppDialog";
import { AccountPanel, type ShellInstall } from "./AccountPanel";
import { NoSettingsModule, SettingsPanel } from "./SettingsPanel";
import { ShellAccountError } from "./AccountError";
import { SaveState, StatusBarProps } from "./StatusBar";
import {
  ProjectName,
  PublishState,
  PublishPlaceholder,
  type TopBarProposals,
  type TopBarSketchpad,
} from "./TopBar";
import type { UpgradeButton } from "../../upgrade/useUpgrade";
import {
  ProposalBuildButton,
  ProposalPublishButton,
  ProposalSaveAndBuildButton,
  ProposalSaveButton,
  nextProposalAction,
  publishRefusingErrors,
} from "../proposals/ProposalBar";
import {
  FloatingNotices,
  FoldedNoticeChip,
  type FloatingNoticeItem,
} from "./FloatingNotices";
import { availableDestinations, pageSourcePathsOf } from "./shellDataMapping";
import {
  TourActions,
  TourObserved,
  isTargetOnScreen,
  isTargetRendered,
  tourTargetsOnScreen,
} from "./StudioTour";
import { revealFor, withoutTheLesson } from "./tourReveal";
import {
  readTourCompleted,
  studioTourSteps,
  writeTourCompleted,
  type TourRun,
  type TourStep,
} from "./tourSteps";
import { servedPath } from "../../utils/mediaPath";
import { useShellBreakpoint, useWindowWidth } from "./useShellBreakpoint";
import {
  GAP,
  GUTTER,
  RESIZE_MIN,
  workspaceLayout,
  type SidePane,
  type WorkspacePane as PhonePane,
} from "./workspace/workspaceLayout";
import { ColumnDivider } from "./workspace/ColumnDivider";
import { useSetupModeFact } from "../../hooks/setupMode";
import {
  BeingBuiltNote,
  SetupBuildPill,
  SetupHold,
  SetupModeDriver,
  SetupPromptCard,
  SetupStatusNotice,
  SetupTopBar,
  setupChromeOf,
  type SetupChrome,
} from "../setup/SetupMode";
import { useColumnWidths } from "./workspace/useColumnWidths";

/** The panes right of the preview, whose left edge can be dragged. */
const RESIZABLE_SIDES: readonly ("sketch" | "chat")[] = ["sketch", "chat"];
import { PhonePaneBar, type PhonePaneButton } from "./workspace/PhonePaneBar";
import { PaneTabsProvider } from "./workspace/PaneTabs";
import {
  PHONE_BOTTOM,
  PHONE_ORDER,
  PHONE_PANE_GAP,
  PHONE_TOP,
  phoneInsets,
  phoneOffset,
  phoneSlideStyle,
  phoneStrip,
} from "./workspace/phoneTrack";
import { usePrefersReducedMotion } from "./canvas/usePrefersReducedMotion";
import { placePanes } from "./workspace/placePanes";
import { PaneStrip, SideTabs } from "./workspace/WorkspaceChrome";
import {
  PaneSwitches,
  type PaneSwitch,
  type PreviewSource,
} from "./workspace/PaneSwitches";
import type { JsonValuesLoadStatus } from "../useJsonValuesLoad";
import {
  ShellBreakpoint,
  ShellChangeActivity,
  ShellData,
  ShellDataModule,
  ShellDestination,
  ShellExternalPage,
  ShellMediaGallery,
  ShellPage,
  ShellNotification,
  ShellPanel,
  ShellValidationError,
  ShellVersions,
} from "./types";

/**
 * What the gate reports when nobody supplied diagnostics.
 *
 * `statSeen: true` with nothing outstanding, so the report reads as "slow"
 * rather than inventing a fault the caller never claimed.
 */
const noProgress = (): ChainProgress => ({
  total: 0,
  settled: 0,
  unfetched: [],
  unapplied: [],
  failed: [],
  statSeen: true,
});

/** What the editor canvas is currently showing. */
export type ShellSelection = {
  kind: "page" | "external" | "media" | "data";
  id: string;
  title: string;
  /** What to show above the editor: a URL for a page, a directory for media. */
  urlPath: string;
  /**
   * The content this selection opens.
   *
   * Comes from the navigation data rather than being derived from the id: only
   * the provider knows which module a route resolves to, and guessing it is
   * how a shell ends up opening a module that does not exist.
   */
  sourcePath: string;
  hasDraft?: boolean;
  /** True when Val resolves this route and can therefore put it on a canvas. */
  isTracked?: boolean;
};

export type ShellInstallTarget =
  | { at: "here" }
  | { at: "site"; url: string | null };

export type ShellProps = {
  data: ShellData;
  /** Panel to open on mount. */
  initialPanel?: ShellPanel | null;
  /** Item to select on mount, by id. Unknown ids show the empty state. */
  initialSelectionId?: string | null;
  /** Open the global search on mount. */
  initialSearchOpen?: boolean;
  /**
   * Run the guided tour on mount.
   *
   * For stories and tests. Nothing in the app passes it: the tour is started
   * by a person pressing a button, never by the Studio opening — see
   * `TourLauncher`.
   */
  initialTourOpen?: boolean;
  /**
   * Whether this PROJECT offers the tour — `studio.tour` in `s.settings()`.
   *
   * Defaults to true, which is also what an unset setting means: the person the
   * tour exists for is the one who has not answered any question yet. False
   * takes the prompt away for everyone on the project; the tour itself stays in
   * Quick actions, so there is no way to make it unreachable by accident.
   *
   * A prop rather than a hook, like `theme` and `autoSave` beside it: the shell
   * is the presentational half, and everything that decides how it behaves
   * arrives the same way.
   */
  tourEnabled?: boolean;
  /**
   * The tour's stops, when they are not the Studio's own: the demo's tour
   * (`demoTourSteps`), which is written for someone with no project yet. Given
   * the same project facts `studioTourSteps` is.
   */
  buildTourSteps?: (project: {
    destinations: readonly ShellDestination[];
  }) => TourStep[];
  /**
   * Open the tour once, as soon as it can be started -- the demo, where the
   * tour is how a first visit begins, or a link names one (`?tour=`). Waits
   * for the navigation to load, for the reason `canStartTour` gives. A
   * `TourRun` is that tour rather than the usual one.
   */
  autoStartTour?: boolean | TourRun;
  /** How the tour looks. See `StudioTourProps.look`; the demo's is `ring`. */
  tourLook?: "spotlight" | "ring";
  /**
   * Outline a place on the page for the tour (a step's `page`). The canvas is
   * the caller's (`renderCanvas`), so the outline is too.
   */
  onTourHighlightPage?: (path: SourcePath | null) => void;
  /**
   * Write a value at a path, for a step's "Do it for me". Absent: no step
   * offers to make an edit for the visitor.
   */
  onTourWrite?: (path: SourcePath, value: JSONValue, add: boolean) => void;
  /** Add a page, for a step's "Do it for me". Absent: no step offers to. */
  onTourAddPage?: (path: SourcePath) => void;
  /** Called when the tour is left, finished or not. */
  onTourClose?: () => void;
  /**
   * The demo's card, given the way to start the tour -- the usual one, or a
   * `TourRun` of its own: one of the demo script's. See `DemoBanner`. A slot,
   * like `publishSlot`: what the demo is lives outside the shell.
   */
  renderDemoBanner?: (startTour: (run?: TourRun) => void) => ReactNode;
  theme: "dark" | "light";
  /**
   * The project's theme, as CSS custom properties — see `ValThemeProvider`.
   *
   * A prop rather than a `useTheme()` call, so that a story can set an accent:
   * the shell is the presentational half, and every other thing that decides
   * how it looks arrives the same way.
   */
  themeStyle?: CSSProperties;
  onThemeChange: (theme: "dark" | "light") => void;
  /** How Val is running. See `StatusBarProps`. */
  mode?: StatusBarProps["mode"];
  saveState?: SaveState;
  /** See `StatusBarProps.onRetrySave`. */
  onRetrySave?: () => void;
  /**
   * Whether changes are written to the working tree on a pause in typing.
   *
   * A prop, like `saveState`, rather than state this component owns: the
   * setting is `fs`-mode-only, persisted, and shared with the Save button that
   * disables itself while it is on. A local
   * `useState` here — which is what this was — put a checkbox on screen that
   * showed `true`, changed nothing when clicked, and disagreed with the real
   * setting, whose default is `false`.
   */
  autoSave?: boolean;
  /**
   * Absent hides Auto save: the demo, whose server has nowhere to write. An
   * auto save there would be a publish that cannot happen.
   */
  onAutoSaveChange?: (autoSave: boolean) => void;
  /**
   * What Content's Select does with a pick on the page, and how to change
   * it. See `PageWorkspaceProps`. Props for the reason `autoSave` is one:
   * the choice is persisted, and the canvas that acts on it is the app's,
   * not the shell's.
   */
  selectMode?: PageWorkspaceProps["selectMode"];
  onSelectModeChange?: PageWorkspaceProps["onSelectModeChange"];
  /**
   * Show source paths beside fields.
   *
   * A prop, not state, and no longer a setting. It used to be a "Dev mode"
   * toggle in the settings panel, which did nothing in the Studio: its only
   * consumers are `PageEditor` and `FieldsPanel`, and the app mounts neither —
   * `ValShell` always passes `renderEditor`, and never passes a `page`. So the
   * toggle changed a flag nothing downstream could see. It stays as a prop
   * because Storybook DOES reach those components and uses it there.
   */
  isDevMode?: boolean;
  /** Number of changes Publish would ship. */
  pendingChanges?: number;
  /**
   * The number on Review's badge — see `TopBarProps`. Defaults to
   * `pendingChanges`, which is the right answer whenever nothing is reverted.
   */
  reviewCount?: number;
  publishState?: PublishState;
  /**
   * Whether the site is still on its way to what was published, by anyone:
   * the status bar's indicator. See `publishIndicator`.
   */
  publishIndicator?: PublishIndicator;
  /** Show placeholder rows in the nav panels instead of content. */
  isLoading?: boolean;
  /** Show a load failure in the nav panels instead of content. */
  loadError?: string;
  /** Open the deployments list on mount, as a publish would. */
  initialDeploymentsOpen?: boolean;
  /**
   * The page to put on the canvas.
   *
   * One page rather than a lookup, because the canvas is fed by the running
   * site reporting what is on the route it is currently showing — not by
   * something the shell can know up front.
   */
  canvasPage?: CanvasPageData;
  /**
   * What to put on the canvas, at the size the device switch asks for.
   *
   * The app passes the running site; Storybook passes nothing and the demo
   * page is built from `canvasPage` instead. Either is enough to offer the
   * canvas — the fields view needs `canvasPage` specifically, because it is a
   * list of what Val found on the page.
   */
  renderCanvas?: PageWorkspaceProps["renderCanvas"];
  /** What the running page reported finding on itself. See `PageWorkspace`. */
  canvasPaths?: PageWorkspaceProps["canvasPaths"];
  onSelectCanvasPath?: PageWorkspaceProps["onSelectCanvasPath"];
  selectedCanvasPath?: PageWorkspaceProps["selectedCanvasPath"];
  /** The field being typed in on the page. See `PageWorkspaceProps`. */
  editingCanvasPath?: PageWorkspaceProps["editingCanvasPath"];
  /** The canvas's address bar. See `PageWorkspaceProps`. */
  canvasRoute?: PageWorkspaceProps["canvasRoute"];
  onCanvasRouteChange?: PageWorkspaceProps["onCanvasRouteChange"];
  onCanvasRouteFollowed?: PageWorkspaceProps["onCanvasRouteFollowed"];
  canvasRoutes?: PageWorkspaceProps["canvasRoutes"];
  /** Where a link left the canvas looking. See `PageWorkspaceProps`. */
  initialCanvasTransform?: PageWorkspaceProps["initialTransform"];
  /**
   * Reported whenever the view state changes, so it can be put in the URL.
   *
   * One callback for all of it rather than one per thing, because they are one
   * answer to one question — where am I looking — and a link that carries half
   * of it restores the wrong view.
   */
  onViewStateChange?: (state: {
    panel: ShellPanel | null;
    canvasOpen: boolean;
    canvasView: CanvasView;
    canvasTransform: CanvasTransform | null;
  }) => void;
  /**
   * The project's languages, for the locale filter.
   *
   * Undefined or empty hides the filter entirely — see `LocaleFilter`. Passed
   * in rather than read here for the same reason everything else is: the shell
   * is drawn in Storybook without the Val providers.
   */
  locales?: string[];
  /**
   * The language being shown, or `null` for all of them.
   *
   * Controlled, unlike the panel and the canvas: the filter has to reach the
   * FIELDS, which the shell renders through `renderEditor` and does not own. So
   * whoever owns the editor owns this, and puts it in a context the fields can
   * read — see `LocaleFilterProvider`.
   */
  locale?: string | null;
  onLocaleChange?: (locale: string | null) => void;
  /** Open the canvas on mount. */
  initialCanvasOpen?: boolean;
  initialCanvasView?: CanvasView;
  /**
   * A view state to ADOPT, from outside. The back button, and nothing else.
   *
   * The shell owns this state after mount — see `onViewStateChange` — so it
   * cannot be handed the URL's version on every render without fighting the user
   * every time they move something. `epoch` is what makes this a command rather
   * than a value: it changes only when something outside deliberately says
   * "you are here now", which today means a `popstate`.
   *
   * Without it, pushing a history entry for the canvas would put the URL back
   * and leave the screen where it was — a back button that appears to do
   * nothing, which is worse than one that does nothing.
   */
  restoreViewState?: {
    epoch: number;
    panel: ShellPanel | null;
    canvasOpen: boolean;
    canvasView: CanvasView;
  };
  /** Skips the canvas entrance transition — for screenshots and for tests. */
  skipTransition?: boolean;
  /**
   * The selected item, by id, when something outside the shell owns the
   * selection — in the app that is the router, which has to stay the single
   * source of truth so a reload lands where you were. Leave it undefined and
   * the shell keeps the selection itself, which is what Storybook does.
   */
  selectionId?: string | null;
  /** Called whenever something is picked, in either mode. */
  onSelectionChange?: (selection: ShellSelection) => void;
  /**
   * The editor for the selected item. Defaults to a representative stand-in so
   * the layout can be exercised without the Val providers; the app passes the
   * real field editor.
   */
  renderEditor?: (selection: ShellSelection) => ReactNode;
  /**
   * The settings panel's sections, connected to the store.
   *
   * A slot for the same reason `renderEditor` is one: a section edits content,
   * and the shell is presentational. Absent — in Storybook, or in a project
   * with no settings module — and the panel explains how to add one.
   */
  renderSettings?: () => ReactNode;
  /**
   * The external pages dialog, connected to the store.
   *
   * A render prop, and called only while the dialog is open — which is the
   * point. Reading what is behind every external URL and who links to it means
   * an index over the whole project (`useRouteReferenceIndex`), and nothing
   * should build that for a Studio nobody has opened this dialog in. The shell
   * owns the open state; the app owns the data.
   *
   * Absent — in Storybook, or in a project with no external router — and the
   * Pages panel has no external pages button.
   */
  renderExternalPages?: (props: {
    close: () => void;
    /**
     * Open one URL's entry in the editor.
     *
     * Handed down rather than done by the app, because selection is the
     * shell's: it owns which row is current and what the editor column shows.
     * Opening one of the PLACES a URL is linked from is the app's — that is a
     * field inside a module, deeper than any navigation row, and the same
     * reason `onOpenSearchResult` exists.
     */
    onSelectExternalPage: (page: ShellExternalPage) => void;
    /** The shell is what knows it — see `renderHistory`. */
    breakpoint: ShellBreakpoint;
  }) => ReactNode;
  /**
   * Something to show in the editor column instead of the selection's editor.
   *
   * The compare and errors views are not items: they take the whole column and
   * have no row in the navigation to be selected. They are still *in* the
   * column rather than replacing the shell, so the chrome around them keeps
   * working — you can publish from the compare view, which is the point of it.
   */
  editorOverride?: ReactNode;
  /**
   * Something in the preview's place, for as long as it is given: the
   * Components view's components, which are previews of their own, so the
   * site's page has nothing to add beside them. Content and the Assistant
   * still come from the top bar as they do beside a page; Preview is on and
   * cannot be switched off (the stage IS that pane), and Sketch is off, since
   * a sketch is about a page and there is none.
   *
   * On a phone, where the panes are one at a time, it is the Content pane.
   */
  stage?: ReactNode;
  /**
   * What the Preview pane shows, and the way to change it: the Preview
   * switch's menu offers Page and Components. See `PreviewSource`.
   */
  previewSource?: {
    current: PreviewSource;
    onChange: (source: PreviewSource) => void;
  };
  /**
   * EXPERIMENTAL: the Components view (`VAL_COMPONENTS_ROUTE`), in the rail,
   * for a project that links components to its content. Absent otherwise:
   * an icon that opens an empty view reads as something broken.
   */
  components?: { active: boolean; onOpen: () => void };
  /**
   * The Sketch pane, while a sketchpad is open: one of the workspace's panes,
   * laid out beside Content and the preview by `workspaceLayout`. On a phone,
   * until its pane bar exists, it takes the whole screen as it did.
   */
  sketchPane?: ReactNode;
  /**
   * Hold the canvas open: code mode's view is the code changes in the
   * editor's column, beside the page, and the page is the point of it. While
   * this is on, moving to something that is not on the page does not close
   * the canvas, and turning it on opens it.
   */
  canvasPinned?: boolean;
  /**
   * Bumped to bring the preview in front: the Sketch's "Show it in the
   * preview". Above a phone it is beside the Sketch already; on a phone the
   * preview pane comes to the front.
   */
  revealPreview?: number;
  /**
   * The Assistant's Select: picks on the preview what the next message is
   * about (`SelectButton`). Shown in the assistant's header while the
   * preview is open, since there is nothing to pick otherwise.
   */
  assistantSelect?: {
    pressed: boolean;
    onPressedChange: (pressed: boolean) => void;
    codeMode: boolean;
    /** Why nothing can be picked yet, while the page has not reported. */
    unavailable?: string;
  };
  /** The top bar's Sketchpad button, once there is a Sketchpad. */
  sketchpad?: TopBarSketchpad;
  /** "Sketch changes" in a page's menu in the Pages panel. */
  onSketchPage?: (page: ShellPage) => void;
  /**
   * Something the studio has to tell the editor before they start, above the
   * editor column: `RemoteFilesCard`, today. In the column rather than over the
   * chrome, so it never covers the top bar or Publish.
   */
  notice?: ReactNode;
  /** Its folded form, in the status bar. See `StatusBarProps.notice`. */
  statusNotice?: ReactNode;
  /**
   * Notices about where the Studio is -- an upgrade proposal, a published
   * one, an upgrade under way -- popping up from below, above the status bar,
   * until dismissed; a dismissed one folds into the status bar and comes back
   * from there. See `FloatingNotices`. On a phone, with no room to float
   * anything over, they sit above the editor like `notice`.
   */
  floatingNotices?: FloatingNoticeItem[];
  /** Floating notices dismissed from the start, by id. For stories. */
  initialDismissedNotices?: string[];
  /**
   * The plan's status -- a Hosted trial's days and publishes, a Free
   * project's changes left -- where it fits: the top bar on a desktop, above
   * the editor below that, where the bar has no room. A render prop because
   * the shell is what knows the breakpoint. See `PlanStatusBar`.
   */
  renderPlanStatus?: (placement: "top-bar" | "column") => ReactNode;
  /**
   * The past, beside the editor.
   *
   * A render prop rather than a node, because the shell is what knows the
   * breakpoint - and on a phone the two panes become one pane and a toggle
   * rather than two columns.
   */
  renderHistory?: (
    editor: ReactNode,
    breakpoint: "mobile" | "tablet" | "desktop",
  ) => ReactNode;
  /** In the preview's header: code mode's status. See `PageWorkspace`. */
  previewStatus?: ReactNode;
  /**
   * The past, in parts, for above a phone: the editor stays in Content as
   * "now", and the module at the commit takes the PREVIEW's place while
   * History is open -- the preview comes back when it closes. On a phone
   * `renderHistory` is used, which makes them one pane and a toggle.
   */
  history?: {
    label: string;
    now: (editor: ReactNode) => ReactNode;
    past: ReactNode;
  };
  /**
   * The hosted site's logs, opened from the account panel: shown where the
   * preview is, as History's past is, until closed. A phone has no preview
   * column, so there it covers the Studio instead.
   */
  logsPage?: ReactNode;
  /**
   * The account panel's Logs, for a site Val Build hosts: the app opens
   * `logsPage`. The panel closes first, so the page is not under it.
   */
  onOpenLogs?: () => void;
  onPublish?: () => void;
  /**
   * The real publish control, when there is one. See `TopBarProps` — the app
   * passes the existing control so the publish rules live in one place.
   */
  publishSlot?: ReactNode;
  onPreview?: () => void;
  /**
   * The preview URL, when the shell can name one.
   *
   * Makes "Open in a new tab" a real link rather than a `window.open` call, so
   * it can be middle-clicked and — the point — copied. The link enables preview
   * for whoever opens it, which is what makes it worth sending to someone.
   */
  previewHref?: string;
  onSignOut?: () => void;
  /**
   * Why the account could not be loaded, once the studio has stopped trying.
   *
   * Not part of `data`: `data` is the project's content, and this is the state
   * of one request the app made. It marks the account button and explains
   * itself inside the panel that button opens.
   */
  accountError?: ShellAccountError;
  /**
   * Whether this project has an assistant at all.
   *
   * Absent means it does not, and every way into one is hidden: the top bar
   * button, the quick action, the canvas field menu's Attach to chat, and the
   * panel itself — including when a restored URL asks for it. Same rule the
   * rail follows for a destination with no content behind it: an affordance
   * that can only report that there is nothing there is worse than no
   * affordance.
   */
  aiEnabled?: boolean;
  /**
   * Proposals, for a project that has them: the switcher in the top bar, and
   * in a proposal the controls in Publish's place. See `TopBarProposals`.
   */
  proposals?: TopBarProposals;
  /**
   * The assistant, rendered inside the assistant panel.
   *
   * A slot, like `publishSlot`, and for the same reason: the shell is
   * presentational and the assistant is not — it holds a socket, a conversation
   * and the client-side implementation of every tool the model can call. Absent
   * (a story, a preview) means the panel says there is no assistant configured
   * rather than offering a composer with nothing behind it.
   */
  aiSlot?: ReactNode;
  /**
   * Whether this project HAS a published history, which decides whether the
   * top bar offers the button at all.
   *
   * False in FS mode: local dev has git rather than a commit archive, and
   * `/history/commits` answers `not-supported-in-fs-mode`. A button that can
   * only open an apology is worse than no button.
   *
   * There is no `historySlot` any more. The list of publishes used to be a
   * floating panel here and is now a page of its own — see
   * `VAL_HISTORY_ROUTE` — so what the shell needs is permission to show a
   * button and somewhere to send it, not the list itself.
   */
  historyEnabled?: boolean;
  /** Whether that page is the one currently on screen. */
  historyActive?: boolean;
  /** Go to it. */
  onOpenHistory?: () => void;
  /** See `TopBar`'s `onOpenValidate`. */
  onOpenValidate?: () => void;
  /** See `TopBar`'s `upgrade`; on a phone, a row in the account sheet. */
  upgrade?: UpgradeButton;
  /**
   * Where this Studio is added to the home screen from: here, or, in a
   * proposal, the site (its address, once the proposals list has said it).
   * Absent is here. See `InstallAppGuide`.
   */
  installTarget?: ShellInstallTarget;
  /** See `AccountPanel`'s `versions`. */
  versions?: ShellVersions;
  validateActive?: boolean;
  validateCount?: number;
  /**
   * Mention a source path in the assistant. From the canvas's field menu.
   *
   * The shell cannot do this itself: inserting a reference means reaching into
   * the chat editor, which lives behind `aiSlot`. Absent means the canvas's
   * "Attach to chat" still opens the assistant, and adds nothing to it.
   */
  onMentionField?: (sourcePath: string) => void;
  /**
   * Whether the server's pending changes have been applied yet.
   *
   * Absent means yes, which is what a story or a preview wants. The shell holds
   * WRITING to the fields — dimmed, readonly, still navigable — while this is
   * false: see `PendingChangesGate` for why showing an editable field that is
   * about to change under the editor is worse than showing nothing.
   */
  pendingChangesLoaded?: boolean;
  /**
   * What is outstanding, for the report shown if the wait never ends.
   *
   * Absent means the shell has no diagnostics to offer, which is right for a
   * story: it then reports the wait itself and nothing about its cause.
   */
  pendingChangesProgress?: () => ChainProgress;
  /** The last error from fetching patches, for that same report. */
  pendingChangesError?: string | null;
  onSelectValidationError?: (error: ShellValidationError) => void;
  /** Open a change row's field. Publishes are not selectable — see `UtilityPanelProps`. */
  onSelectActivity?: (entry: ShellChangeActivity) => void;
  /** Create a page under a route. See `PagesPanelProps`. */
  onNewPage?: (moduleFilePath: ModuleFilePath, urlPath: string) => void;
  /** Copy a page to another URL under the same route. See `PagesPanelProps`. */
  onDuplicatePage?: (
    moduleFilePath: ModuleFilePath,
    fromUrlPath: string,
    toUrlPath: string,
  ) => void;
  /** Move a page to another URL under the same route. See `PagesPanelProps`. */
  onRenamePage?: (
    moduleFilePath: ModuleFilePath,
    fromUrlPath: string,
    toUrlPath: string,
  ) => void;
  onUploadMedia?: (gallery: ShellMediaGallery) => void;
  /** Open the review view. Offered from the top bar and the quick actions. */
  onCompare?: () => void;
  /** Throw away every pending change. See `UtilityPanelProps`. */
  onDiscardAll?: () => void;
  /** What that confirm says will be lost. See `UtilityPanelProps`. */
  discardAllDescription?: string;
  /** Where popups portal to — a node inside the shadow root. See `UtilityPanelProps`. */
  portalContainer?: HTMLElement | null;
  /** A thumbnail URL for a media file. See `MediaPanelProps`. */
  getMediaFileUrl?: (ref: string) => string | null;
  /** Content matches for the current query. See `GlobalSearchProps`. */
  searchContentResults?: SearchResult[];
  isSearchingContent?: boolean;
  /** How far loading the content to search has got. See `GlobalSearchProps`. */
  searchContentLoad?: JsonValuesLoadStatus;
  onSearchQueryChange?: (query: string) => void;
  /**
   * Open a search result the shell cannot resolve to a row.
   *
   * A content hit points at a field inside a module, which is deeper than any
   * navigation row, so only the app can open it.
   */
  onOpenSearchResult?: (result: SearchResult) => void;
};

/**
 * The Val shell: a floating layout around a fixed-width editor.
 *
 * The rail, bars and panels all float above the canvas, so the thing being
 * edited keeps its position and width no matter what chrome is open. State
 * lives here rather than in the individual pieces, which stay
 * presentational.
 */
const NO_FLOATING_NOTICES: FloatingNoticeItem[] = [];

/** The props that move with a field write, and go to `ShellLive`. */
type ShellLiveProps =
  | "saveState"
  | "onRetrySave"
  | "pendingChanges"
  | "reviewCount"
  | "onDiscardAll"
  | "discardAllDescription";

/**
 * A key per tour run, so a run started in place of another starts at its own
 * first step rather than at the step the other had reached.
 */
const tourRunKeys = new WeakMap<TourRun, string>();
let nextTourRunKey = 0;
function tourRunKey(run: TourRun): string {
  let key = tourRunKeys.get(run);
  if (key === undefined) {
    key = `run-${nextTourRunKey++}`;
    tourRunKeys.set(run, key);
  }
  return key;
}

const noSteps = () => () => {};
/**
 * A run's steps, following its `liveSteps` where it has them. Renders the
 * shell only when those steps change, which is when the preview reports a
 * different page -- never with a field write.
 */
function useTourRunSteps(run: TourRun | null): TourStep[] | null {
  const live = run?.liveSteps;
  const steps = useSyncExternalStore(
    live?.subscribe ?? noSteps,
    () => live?.get() ?? null,
    () => live?.get() ?? null,
  );
  return run === null ? null : (steps ?? run.steps);
}

/**
 * The shell, as the app and the stories render it.
 *
 * Only a split: the props a field write moves go into `ShellLive`'s store,
 * with `data.activity`, and everything else goes to {@link ShellFrame},
 * which is a `memo`. So a write renders this function and the few components
 * that show what it moved, and not the frame. See `ShellLive.tsx`.
 */
export function Shell({
  saveState = "saved",
  onRetrySave,
  pendingChanges = 12,
  reviewCount,
  onDiscardAll,
  discardAllDescription,
  data,
  ...frame
}: ShellProps) {
  const { activity, pendingChanges: _pendingChanges, ...rest } = data;
  void _pendingChanges;
  // The data without what moves per write: the same object while every part
  // of it is the one it was, so the frame sees no new prop.
  const frameData = useKept<ShellData>(rest, sameFields);
  const live = useMemo<ShellLive>(
    () => ({
      saveState,
      onRetrySave,
      pendingChanges,
      reviewCount,
      onDiscardAll,
      discardAllDescription,
      activity,
    }),
    [
      saveState,
      onRetrySave,
      pendingChanges,
      reviewCount,
      onDiscardAll,
      discardAllDescription,
      activity,
    ],
  );
  return (
    <ShellLiveProvider value={live}>
      <ShellFrame {...frame} data={frameData} />
    </ShellLiveProvider>
  );
}

/**
 * Everything of the shell that a field write does not move.
 *
 * A `memo`, and it has to stay one that holds: a prop here that is a new
 * value for each write -- a count, a list rebuilt from the patches, a
 * callback made in a component that renders per write -- renders the whole
 * Studio for it. What a write moves is read where it is shown, from
 * `ShellLive`.
 */
const ShellFrame = memo(function ShellFrame({
  data,
  initialPanel = null,
  initialSelectionId = null,
  initialSearchOpen = false,
  initialTourOpen = false,
  tourEnabled = true,
  buildTourSteps,
  autoStartTour = false,
  tourLook,
  onTourHighlightPage,
  onTourWrite,
  onTourAddPage,
  onTourClose,
  renderDemoBanner,
  theme,
  themeStyle,
  onThemeChange,
  mode,
  autoSave = false,
  onAutoSaveChange,
  selectMode,
  onSelectModeChange,
  isDevMode = true,
  publishState = "idle",
  publishIndicator,
  isLoading = false,
  loadError,
  initialDeploymentsOpen = false,
  canvasPage,
  renderCanvas,
  canvasPaths,
  onSelectCanvasPath,
  selectedCanvasPath,
  editingCanvasPath,
  canvasRoute,
  onCanvasRouteChange,
  onCanvasRouteFollowed,
  canvasRoutes,
  initialCanvasTransform,
  onViewStateChange,
  initialCanvasOpen = false,
  initialCanvasView = "normal",
  locales,
  locale = null,
  onLocaleChange,
  restoreViewState,
  skipTransition,
  selectionId,
  onSelectionChange,
  renderEditor,
  renderSettings,
  renderExternalPages,
  editorOverride,
  stage,
  previewSource,
  components,
  sketchPane,
  canvasPinned = false,
  revealPreview = 0,
  assistantSelect,
  sketchpad,
  onSketchPage,
  notice,
  statusNotice,
  floatingNotices = NO_FLOATING_NOTICES,
  initialDismissedNotices,
  renderPlanStatus,
  renderHistory,
  previewStatus,
  history,
  logsPage,
  onOpenLogs,
  onPublish,
  publishSlot,
  onPreview,
  previewHref,
  onSignOut,
  accountError,
  aiEnabled = false,
  proposals,
  aiSlot,
  historyEnabled = false,
  historyActive = false,
  onOpenHistory,
  onOpenValidate,
  upgrade,
  versions,
  installTarget,
  validateActive,
  validateCount,
  onMentionField,
  pendingChangesLoaded = true,
  pendingChangesProgress,
  pendingChangesError = null,
  onSelectValidationError,
  onSelectActivity,
  onNewPage,
  onDuplicatePage,
  onRenamePage,
  onUploadMedia,
  onCompare,
  portalContainer,
  getMediaFileUrl,
  searchContentResults,
  isSearchingContent,
  searchContentLoad,
  onSearchQueryChange,
  onOpenSearchResult,
}: Omit<ShellProps, ShellLiveProps>) {
  const breakpoint = useShellBreakpoint();
  /**
   * Setup mode (`hooks/setupMode.ts`): what the shell draws around the
   * preview while the first version of a new site is built. Moves a handful
   * of times in a visit -- the card closed, the site ready -- never with a
   * write.
   */
  /*
   * Not gated on `aiEnabled`, which is false until the mode and access are
   * known: that would draw the Studio's chrome first, the flash this
   * prevents. Without an assistant nothing answers for the setup, and
   * `ARRIVAL_TIMEOUT_MS` ends the wait.
   */
  const setupChrome = useSetupModeFact(setupChromeOf);
  const setupChromeRef = useRef<SetupChrome>(setupChrome);
  /**
   * Only the preview and the card: while the card is open, and before it is
   * known whether there is one, so the Studio's own chrome never flashes.
   */
  const setupFrameOnly = setupChrome === "card" || setupChrome === "arriving";
  /** Nothing can be written while the first version is built. */
  const setupLocked = setupFrameOnly || setupChrome === "building";
  // Changes once or twice per page at most: when the browser offers to
  // install the Studio, and when it has been.
  const install = useStudioInstall();
  const installGuide = useStudioInstallGuide();
  const installSiteUrl =
    installTarget?.at === "site" ? installTarget.url : null;
  const inProposalForInstall = installTarget?.at === "site";
  const accountInstall = useMemo<ShellInstall | undefined>(() => {
    if (inProposalForInstall) {
      if (installSiteUrl === null || !canInstallStudio()) return undefined;
      return {
        kind: "site",
        host: hostOfUrl(installSiteUrl),
        onOpen: openStudioInstallGuide,
      };
    }
    if (install.kind === "prompt") {
      return { kind: "prompt", install: install.install };
    }
    if (install.kind === "ios") {
      return { kind: "guide", onOpen: openStudioInstallGuide };
    }
    return undefined;
  }, [inProposalForInstall, installSiteUrl, install]);
  const breakpointRef = useRef(breakpoint);
  breakpointRef.current = breakpoint;
  const [requestedPanel, setOpenPanelState] = useState<ShellPanel | null>(
    initialPanel,
  );
  /*
   * None while only the preview and the card are shown: a panel a link
   * asked for (`?setup=…&panel=pages`) is kept, and comes back if the
   * arrival turns out to have no setup mode (`setupChrome`'s effect). Read
   * here rather than cleared, because the first render already has it, and
   * an effect clearing it would draw it once.
   */
  const openPanel = setupFrameOnly ? null : requestedPanel;
  /**
   * The assistant: a PANE of the workspace (`workspaceLayout`), open or not
   * on its own, so opening Pages or Media does not close it. Above a phone
   * it has a column, tabs, a strip or a sheet; on a phone it is one of the
   * panes the bottom bar switches between.
   */
  const [chatOpen, setChatOpen] = useState(false);
  /** Content reopened because setup mode's arrival ended: not a use of it. */
  const contentBackFromSetupRef = useRef(false);
  /**
   * Which pane a phone shows: one at a time, switched from the bottom bar
   * (`PhonePaneBar`). Each stays mounted while it is open -- the page, the
   * sketch, the conversation -- whichever is in front.
   *
   * Starts on the preview when a link says the canvas is open, for the same
   * reason a press of Preview goes there: an opened preview you are not
   * looking at is an odd thing to be given.
   */
  const [phone, setPhone] = useState<{
    pane: PhonePane;
    /**
     * Which of Content and the Preview the phone last showed: while the
     * Assistant or the Sketch is in front, the page waits off to the left as
     * it was left, so coming back slides that one back. Kept with the pane,
     * in the same update, so a batch that passes through the Preview on its
     * way to the Assistant (Build) still leaves it the Preview.
     */
    page: "content" | "preview";
  }>(() => {
    const pane = initialCanvasOpen || setupFrameOnly ? "preview" : "content";
    return { pane, page: pane };
  });
  const phonePane = phone.pane;
  const pagePane = phone.page;
  /** For callbacks that must stay stable. See `openPanelForTour`. */
  const pagePaneRef = useRef(pagePane);
  pagePaneRef.current = pagePane;
  /**
   * A phone's full screen: no top bar, and the pane bar a small row of
   * icons, so the pane in front has the screen (`PhonePaneBar`). Every pane
   * is still one tap away. Only a phone's: wider, it is not offered, and
   * coming back to a phone width starts out of it.
   */
  const [phoneFullScreenOn, setPhoneFullScreen] = useState(false);
  const phoneFullScreen = breakpoint === "mobile" && phoneFullScreenOn;
  useEffect(() => {
    if (breakpoint !== "mobile") setPhoneFullScreen(false);
  }, [breakpoint]);
  const setPhonePane = useCallback(
    (next: SetStateAction<PhonePane>) =>
      setPhone((current) => {
        const pane = typeof next === "function" ? next(current.pane) : next;
        if (pane === current.pane) return current;
        return {
          pane,
          page: pane === "content" || pane === "preview" ? pane : current.page,
        };
      }),
    [],
  );
  /** The phone's Assistant pane in front, opening the assistant if need be. */
  const openAssistantPane = useCallback(() => {
    setChatOpen(true);
    setPhonePane("chat");
  }, [setPhonePane]);
  /*
   * Comment mode turned on from the composer, on a phone: the things to
   * comment on are on the page, so go back to the pane the person came
   * from. Read from the store, so the shell does not render for the mode.
   */
  const comments = useComments();
  /** Renders the shell when the mode turns on or off, for the phone's room. */
  const commenting = useCommentModeOn();
  useEffect(() => {
    if (comments === null) return;
    return comments.mode.subscribe(() => {
      if (!comments.mode.get() || breakpointRef.current !== "mobile") return;
      setPhonePane((pane) => (pane === "chat" ? pagePaneRef.current : pane));
    });
  }, [comments, setPhonePane]);
  /*
   * A tray row's "Go to", on a phone: the editor it navigated has to be the
   * pane in front, or the target is behind the conversation.
   */
  useEffect(() => {
    if (comments === null) return;
    return comments.wentTo.subscribe(() => {
      if (breakpointRef.current === "mobile") setPhonePane("content");
    });
  }, [comments, setPhonePane]);
  /**
   * `setOpenPanel`, with the assistant routed to its pane, so every place
   * that opens it -- the top bar, the pane bar, a field's mention, a
   * restored link -- opens the pane, and on a phone puts it in front.
   */
  const setOpenPanel = useCallback(
    (next: SetStateAction<ShellPanel | null>) =>
      setOpenPanelState((current) => {
        const value = typeof next === "function" ? next(current) : next;
        if (value === "ai") {
          setChatOpen(true);
          if (breakpointRef.current === "mobile") setPhonePane("chat");
          return current === "ai" ? null : current;
        }
        return value;
      }),
    [],
  );
  // A link that names the assistant as its panel: its pane.
  useEffect(() => {
    if (openPanel !== "ai") return;
    setOpenPanelState(null);
    setChatOpen(true);
    if (breakpointRef.current === "mobile") setPhonePane("chat");
  }, [openPanel]);
  /** Whether the assistant is on screen: in its place, or in front on a phone. */
  const assistantOpen =
    aiEnabled &&
    (breakpoint === "mobile" ? chatOpen && phonePane === "chat" : chatOpen);
  /*
   * Dismissed floating notices, by id. In memory: a reload shows them again,
   * which is what a reload is for, and a notice with new words has a new id.
   */
  const [dismissedNotices, setDismissedNotices] = useState<ReadonlySet<string>>(
    () => new Set(initialDismissedNotices),
  );
  const openNotices = floatingNotices.filter(
    (each) => !dismissedNotices.has(each.id),
  );
  const foldedNotices = floatingNotices.filter((each) =>
    dismissedNotices.has(each.id),
  );
  const toggleNotice = (id: string, dismissed: boolean) =>
    setDismissedNotices((current) => {
      const next = new Set(current);
      if (dismissed) next.add(id);
      else next.delete(id);
      return next;
    });
  const [notifications, setNotifications] = useState<ShellNotification[]>(
    data.notifications ?? [],
  );
  const isControlled = selectionId !== undefined;
  const [internalSelection, setInternalSelection] =
    useState<ShellSelection | null>(() =>
      initialSelectionId ? findShellSelection(data, initialSelectionId) : null,
    );
  // In controlled mode the selection is a function of the id and the data, so
  // it follows both: navigation changes the id, and a reload that fills the
  // navigation in resolves an id that could not be resolved on mount.
  const controlledSelection = useMemo(
    () => (selectionId ? findShellSelection(data, selectionId) : null),
    [selectionId, data],
  );
  const selection = isControlled ? controlledSelection : internalSelection;
  const [isExternalPagesOpen, setIsExternalPagesOpen] = useState(false);
  /**
   * How many external URLs want looking at, for the button's badge.
   *
   * Computed here rather than passed in because the shape checks are pure and
   * cheap — they read the URLs and nothing else — and because the button has to
   * say something about what is behind it before anyone opens it. The
   * reachability half is not here: that needs the network, and it only runs
   * when someone presses Check.
   */
  const externalIssueCount = useMemo(() => {
    // Through `toRows`, so this counts exactly what the dialog's own badges,
    // Flagged filter and totals count. Counting the URL checks alone here put
    // a red badge on a row whose entry does not validate while the footer said
    // there was nothing to look at.
    const issues = checkExternalUrls(
      data.externalPages.map((p) => p.url),
      // The project's own policy, the same one the dialog applies. Counting
      // with the wide default under a router narrowed to `https` said there
      // was nothing to look at over a dialog full of flagged `mailto:` rows.
      data.externalSchemes ? { schemes: data.externalSchemes } : {},
    );
    return toRows(data.externalPages, issues).filter(
      (row) => row.status !== "ok",
    ).length;
  }, [data.externalPages, data.externalSchemes]);
  const [isSearchOpen, setIsSearchOpen] = useState(initialSearchOpen);
  // Under the setup's card the preview is all there is, from the first paint.
  const [isCanvasOpen, setIsCanvasOpen] = useState(
    initialCanvasOpen || setupFrameOnly,
  );
  useEffect(() => {
    if (canvasPinned) setIsCanvasOpen(true);
  }, [canvasPinned]);
  const [canvasView, setCanvasView] = useState<CanvasView>(initialCanvasView);
  /**
   * The phone's two panes as `PageWorkspace` knows them: the editor and the
   * page. The other two -- Sketch and the Assistant -- are `Shell`'s own;
   * while one of them is in front, the page is as it was left.
   */
  const workspacePane: WorkspacePane =
    phonePane === "preview"
      ? "canvas"
      : phonePane === "content"
        ? "editor"
        : pagePane === "preview"
          ? "canvas"
          : "editor";
  /**
   * The phone's strip: how far each pane is from the one in front, counting
   * only the panes there are. Content and the Preview are one place on it --
   * they move inside `PageWorkspace`'s own track -- so going from either to
   * the Assistant is one step, with no empty place to slide through.
   */
  const strip = phoneStrip({
    chat: aiEnabled,
    sketch: sketchPane !== undefined,
  });
  const pageOffset = phoneOffset(strip, "content", phonePane);
  const chatOffset = phoneOffset(strip, "chat", phonePane);
  const sketchOffset = phoneOffset(strip, "sketch", phonePane);
  const reducedMotion = usePrefersReducedMotion();
  /** Slides, unless the person asked for less motion or a test for none. */
  const slide = !reducedMotion && !skipTransition;
  const setWorkspacePane = useCallback(
    (next: SetStateAction<WorkspacePane>) =>
      setPhonePane((current) => {
        const pane: WorkspacePane = current === "preview" ? "canvas" : "editor";
        const value = typeof next === "function" ? next(pane) : next;
        if (value === "canvas") return "preview";
        // Off the page means Content only from the page: the assistant or
        // the sketch in front stays in front -- the assistant's own
        // navigation moving the editor must not pull the phone out of the
        // conversation.
        return current === "preview" ? "content" : current;
      }),
    [],
  );
  // The canvas's own position, kept here only so it can be reported outward
  // with the rest of the view state — the canvas owns it.
  const [canvasTransform, setCanvasTransform] =
    useState<CanvasTransform | null>(initialCanvasTransform ?? null);
  /**
   * Adopt a state the history says we are in. Keyed on the epoch alone: the
   * values are what to become, and re-running on them would make this a
   * controlled prop.
   */
  const restoreEpoch = restoreViewState?.epoch;
  const restoreRef = useRef(restoreViewState);
  restoreRef.current = restoreViewState;
  useEffect(() => {
    const restore = restoreRef.current;
    if (restore === undefined) return;
    setIsCanvasOpen(restore.canvasOpen);
    setCanvasView(restore.canvasView);
    // The pane is not in the URL — it is which of two things a phone happens to
    // be showing, not where you are — so it follows the canvas the same way a
    // fresh load does.
    setWorkspacePane(restore.canvasOpen ? "canvas" : "editor");
    /*
     * After the pane, and on a phone it wins: the assistant asked for is the
     * pane in front. Before, the canvas came second and put the Preview in
     * front -- and a Sketchpad holds the canvas open, so its Build, which
     * opens the assistant this way, left the phone on the page instead of
     * the conversation it had just started.
     */
    setOpenPanel(restore.panel);
    if (restore.panel === "ai" && breakpointRef.current === "mobile") {
      setPhonePane("chat");
    }
  }, [restoreEpoch]);
  useEffect(() => {
    onViewStateChange?.({
      // The link carries one panel: the assistant's pane when nothing else
      // is open, so a link to a conversation opens it.
      // On a phone only while it is the pane in front: nothing on a phone
      // closes it, so "open" would otherwise stick to every link and reload.
      panel: openPanel ?? (assistantOpen ? "ai" : null),
      canvasOpen: isCanvasOpen,
      canvasView,
      canvasTransform,
    });
  }, [
    onViewStateChange,
    openPanel,
    assistantOpen,
    isCanvasOpen,
    canvasView,
    canvasTransform,
  ]);
  const [deploymentsOpen, setDeploymentsOpen] = useState(
    initialDeploymentsOpen,
  );
  /*
   * The feed as it comes, unfiltered.
   *
   * The shell used to hold a set of dismissed commit shas and subtract it from
   * the feed. That control existed for a list that grew - the client
   * accumulated every deployment a session had ever seen - and the feed is the
   * last few publishes now, oldest falling off the end on their own. See
   * `mergeCommitsAndDeployments` and `toDeployments`.
   *
   * It never opens itself. It used to, when a commit it had not seen arrived,
   * which made it a second announcement of every publish beside the toast and
   * the summary. The status bar's indicator spins while a publish is on its
   * way; the list is where you look for the detail.
   */
  const deployments = data.deployments;
  const studioIsDeployer = data.studioIsDeployer ?? false;
  const openSearch = useCallback(() => setIsSearchOpen(true), []);
  useGlobalSearchShortcut(openSearch);
  const searchResults = useMemo(() => collectSearchResults(data), [data]);
  /** See `availableDestinations`. */
  const destinations = useMemo(
    () => availableDestinations(data, isLoading),
    [isLoading, data],
  );

  const [isTourOpen, setIsTourOpen] = useState(initialTourOpen);
  /**
   * Whether this browser has already been through the tour.
   *
   * Read once, on mount: it is a per-browser fact rather than shared state, so
   * nothing else can change it underneath us, and reading storage on every
   * render to find out the answer is still the same is not worth a try/catch
   * per frame. Whether the tour is offered at all is `tourEnabled`, which is
   * the PROJECT's answer and arrives as a prop.
   */
  const [tourCompleted, setTourCompleted] = useState(readTourCompleted);
  /** The tour that is open, when it is not the usual one. See `TourRun`. */
  const [tourRun, setTourRun] = useState<TourRun | null>(null);
  /**
   * The same, for callbacks that must not change identity with it: the tour
   * re-runs `onOpenPanel` whenever that does.
   */
  const tourRunRef = useRef<TourRun | null>(null);
  const tourRunSteps = useTourRunSteps(tourRun);
  /**
   * The panel the tour opened to show a step's target, to close when a later
   * step does not need it. See `revealForTour`.
   */
  const tourOpenedPanelRef = useRef<ShellPanel | null>(null);
  const startTour = useCallback((run?: TourRun) => {
    // A tour replaced by another is a tour left part way, and whoever
    // started it -- the assistant, waiting on its answer -- is told so.
    const replaced = tourRunRef.current;
    if (replaced !== null && replaced !== run) {
      replaced.onClose?.({ backToChat: false });
    }
    run?.onStart?.();
    tourRunRef.current = run ?? null;
    setTourRun(run ?? null);
    setIsTourOpen(true);
  }, []);
  /**
   * The tour opening a panel. Stable, because the tour re-runs it whenever the
   * step changes and an identity that changed every render would reopen the
   * panel on every keystroke elsewhere in the shell.
   */
  const openPanelForTour = useCallback(
    (panel: ShellPanel | null | undefined) => {
      /*
       * The assistant's guide asks the person to open things themselves, so
       * it leaves the panels as they have them: closing Pages because the
       * next step is about a row IN Pages would undo the step before. On a
       * phone it still leaves the conversation, which fills the screen.
       */
      if (tourRunRef.current?.from === "assistant" && !panel) {
        if (breakpointRef.current === "mobile") {
          setPhonePane((pane) =>
            pane === "chat" ? pagePaneRef.current : pane,
          );
        }
        return;
      }
      /*
       * Each step shows the one panel it is about, and nothing left over
       * from the step before.
       *
       * The assistant is a PANE rather than a panel (`setOpenPanel` keeps
       * whatever panel was open when it opens one), so on a phone the Data
       * panel stayed open on top of it: the assistant's step outlined a patch
       * of Data. Every other panel goes first.
       *
       * And on a phone the assistant is the whole screen, which closing a
       * panel does not leave: Review, Preview and Publish were explained over
       * the conversation. Any step that is not about it goes back to the page.
       */
      if (panel === "ai") {
        setOpenPanel(null);
        setOpenPanel("ai");
        return;
      }
      setOpenPanel(panel ?? null);
      if (breakpointRef.current === "mobile") {
        setPhonePane((pane) => (pane === "chat" ? pagePaneRef.current : pane));
      }
    },
    [setOpenPanel, setPhonePane],
  );
  /**
   * Leaving the tour, however it was left.
   *
   * Finishing it and abandoning it both count as done, because what this flag
   * decides is whether to GLOW at someone — and having already said no once is
   * the clearest possible answer to that. The tour never becomes unreachable:
   * Quick actions and the Account panel both keep it.
   */
  const closeTour = useCallback(
    (how?: { backToChat: boolean }) => {
      const run = tourRunRef.current;
      tourRunRef.current = null;
      tourOpenedPanelRef.current = null;
      unrevealContentForTourRef.current();
      setTourRevealRow(null);
      setIsTourOpen(false);
      // And its steps with it: they follow the preview (`liveSteps`), and a
      // run kept would render the shell for a card nobody sees. Before
      // `onClose`, which may start another.
      setTourRun(null);
      // A guide the assistant wrote is not the Studio's tour, and having
      // been shown where Publish is says nothing about having seen the rest.
      if (run?.from !== "assistant") {
        setTourCompleted(true);
        writeTourCompleted(true);
        onTourClose?.();
      }
      run?.onClose?.({ backToChat: how?.backToChat === true });
    },
    [onTourClose],
  );
  /** Close `run` from outside the tour: the assistant's Stop. */
  const stopTour = useCallback(
    (run: TourRun) => {
      if (tourRunRef.current === run) closeTour();
    },
    [closeTour],
  );
  /** The shell's own element, which the assistant's guide looks inside. */
  const shellRootRef = useRef<HTMLDivElement>(null);
  const tourTargetsNow = useCallback(
    () =>
      shellRootRef.current === null
        ? []
        : tourTargetsOnScreen(shellRootRef.current),
    [],
  );
  /** The phone's "Back to chat": the tour closes, and the conversation is in front. */
  const backToChatFromTour = useCallback(() => {
    closeTour({ backToChat: true });
    // A panel the guide had them open is drawn over the conversation.
    setOpenPanel(null);
    setChatOpen(true);
    setPhonePane("chat");
  }, [closeTour, setOpenPanel, setPhonePane]);
  /** What a step that moves on by itself watches. See `TourObserved`. */
  /** Every page there is, by source path. See `TourObserved.pages`. */
  const pagePaths = useMemo(() => pageSourcePathsOf(data.pages), [data.pages]);
  const tourObserved = useMemo<Omit<TourObserved, "reviewCount">>(
    () => ({
      selectedPath: selectedCanvasPath ?? null,
      openPanel,
      locale: locale ?? null,
      pages: pagePaths,
    }),
    [selectedCanvasPath, openPanel, locale, pagePaths],
  );
  /** "Do it for me": the same calls the visitor's own clicks make. */
  const tourActions = useMemo<TourActions>(() => {
    const openPath = onSelectCanvasPath
      ? (path: SourcePath) => {
          onSelectCanvasPath(path);
          // As a tap on the page does (`onPicked`): on a phone the field
          // is in the other pane, and opening it without going there
          // leaves the visitor looking at the page it was opened from.
          // And out from under a panel, as picking a row in one does
          // (`select`): the assistant's guide leaves Pages open between
          // steps, and on a phone it covers the field just opened.
          if (breakpoint === "mobile") {
            setWorkspacePane("editor");
            setOpenPanel(null);
          }
        }
      : undefined;
    return {
      ...(openPath ? { openPath } : {}),
      ...(onTourWrite ? { write: onTourWrite } : {}),
      ...(onTourAddPage
        ? {
            /*
             * Never over a page that is there already: the add is an `add`
             * at the page's key, and on an existing key that replaces the
             * page with an empty one. The New page form refuses a taken URL;
             * here the page is opened instead, which is what the step wanted
             * to get to (`hasMovedOn` counts it).
             */
            addPage: (path: SourcePath) => {
              if (pagePaths.has(path)) {
                openPath?.(path);
                return;
              }
              onTourAddPage(path);
            },
          }
        : {}),
      ...(onLocaleChange && locales && locales.length > 0
        ? {
            nextLocale: () => {
              // All languages, then each in turn, as the filter offers them.
              const order: (string | null)[] = [null, ...locales];
              const at = order.indexOf(locale ?? null);
              onLocaleChange(order[(at + 1) % order.length] ?? null);
            },
          }
        : {}),
    };
  }, [
    onSelectCanvasPath,
    breakpoint,
    setOpenPanel,
    onTourWrite,
    onTourAddPage,
    pagePaths,
    onLocaleChange,
    locales,
    locale,
  ]);
  /**
   * A row a tour step is about, for its panel to expand the folders it is
   * in. A fresh object per step, so asking twice for the same row (Back, then
   * Next) still reaches the panel. See `tourReveal.ts`.
   */
  const [tourRevealRow, setTourRevealRow] = useState<{
    page?: string;
    module?: string;
    /** Counts every ask, so the same row asked for again is asked again. */
    nonce: number;
  } | null>(null);
  const tourRevealCount = useRef(0);
  const mediaModulePaths = useMemo(
    () => new Set(data.media.map((gallery) => gallery.moduleFilePath)),
    [data.media],
  );
  const dataModulePaths = useMemo(
    () => new Set(data.data.map((module) => module.moduleFilePath)),
    [data.data],
  );
  const tourModulesRef = useRef({
    media: mediaModulePaths,
    data: dataModulePaths,
  });
  tourModulesRef.current = { media: mediaModulePaths, data: dataModulePaths };
  const tourActionsRef = useRef(tourActions);
  tourActionsRef.current = tourActions;
  const openPanelRef = useRef(openPanel);
  openPanelRef.current = openPanel;
  /**
   * Open whatever a step's target is inside, so it can be seen and
   * outlined: the menu, panel, phone pane or folder it is in, or the page a
   * field is on. Never what the step asks the person to do.
   */
  /**
   * Content switched on and unfolded, for a step about a field: the field is
   * opened in Content, and a folded or switched-off Content shows nothing
   * to ring. Set further down, where the panes are.
   */
  const revealContentForTourRef = useRef<() => void>(() => {});
  /**
   * And its room handed back to the pane beside it once no step needs it:
   * unfolding Content folds the assistant on a narrower screen, and the
   * person was talking to it before the tour.
   */
  const unrevealContentForTourRef = useRef<() => void>(() => {});
  const revealForTour = useCallback(
    (step: TourStep) => {
      const reveal = withoutTheLesson(
        revealFor(step, breakpointRef.current, tourModulesRef.current),
        step.moveOn,
      );
      if (reveal.field === undefined) unrevealContentForTourRef.current();
      /*
       * A panel the tour opened to show the last step's target, and this
       * step does not need, is closed again: the Review sheet a phone's step
       * opened covers the bar the next step points at. One the person
       * opened is theirs, and stays.
       */
      const opened = tourOpenedPanelRef.current;
      if (
        opened !== null &&
        opened !== reveal.panel &&
        openPanelRef.current === opened
      ) {
        setOpenPanel(null);
      }
      tourOpenedPanelRef.current =
        reveal.panel !== undefined && openPanelRef.current !== reveal.panel
          ? reveal.panel
          : null;
      if (reveal.panel) setOpenPanel(reveal.panel);
      if (breakpointRef.current === "mobile" && reveal.pane) {
        setPhonePane(reveal.pane);
      }
      if (reveal.canvas) setIsCanvasOpen(true);
      // Only for this step: a row left asked for would open its folders
      // every time the panel opened again, long after the tour.
      setTourRevealRow(
        reveal.pageRow !== undefined || reveal.moduleRow !== undefined
          ? {
              page: reveal.pageRow,
              module: reveal.moduleRow,
              nonce: ++tourRevealCount.current,
            }
          : null,
      );
      const root = shellRootRef.current;
      if (
        reveal.field !== undefined &&
        root !== null &&
        !isTargetOnScreen(root, undefined, reveal.field)
      ) {
        // Out from under a panel first, at every size: a panel floats over
        // the editor on a tablet as it does on a phone.
        setOpenPanel(null);
        if (breakpointRef.current === "mobile") {
          // Its pane in front, whether or not it has to be opened: a field
          // that was open before the tour is still there, behind the
          // Preview the last step showed.
          setPhonePane("content");
        } else {
          revealContentForTourRef.current();
        }
        // Opened only if it is not on the page at all: one scrolled away is
        // the field the person has open, and the tour scrolls to it
        // (`revealTarget`) rather than changing what they are editing.
        if (!isTargetRendered(root, undefined, reveal.field)) {
          tourActionsRef.current.openPath?.(reveal.field);
        }
      }
    },
    [setOpenPanel, setPhonePane],
  );
  const tourSteps = useMemo(
    () =>
      buildTourSteps
        ? buildTourSteps({ destinations })
        : studioTourSteps({ destinations, mode: mode ?? "unknown", aiEnabled }),
    [buildTourSteps, destinations, mode, aiEnabled],
  );
  /**
   * Whether the tour can be STARTED at all right now.
   *
   * Not while the navigation is loading, and this is not caution: the steps are
   * built from `destinations`, and `availableDestinations` deliberately offers
   * all three while `isLoading` so the rail does not grow icons as data
   * arrives. A tour started in that window is a tour of Pages and Media for a
   * project that turns out to have neither — and the list then SHRINKS under
   * the open tour, which is the stuck state `stepIndex` clamps for.
   */
  const canStartTour = !isLoading;
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStartTour || autoStarted.current || !canStartTour) return;
    autoStarted.current = true;
    startTour(autoStartTour === true ? undefined : autoStartTour);
  }, [autoStartTour, canStartTour, startTour]);
  /**
   * Whether to offer it — the glow, and the button on the empty editor.
   *
   * `tourEnabled` is the project's answer (`studio.tour`), and false means
   * nobody is prompted. Quick actions keeps the tour either way, which is what
   * makes switching the offer off safe rather than destructive.
   */
  const showTourPrompt =
    tourEnabled && !tourCompleted && !isTourOpen && canStartTour;
  /**
   * Opening a panel from deep inside the shell — a row in the publish diff
   * linking to Settings, say. The URL is read once on mount, so an in-app link
   * cannot go through it; see `shellPanelLink`.
   */
  const openPanelFromLink = useCallback((panel: ShellPanel) => {
    setOpenPanel(panel);
  }, []);
  // A panel for a destination this project does not have cannot be opened, and
  // a link that asks for one lands on the editor rather than on an empty panel.
  //
  // Only once the navigation has loaded: until then `destinations` is a
  // placeholder without Settings (`availableDestinations`), and judging by it
  // closed every `?panel=settings` link -- an access request's included --
  // before the project had said whether it has settings.
  useEffect(() => {
    if (
      !isLoading &&
      openPanel !== null &&
      (openPanel === "pages" ||
        openPanel === "media" ||
        openPanel === "settings" ||
        openPanel === "data") &&
      !destinations.includes(openPanel)
    ) {
      setOpenPanel(null);
    }
  }, [openPanel, destinations, isLoading]);
  // Same rule for the assistant, which is not a destination but is just as
  // absent: a `?panel=ai` link into a project without one would otherwise
  // restore an empty panel that nothing can fill.
  //
  // Not by closing it: `aiEnabled` is false until the Studio is connected,
  // too, so closing it here closed every `?panel=ai` link -- and the
  // conversation the `</>` menu carries to a proposal -- before the Studio
  // knew there WAS an assistant. Open stays what the person asked for, and
  // the assistant is shown while there is one (`assistantOpen`, the layout's
  // `aiEnabled && chatOpen`).
  useEffect(() => {
    if (openPanel === "ai" && !aiEnabled) {
      setOpenPanel(null);
    }
  }, [openPanel, aiEnabled, setOpenPanel]);
  // The phone's own sheets. Above a phone the switcher, the proposal's menu and
  // the top bar's buttons are those things, so a sheet left open across a
  // resize - or restored from a link - would be a second copy of them.
  useEffect(() => {
    if (
      (openPanel === "proposals" || openPanel === "changes") &&
      breakpoint !== "mobile"
    ) {
      setOpenPanel(null);
    }
  }, [openPanel, breakpoint]);

  const validationErrorCount = useMemo(
    () => data.validationErrors.reduce((sum, e) => sum + e.count, 0),
    [data.validationErrors],
  );
  const unreadNotifications = useMemo(
    () => notifications.filter((n) => n.unread).length,
    [notifications],
  );
  const markNotificationRead = useCallback(
    (notification: ShellNotification) =>
      setNotifications((current) =>
        current.map((n) =>
          n.id === notification.id ? { ...n, unread: false } : n,
        ),
      ),
    [],
  );
  const markAllNotificationsRead = useCallback(
    () =>
      setNotifications((current) =>
        current.map((n) => ({ ...n, unread: false })),
      ),
    [],
  );

  /**
   * Whether the canvas is on offer.
   *
   * Wherever there is something to put on it, and nothing about the selection.
   * The canvas is a browser pointed at a URL: it does not need a page selected
   * any more than a browser needs one, and with the route bar it can be pointed
   * anywhere. Gating it on the selection meant a project of pure content files
   * could never see its own site, and that editing a settings module — which is
   * exactly when you want to watch a page react — closed the canvas.
   *
   * What a page selection adds is a starting URL and the content on it; both of
   * those degrade on their own, to `/` and to an empty fields view.
   */
  const canCanvas = renderCanvas !== undefined || canvasPage !== undefined;
  /** Whether there is a preview for the Assistant's Select to pick on. */
  // Not while History is in the preview's place: no page to pick on.
  const canPointAssistant =
    assistantSelect !== undefined &&
    isCanvasOpen &&
    canCanvas &&
    history === undefined;
  const assistantPicking =
    canPointAssistant && assistantSelect?.pressed === true;
  // With the preview gone there is nothing to pick on.
  const stopAssistantPicking = assistantSelect?.onPressedChange;
  useEffect(() => {
    if (!canPointAssistant && assistantSelect?.pressed === true) {
      stopAssistantPicking?.(false);
    }
  }, [canPointAssistant, assistantSelect?.pressed, stopAssistantPicking]);
  /**
   * On a phone the preview and the assistant are not on screen together:
   * pressing the Select goes to the page to pick, and the assistant comes
   * back once it has, or once the Select is stopped.
   */
  const backToAssistant = useRef(false);
  const pressAssistantSelect = useCallback(
    (pressed: boolean) => {
      stopAssistantPicking?.(pressed);
      if (pressed && breakpoint === "mobile") {
        backToAssistant.current = true;
        setPhonePane("preview");
      }
    },
    [stopAssistantPicking, breakpoint],
  );
  useEffect(() => {
    if (assistantPicking || !backToAssistant.current) return;
    backToAssistant.current = false;
    setPhonePane("chat");
  }, [assistantPicking]);
  /*
   * Esc stops the Select rather than closing the assistant: the window's
   * capture phase is first to hear it, before the panel's own Esc.
   */
  useEffect(() => {
    if (!assistantPicking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      stopAssistantPicking?.(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [assistantPicking, stopAssistantPicking]);
  /**
   * What the Preview button does.
   *
   * Beside the editor it is a toggle, because the canvas is a region that is
   * either there or not. On a phone it is not: the canvas is the pane next to
   * the editor, and the button is how you get between them — the first press
   * opens the page and goes to it, and every press after that swaps, so the
   * loop is press, look, press, edit, press, look. Leaving is a separate act,
   * with its own X on the workspace strip, because on a phone "take me back to
   * the fields" and "I am done with this page" are not the same intention and
   * were the same button.
   */
  const lastReveal = useRef(revealPreview);
  useEffect(() => {
    if (lastReveal.current === revealPreview) return;
    lastReveal.current = revealPreview;
    setIsCanvasOpen(true);
    if (breakpointRef.current === "mobile") setPhonePane("preview");
  }, [revealPreview]);
  const togglePreview = useCallback(() => {
    if (breakpoint !== "mobile") {
      setIsCanvasOpen((open) => !open);
      return;
    }
    if (!isCanvasOpen) {
      setIsCanvasOpen(true);
      setWorkspacePane("canvas");
      return;
    }
    setWorkspacePane((pane) => (pane === "canvas" ? "editor" : "canvas"));
  }, [breakpoint, isCanvasOpen]);
  // Closing puts the module editor back, so the way out lands where the way
  // in started rather than on whichever view you happened to end on.
  const closeCanvas = useCallback(() => {
    setIsCanvasOpen(false);
    setCanvasView("normal");
    setWorkspacePane("editor");
  }, []);
  // Picking a field on the canvas mentions it in the assistant. It is the same
  // act as the mention button on a field in the editor, so it goes through the
  // same seam — which also means it opens the assistant rather than silently
  // arming it, and that the reference survives the panel not being open yet.
  const attachToChat = useCallback(
    (sourcePath: string) => {
      setOpenPanel("ai");
      onMentionField?.(sourcePath);
    },
    [onMentionField],
  );

  /**
   * What the canvas page is made of, and what the editor is on.
   *
   * Refs, read by the effect below and deliberately NOT among its dependencies.
   * Both change for reasons that are not a move: the page re-reports its
   * elements whenever anything on it shifts, and the edited path changes when
   * you go from one field to the next inside the same module. The effect closes
   * the canvas, so a dependency on either would close a canvas that had been
   * opened deliberately from a data module — which is exactly when you want to
   * watch a page react to a setting.
   *
   * See {@link canvasModulesKey} for why the modules are keyed by a string.
   */
  const modulesKey = useMemo(
    () => canvasModulesKey(canvasPaths),
    [canvasPaths],
  );
  const canvasModules = useMemo(
    () => canvasModulesFromKey(modulesKey),
    [modulesKey],
  );
  const canvasScope = useRef<{
    canvasModules: ReadonlySet<ModuleFilePath>;
    editedPath: SourcePath | null;
  }>({ canvasModules, editedPath: selectedCanvasPath ?? null });
  canvasScope.current = {
    canvasModules,
    editedPath: selectedCanvasPath ?? null,
  };

  /**
   * Moving to something that is not on the page leaves the canvas.
   *
   * The canvas is still offered everywhere — the Preview button does not come
   * and go with the selection. What decides is whether it is still showing the
   * thing being edited; see {@link canvasShowsEditedContent}, which is also
   * where the reason a pick must not close it is written down.
   *
   * Here rather than in `select` below, because a selection is not the only way
   * to move: a breadcrumb, a deep link and a validation error all change the
   * route without going through the navigation panels, and the router module
   * root — which no row stands for — was reachable from the header.
   *
   * Not while the navigation is still loading, where nothing resolves to a row
   * yet and a link that asked for the canvas would have it shut immediately.
   */
  const pinned = useRef(canvasPinned);
  pinned.current = canvasPinned;
  useEffect(() => {
    if (isLoading) return;
    if (pinned.current) return;
    if (
      canvasShowsEditedContent({
        selectionKind: selection?.kind ?? null,
        ...canvasScope.current,
      })
    ) {
      return;
    }
    setIsCanvasOpen(false);
    setCanvasView("normal");
    setWorkspacePane("editor");
  }, [isLoading, selection?.kind]);

  const closePanel = useCallback(() => setOpenPanel(null), [setOpenPanel]);
  const togglePanel = useCallback(
    (panel: ShellPanel) => {
      if (panel === "ai") {
        if (breakpointRef.current !== "mobile") {
          setChatOpen((open) => !open);
        } else if (chatOpen && phonePane === "chat") {
          setPhonePane("content");
        } else {
          setChatOpen(true);
          setPhonePane("chat");
        }
        return;
      }
      setOpenPanel((current) => (current === panel ? null : panel));
    },
    [setOpenPanel, chatOpen, phonePane],
  );
  /** The assistant's own close: its pane goes, and a phone shows Content. */
  const closeAssistant = useCallback(() => {
    setChatOpen(false);
    setPhonePane((pane) => (pane === "chat" ? "content" : pane));
  }, []);
  // On mobile a panel covers the editor, so selecting something has to get
  // the panel out of the way of the thing that was just selected.
  const select = useCallback(
    (next: ShellSelection) => {
      // In controlled mode the owner of the selection decides what happens;
      // keeping a copy here would let the two disagree.
      if (!isControlled) {
        setInternalSelection(next);
      }
      onSelectionChange?.(next);
      if (breakpoint === "mobile") setOpenPanel(null);
    },
    [breakpoint, isControlled, onSelectionChange],
  );

  // A search result can be any kind of item, so it resolves through the same
  // lookup the initial selection uses rather than duplicating the mapping.
  const selectSearchResult = useCallback(
    (result: SearchResult) => {
      const next = findShellSelection(data, result.id);
      if (next) {
        select(next);
        return;
      }
      // A content or recent hit is a path inside a module, which no row can
      // stand for, so it is opened by path instead.
      //
      // A NAVIGATION row that resolves to nothing is a different thing: its id
      // is not a source path, so opening it as one navigates to something that
      // does not exist. `collectSearchResults` no longer offers those rows;
      // this makes the fallback say what it means rather than treat every
      // unresolved id as a path.
      if (result.kind === "content" || result.kind === "recent") {
        onOpenSearchResult?.(result);
      }
    },
    [data, select, onOpenSearchResult],
  );

  /**
   * The destination switcher every navigation panel carries as its subheader.
   *
   * `undefined` on desktop, where the rail is the switcher and a second copy of
   * it inside the panel would be two controls for one choice, and `undefined`
   * for a project with only one destination, where there is nothing to switch
   * between — see `needsNavSwitcher`. It has to be `undefined` rather than a
   * switcher that renders nothing: `FloatingPanel` gives any subheader it is
   * handed its own bordered band.
   */
  const destinationTabs = needsNavSwitcher(breakpoint, destinations) ? (
    <NavSwitcher
      openPanel={openPanel}
      onSelect={setOpenPanel}
      destinations={destinations}
    />
  ) : undefined;
  /*
   * On a phone the navigation sheet also says which project this is: the top
   * bar there has no room for the name, and the menu button that opens this
   * sheet is the way into the project as a whole.
   */
  const navSwitcher =
    breakpoint === "mobile" ? (
      <div className="flex flex-col gap-2">
        <div className="flex min-w-0 items-center">
          {data.admin?.project !== undefined &&
          data.webComponentsUrl !== undefined ? (
            <ProjectSwitcher
              projectName={data.projectName}
              projectHref={data.admin.project}
              webComponentsUrl={data.webComponentsUrl}
              studioMode={data.studioMode}
              breakpoint={breakpoint}
            />
          ) : (
            <ProjectName
              projectName={data.projectName}
              projectHref={data.admin?.project}
            />
          )}
        </div>
        {destinationTabs}
      </div>
    ) : (
      destinationTabs
    );

  /**
   * The editor column: whatever the main pane is showing right now.
   *
   * Named rather than inlined because history renders it as the LEFT half of a
   * split - and the left half has to be the real editor, with its real
   * navigation and its real pending-changes gate, not a second rendering of it
   * that would drift.
   */
  const editorBody =
    breakpoint === "mobile" && stage !== undefined ? (
      stage
    ) : editorOverride ? (
      editorOverride
    ) : selection === null ? (
      <EmptyEditorState
        destinations={destinations}
        /*
         * One of the two places the tour is offered, so it follows the project's
         * setting: with `studio.tour` off nobody is prompted anywhere, and the
         * tour is reached from Quick actions by whoever wants it.
         */
        onStartTour={tourEnabled && canStartTour ? startTour : undefined}
        tourPrompt={showTourPrompt}
      />
    ) : (
      /*
       * Held until the server's pending changes have landed — see
       * `PendingChangesGate`. Around the fields only: the compare and errors
       * views above are their own thing, and neither offers a field to type
       * the wrong value into.
       */
      <PendingChangesGate
        ready={pendingChangesLoaded}
        progress={pendingChangesProgress ?? noProgress}
        fetchError={pendingChangesError}
      >
        {renderEditor ? (
          renderEditor(selection)
        ) : (
          <PageEditor
            title={selection.title}
            urlPath={selection.urlPath}
            sourcePath={selection.sourcePath}
            isDevMode={isDevMode}
            hasDraft={selection.hasDraft}
          />
        )}
      </PendingChangesGate>
    );
  /**
   * The ONE action the phone's bottom bar has room for.
   *
   * On the site that is Publish. In a proposal it is whichever comes next:
   * Save while anything is unsaved (which reads "Fix N" while errors would
   * refuse the save), then Build while the proposal has code its preview does
   * not show yet, then Publish. The rest of them stay one press away behind the
   * caret beside it - see `ChangesSheet`. Showing Build and Save side by side
   * is what pushed Save off the edge of the screen.
   */
  const phoneProposal =
    proposals?.location.kind === "proposal" ? proposals.location : null;
  // Save updates the preview too, where the app offers it: see
  // `TopBarProposals.onSaveAndBuild`.
  const phoneSaveAndBuild =
    proposals?.onBuild !== undefined ? proposals.onSaveAndBuild : undefined;
  // The same rule as `ProposalActionButton`: Save while there is anything
  // to save or update, and Publish once there is not.
  const phoneAction =
    proposals !== undefined && phoneProposal !== null
      ? nextProposalAction(
          phoneProposal,
          proposals.onBuild !== undefined,
          phoneSaveAndBuild !== undefined,
        )
      : null;
  const phonePublishErrors =
    publishRefusingErrors(proposals?.saveBlockedBy, {
      codeMode: proposals?.codeMode?.on === true,
      saveBuilds: phoneSaveAndBuild !== undefined,
    }) ?? undefined;
  const mobilePrimary =
    proposals !== undefined && phoneProposal !== null ? (
      phoneAction === "save" && phoneSaveAndBuild !== undefined ? (
        <ProposalSaveAndBuildButton
          location={phoneProposal}
          onSaveAndBuild={phoneSaveAndBuild}
          // No "Fix N" in code mode: see `ProposalActionButton`.
          blockedBy={
            proposals.codeMode?.on === true
              ? undefined
              : proposals.saveBlockedBy
          }
          className="h-8 min-w-[5rem]"
        />
      ) : phoneAction === "save" ? (
        <ProposalSaveButton
          location={phoneProposal}
          onSave={proposals.onSave}
          blockedBy={proposals.saveBlockedBy}
          className="h-8 min-w-[5rem]"
        />
      ) : phoneAction === "build" && proposals.onBuild !== undefined ? (
        <ProposalBuildButton
          location={phoneProposal}
          onBuild={proposals.onBuild}
          className="h-8"
        />
      ) : (
        <ProposalPublishButton
          location={phoneProposal}
          onPublish={proposals.onPublish}
          blockedBy={phonePublishErrors}
          className="h-8"
        />
      )
    ) : proposals?.loading ? (
      <PublishPlaceholder className="h-8" />
    ) : (
      (publishSlot ?? (
        <LivePublishButton
          onPublish={onPublish ?? (() => undefined)}
          publishState={
            publishState === "idle" && validationErrorCount > 0
              ? "blocked"
              : publishState
          }
          className="h-8"
        />
      ))
    );

  /*
   * The workspace's panes, laid out by `workspaceLayout` above a phone:
   * Content and the preview, and Sketch and the Assistant beside them -- as
   * columns, as tabs sharing one, folded to strips, or on a tablet a sheet
   * over the preview. `recent` decides what keeps its column when not
   * everything fits: what was used last.
   */
  const windowWidth = useWindowWidth();
  const [recentPanes, setRecentPanes] = useState<SidePane[]>([
    "content",
    "chat",
    "sketch",
  ]);
  const [sideFront, setSideFront] = useState<"sketch" | "chat">("chat");
  const usePane = useCallback((pane: SidePane) => {
    setRecentPanes((current) =>
      current[0] === pane
        ? current
        : [pane, ...current.filter((p) => p !== pane)],
    );
    if (pane !== "content") setSideFront(pane);
  }, []);
  const sketchOpen = sketchPane !== undefined;
  /**
   * Content, switched on and off from the top bar (`PaneSwitches`): off, to
   * look at the page alone, or beside the assistant. Going to something to
   * edit opens it again -- a field opened is a field to be seen.
   */
  const [contentOpen, setContentOpen] = useState(() => !setupFrameOnly);
  /** What Content was before the tour unfolded it, to put it back. */
  const contentBeforeTour = useRef<{
    front: "sketch" | "chat";
    open: boolean;
  } | null>(null);
  revealContentForTourRef.current = () => {
    if (
      contentBeforeTour.current === null &&
      (recentPanes[0] !== "content" || !contentOpen)
    ) {
      contentBeforeTour.current = { front: sideFront, open: contentOpen };
    }
    setContentOpen(true);
    usePane("content");
  };
  unrevealContentForTourRef.current = () => {
    const before = contentBeforeTour.current;
    contentBeforeTour.current = null;
    if (before === null) return;
    usePane(before.front);
    if (!before.open) setContentOpen(false);
  };
  /**
   * Whether the stage is shown, while there is one: the Preview switch
   * shows and hides it as it does the page. Shown again each time the
   * stage is chosen.
   */
  const [stageOpen, setStageOpen] = useState(true);
  const hasStage = stage !== undefined;
  useEffect(() => {
    if (hasStage) setStageOpen(true);
  }, [hasStage]);
  useEffect(() => {
    // Under the prompt card there is the preview, and nothing else.
    const now = setupChromeRef.current;
    if (now === "card" || now === "arriving") return;
    setContentOpen(true);
  }, [selectionId]);
  /*
   * Setup mode, as it moves. The card over the preview: the page alone. The
   * card closed, there and then or before a reload: the assistant beside
   * the preview, with the prompt as its first message, and Content behind
   * its switch until the person opens it.
   */
  useEffect(() => {
    const before = setupChromeRef.current;
    setupChromeRef.current = setupChrome;
    if (before === setupChrome) return;
    if (before === "arriving" && setupChrome === "off") {
      /*
       * No setup mode after all: the Studio as it opens without one --
       * Content back, behind an assistant that was asked to be open
       * (`?panel=ai`), which keeps its column as it would have.
       */
      contentBackFromSetupRef.current = true;
      setContentOpen(true);
      // And the preview as it would have opened: the arrival showed it
      // whatever the link said, and on a phone put it in front. An
      // assistant the link asked for keeps the front (`openPanel`'s effect
      // put it there first, in this same commit).
      setIsCanvasOpen(initialCanvasOpen || canvasPinned);
      const page = initialCanvasOpen ? "preview" : "content";
      setPhone((current) => ({
        pane: current.pane === "chat" ? "chat" : page,
        page,
      }));
      return;
    }
    if (setupChrome === "card" || setupChrome === "arriving") {
      if (before === "arriving") return;
      setContentOpen(false);
      setOpenPanelState(null);
      setChatOpen(false);
      if (canCanvas) {
        setIsCanvasOpen(true);
        if (breakpointRef.current === "mobile") setPhonePane("preview");
      }
      return;
    }
    const closed = before === "card";
    const arrivedClosed =
      (before === "off" || before === "arriving") && setupChrome === "building";
    if (!closed && !arrivedClosed) return;
    setContentOpen(false);
    setOpenPanelState(null);
    if (canCanvas) setIsCanvasOpen(true);
    if (aiEnabled) {
      setChatOpen(true);
      if (breakpointRef.current === "mobile") setPhonePane("chat");
    }
  }, [
    setupChrome,
    canCanvas,
    aiEnabled,
    setPhonePane,
    initialCanvasOpen,
    canvasPinned,
  ]);
  const openPanes = useMemo(
    () => ({
      // Under the setup's card there is the preview, and nothing else.
      content: contentOpen && !setupFrameOnly,
      // History and Logs take the preview's place: the column is there
      // either way.
      preview:
        logsPage !== undefined ||
        (stage !== undefined
          ? stageOpen
          : (isCanvasOpen && canCanvas) || history !== undefined),
      // A sketch is about a page, and the stage shows none
      sketch: sketchOpen && stage === undefined,
      chat: aiEnabled && chatOpen && !setupFrameOnly,
    }),
    [
      setupFrameOnly,
      contentOpen,
      isCanvasOpen,
      canCanvas,
      history,
      logsPage,
      sketchOpen,
      aiEnabled,
      chatOpen,
      stage,
      stageOpen,
    ],
  );
  /** The widths the columns were dragged to: see `ColumnDivider`. */
  const [columnWidths, setColumnWidth] = useColumnWidths();
  const placed = useMemo(() => {
    if (breakpoint === "mobile") return null;
    const layout = workspaceLayout({
      width: windowWidth,
      open: openPanes,
      recent: recentPanes,
      front: sideFront,
      narrow: "strips",
      phonePane: "preview",
      widths: columnWidths,
    });
    return layout.kind === "columns" ? placePanes(layout, openPanes) : null;
  }, [
    breakpoint,
    windowWidth,
    openPanes,
    recentPanes,
    sideFront,
    columnWidths,
  ]);
  // A pane that opens is the one in use.
  useEffect(() => {
    if (aiEnabled && chatOpen) usePane("chat");
  }, [aiEnabled, chatOpen, usePane]);
  useEffect(() => {
    if (!contentOpen) return;
    // Back because the arrival ended, not because it was used: the panes
    // keep the order they would have had (`setupChrome`'s effect).
    if (contentBackFromSetupRef.current) {
      contentBackFromSetupRef.current = false;
      return;
    }
    usePane("content");
  }, [contentOpen, usePane]);
  /*
   * The top bar's switches, in the Preview button's place from a tablet up.
   * The last open pane cannot be switched off: a workspace of nothing is no
   * use.
   */
  const switchedOn = {
    content: contentOpen,
    preview: stage !== undefined ? stageOpen : isCanvasOpen && canCanvas,
    sketch: stage === undefined && sketchpad?.open === true,
    chat: aiEnabled && chatOpen,
  };
  const openCount = Object.values(switchedOn).filter(Boolean).length;
  const lastOpen = (pane: keyof typeof switchedOn) =>
    switchedOn[pane] && openCount === 1
      ? "The last open pane stays open"
      : undefined;
  const switches: PaneSwitch[] = [
    {
      pane: "content",
      open: contentOpen,
      onToggle: () => setContentOpen((open) => !open),
      unavailable: lastOpen("content"),
    },
    {
      pane: "preview",
      open: switchedOn.preview,
      onToggle:
        stage !== undefined
          ? () => setStageOpen((open) => !open)
          : togglePreview,
      unavailable:
        stage === undefined && !canCanvas
          ? "There is no page to show for this"
          : lastOpen("preview"),
    },
  ];
  if (sketchpad !== undefined) {
    switches.push({
      pane: "sketch",
      open: sketchpad.open,
      onToggle: sketchpad.onToggle,
      changed: sketchpad.changed,
      unavailable:
        stage !== undefined
          ? "A sketch is about a page, and this view shows none"
          : lastOpen("sketch"),
    });
  }
  if (aiEnabled) {
    switches.push({
      pane: "chat",
      open: chatOpen,
      onToggle: () => togglePanel("ai"),
      unavailable: lastOpen("chat"),
    });
  }
  /*
   * The phone's bottom bar: the panes, one in front at a time. A pane not
   * open yet opens when it is tapped.
   */
  const phonePanes: PhonePaneButton[] = [
    { pane: "content", onShow: () => setPhonePane("content") },
  ];
  if (canCanvas) {
    phonePanes.push({
      pane: "preview",
      onShow: () => {
        setIsCanvasOpen(true);
        setPhonePane("preview");
      },
    });
  }
  if (aiEnabled) {
    phonePanes.push({
      pane: "chat",
      onShow: openAssistantPane,
      badge: <CommentCountBadge />,
    });
  }
  // While a Sketchpad is open it is a pane whether or not there is a way to
  // open one from here.
  if (sketchpad !== undefined || sketchOpen) {
    phonePanes.push({
      pane: "sketch",
      changed: sketchpad?.changed,
      onShow: () => {
        if (sketchpad !== undefined && !sketchpad.open) sketchpad.onToggle();
        setPhonePane("sketch");
      },
    });
  }
  // In the strip's order, whatever order they were added in.
  phonePanes.sort(
    (a, b) => PHONE_ORDER.indexOf(a.pane) - PHONE_ORDER.indexOf(b.pane),
  );
  /** What waits in the activity: unread notifications and errors. */
  const activityCount =
    (data.notifications === undefined ? 0 : unreadNotifications) +
    validationErrorCount;
  const paneSwitches =
    breakpoint === "mobile" ? undefined : (
      <PaneSwitches
        roomy={windowWidth >= 1500}
        onPreview={onPreview ?? (() => undefined)}
        previewHref={previewHref}
        switches={switches}
        previewSource={previewSource}
      />
    );
  useEffect(() => {
    if (!sketchOpen) {
      // Closed while in front on a phone: Content takes its place.
      setPhonePane((pane) => (pane === "sketch" ? "content" : pane));
      return;
    }
    usePane("sketch");
    // The sketch is about a page, and the preview is where it is shown.
    if (canCanvas) setIsCanvasOpen(true);
    if (breakpointRef.current === "mobile") setPhonePane("sketch");
  }, [sketchOpen, usePane, canCanvas]);
  /**
   * Whether the assistant has a place on screen above a phone. On a phone it
   * is always laid out, on the strip of panes (`phoneTrack`).
   */
  const assistantPlaced = chatOpen && placed !== null && placed.chat !== null;
  const columnPlanStatus =
    breakpoint === "desktop" ? null : (renderPlanStatus?.("column") ?? null);
  const editorColumn = (
    <HeadingToolsProvider
      value={
        breakpoint === "mobile" &&
        locales !== undefined &&
        onLocaleChange !== undefined ? (
          <LocaleFilter
            locales={locales}
            value={locale}
            onChange={onLocaleChange}
          />
        ) : null
      }
    >
      {columnPlanStatus === null ? null : (
        <div className="mb-3">{columnPlanStatus}</div>
      )}
      {/* On a phone the floating notices are here, not floating. */}
      {breakpoint === "mobile" && floatingNotices.length > 0 && (
        <div className="mb-6 flex flex-col gap-3">
          {floatingNotices.map((each) => (
            <Fragment key={each.id}>{each.content}</Fragment>
          ))}
        </div>
      )}
      {notice === undefined || notice === null ? null : (
        <div className="mb-6">{notice}</div>
      )}
      {setupLocked && <BeingBuiltNote />}
      {editorBody}
    </HeadingToolsProvider>
  );

  return (
    <ShellPanelProvider openPanel={openPanelFromLink}>
      {/*
       * Setup mode: no field anywhere in the Studio can be written while the
       * first version is built -- the editor, On this page, Settings, an
       * editor override. Writes made some other way are refused where they
       * are made (`useAddPatch`).
       */}
      <SetupHold held={setupLocked}>
        <ShellTourProvider
          start={startTour}
          stop={stopTour}
          targetsOnScreen={tourTargetsNow}
        >
          <div
            ref={shellRootRef}
            data-mode={theme}
            className="relative w-full overflow-clip bg-bg-canvas text-fg-primary font-sans"
            // The theme travels with `data-mode`: everything below draws its brand
            // tokens out of these custom properties. See `ValThemeProvider`.
            style={{
              height: "100svh",
              ...themeStyle,
              // Where the phone's panes start and end: see `PHONE_TOP`.
              ...(breakpoint === "mobile"
                ? phoneInsets(phoneFullScreen, commenting)
                : {}),
            }}
          >
            <CommentMode
              phone={breakpoint === "mobile"}
              phoneFullScreen={phoneFullScreen}
              onOpenAssistant={aiEnabled ? openAssistantPane : undefined}
            />
            {/*
             * Everything the editor works in, which a docked assistant moves out
             * from under it rather than covering: the editor column, the canvas,
             * or the Sketchpad's panes.
             */}
            <div
              className="absolute inset-0"
              // On a phone, while the Assistant or the Sketch is in front: slid
              // off to the left, as it was left (`phoneTrack`).
              {...(breakpoint === "mobile" && pageOffset !== 0
                ? { inert: true, "aria-hidden": true }
                : {})}
              style={
                breakpoint === "mobile"
                  ? phoneSlideStyle(pageOffset, { gap: 0, animate: slide })
                  : placed !== null && placed.rightWidth > 0
                    ? { right: placed.rightWidth }
                    : undefined
              }
            >
              <PageWorkspace
                breakpoint={breakpoint}
                page={canCanvas ? canvasPage : undefined}
                renderCanvas={canCanvas ? renderCanvas : undefined}
                canvasPaths={canCanvas ? canvasPaths : undefined}
                onSelectCanvasPath={onSelectCanvasPath}
                selectedCanvasPath={selectedCanvasPath}
                editingCanvasPath={canCanvas ? editingCanvasPath : undefined}
                selectMode={selectMode}
                onSelectModeChange={canCanvas ? onSelectModeChange : undefined}
                canvasRoute={canCanvas ? canvasRoute : undefined}
                onCanvasRouteChange={onCanvasRouteChange}
                onCanvasRouteFollowed={onCanvasRouteFollowed}
                canvasRoutes={canvasRoutes}
                initialTransform={initialCanvasTransform}
                onTransformChange={setCanvasTransform}
                isCanvasOpen={isCanvasOpen && canCanvas}
                onCloseCanvas={closeCanvas}
                view={canvasView}
                onViewChange={setCanvasView}
                pane={workspacePane}
                onPaneChange={setWorkspacePane}
                isDevMode={isDevMode}
                onAttachToChat={aiEnabled ? attachToChat : undefined}
                skipTransition={skipTransition}
                previewStatus={previewStatus}
                replacePreview={
                  breakpoint !== "mobile" && logsPage !== undefined ? (
                    logsPage
                  ) : breakpoint !== "mobile" &&
                    stage !== undefined &&
                    stageOpen ? (
                    <div className="h-full min-h-0" data-val-pane="components">
                      {stage}
                    </div>
                  ) : breakpoint !== "mobile" && history !== undefined ? (
                    <HistoryInPreviewsPlace label={history.label}>
                      {history.past}
                    </HistoryInPreviewsPlace>
                  ) : undefined
                }
                contentPlacement={placed?.content}
                onContentWidthChange={(width) =>
                  setColumnWidth(["content"], width)
                }
                contentWidthMax={
                  placed?.content.kind === "column"
                    ? placed.content.width + placed.slack
                    : undefined
                }
                codeMode={assistantSelect?.codeMode === true}
                setup={
                  setupFrameOnly
                    ? { kind: "bare" }
                    : setupChrome === "building" || setupChrome === "ready"
                      ? {
                          kind: "pill",
                          pill: <SetupBuildPill />,
                          neutral: setupChrome === "building",
                        }
                      : undefined
                }
                onUseContent={() => usePane("content")}
                // A pick opened a field in Content: switched off, it is switched
                // on, and folded, it is used, which is what unfolds it.
                onRevealContent={() => {
                  setContentOpen(true);
                  usePane("content");
                }}
                // Closing Content's sheet hands its room back to the pane
                // beside it -- or, with none open, switches Content off, since
                // there is nothing to fold it behind (the top bar's switch
                // brings it back).
                onFoldContent={() => {
                  const shown: Record<"sketch" | "chat", boolean> = {
                    sketch: sketchOpen,
                    chat: aiEnabled && chatOpen,
                  };
                  const other = sideFront === "sketch" ? "chat" : "sketch";
                  if (shown[sideFront]) usePane(sideFront);
                  else if (shown[other]) usePane(other);
                  else setContentOpen(false);
                }}
                isAssistantPicking={assistantPicking}
                onStopAssistantPicking={
                  assistantPicking
                    ? () => stopAssistantPicking?.(false)
                    : undefined
                }
              >
                {/*
                 * The editor column, built once and then either rendered on its own
                 * or handed to `renderHistory` as the left half. Built once because
                 * the alternative - the same tree written twice, in two branches -
                 * is the shape where the two quietly stop matching.
                 */}
                {breakpoint !== "mobile" && history !== undefined
                  ? history.now(editorColumn)
                  : renderHistory
                    ? renderHistory(editorColumn, breakpoint)
                    : editorColumn}
              </PageWorkspace>
            </div>

            {/*
             * The Sketch pane, mounted for as long as a sketchpad is open and
             * placed rather than moved: a sketch keeps its caret, its undo and
             * what is not saved yet only while it stays where it is in the tree.
             * Hidden, not unmounted, while it is folded or behind the
             * Assistant's tab.
             */}
            {sketchPane !== undefined && (
              <div
                data-val-pane="sketch"
                onPointerDownCapture={() => usePane("sketch")}
                {...(breakpoint === "mobile" && sketchOffset !== 0
                  ? { inert: true, "aria-hidden": true }
                  : {})}
                className={cn(
                  "absolute flex flex-col gap-2",
                  breakpoint === "mobile"
                    ? // A phone's pane: below the top bar, above the pane bar,
                      // beside the others on the phone's strip (`phoneTrack`).
                      "inset-x-3"
                    : cn(
                        "top-20 bottom-14",
                        placed?.sketch == null && "hidden",
                        placed?.sketch?.sheet === true && "z-window",
                      ),
                )}
                style={
                  breakpoint === "mobile"
                    ? {
                        top: PHONE_TOP,
                        bottom: PHONE_BOTTOM,
                        ...phoneSlideStyle(sketchOffset, {
                          gap: PHONE_PANE_GAP,
                          animate: slide,
                        }),
                      }
                    : placed?.sketch != null
                      ? {
                          right: GUTTER + placed.sketch.right,
                          width: placed.sketch.width,
                        }
                      : undefined
                }
              >
                <div
                  className={cn(
                    "min-h-0 flex-1",
                    placed?.sketch?.sheet === true && "rounded-lg shadow-2xl",
                  )}
                >
                  {/* In the sketch's own header, beside Build: see `PaneTabs`. */}
                  <PaneTabsProvider
                    tabs={
                      placed?.sketch?.tabs != null ? (
                        <SideTabs
                          tabs={placed.sketch.tabs}
                          front="sketch"
                          onChange={usePane}
                        />
                      ) : null
                    }
                  >
                    {sketchPane}
                  </PaneTabsProvider>
                </div>
              </div>
            )}
            {/*
             * The left edge of Sketch's column and of the Assistant's, to drag
             * them wider or narrower. The preview gives and takes the room, and
             * stops a drag at its minimum. A column the two share as tabs is one
             * column, so it has one edge, and its width is both of theirs.
             */}
            {placed !== null &&
              RESIZABLE_SIDES.map((pane) => {
                const column = placed[pane];
                if (column === null || column.sheet) return null;
                const panes = column.tabs ?? [pane];
                return (
                  <ColumnDivider
                    key={pane}
                    label={
                      panes.length === 2
                        ? "Resize Sketch and the Assistant"
                        : pane === "sketch"
                          ? "Resize Sketch"
                          : "Resize the Assistant"
                    }
                    edge="left"
                    width={column.width}
                    min={RESIZE_MIN[pane]}
                    max={column.width + placed.slack}
                    onResize={(width) => setColumnWidth(panes, width)}
                    onReset={() => setColumnWidth(panes, null)}
                    // In the gap left of the column, the line in its middle.
                    className="absolute top-20 bottom-14 z-hover"
                    style={{
                      right: GUTTER + column.right + column.width + GAP / 2 - 6,
                    }}
                  />
                );
              })}
            {placed?.strips.map((strip) => (
              <PaneStrip
                key={strip.panes.join(",")}
                panes={strip.panes}
                style={{ right: GUTTER + strip.right, width: strip.width }}
                onUse={usePane}
              />
            ))}

            {breakpoint === "desktop" && !setupFrameOnly && (
              <LiveLeftRail
                openPanel={openPanel}
                onSelect={togglePanel}
                destinations={destinations}
                user={data.user}
                accountError={accountError}
                logo={data.logo}
                isLoading={isLoading}
                components={components}
              />
            )}

            {setupFrameOnly && (
              <SetupTopBar
                projectName={data.projectName}
                user={data.user}
                logo={data.logo}
              />
            )}
            {/* Full screen on a phone is the pane without the bars around it. */}
            {!phoneFullScreen && !setupFrameOnly && (
              <LiveTopBar
                breakpoint={breakpoint}
                firstVersionBuilding={setupChrome === "building"}
                projectName={data.projectName}
                projectHref={data.admin?.project}
                webComponentsUrl={data.webComponentsUrl}
                studioMode={data.studioMode}
                logo={data.logo}
                openPanel={openPanel}
                aiOpen={assistantOpen}
                onTogglePanel={togglePanel}
                // The menu button opens the first destination this project has, which
                // is Pages wherever there is one — but a project with no routes has to
                // land somewhere that exists.
                onOpenMenu={() => setOpenPanel(destinations[0] ?? "account")}
                onOpenSearch={openSearch}
                locales={locales}
                locale={locale}
                onLocaleChange={onLocaleChange}
                unreadNotifications={
                  data.notifications === undefined
                    ? undefined
                    : unreadNotifications
                }
                // The rail owns the account wherever it is shown. Passing the user
                // here too would put the same avatar in two corners of one screen.
                user={breakpoint === "desktop" ? undefined : data.user}
                // The rail carries the mark on desktop; below that the top bar owns the
                // account, so it owns the mark — and has to put a button there at all,
                // since a failed load means there is no avatar to hang it on.
                accountError={
                  breakpoint === "desktop" ? undefined : accountError
                }
                isLoading={isLoading}
                aiEnabled={aiEnabled}
                sketchpad={sketchpad}
                proposals={proposals}
                planStatus={
                  breakpoint === "desktop"
                    ? renderPlanStatus?.("top-bar")
                    : undefined
                }
                historyEnabled={historyEnabled}
                historyActive={historyActive}
                onOpenHistory={onOpenHistory}
                onOpenValidate={onOpenValidate}
                upgrade={upgrade}
                validateActive={validateActive}
                validateCount={validateCount}
                onPreview={onPreview ?? (() => undefined)}
                previewHref={previewHref}
                onToggleCanvas={canCanvas ? togglePreview : undefined}
                isCanvasOpen={isCanvasOpen}
                paneSwitches={paneSwitches}
                phoneActions={
                  <>
                    {/* The tour's Publish step points here on a phone. */}
                    <span data-val-tour="publish" className="inline-flex">
                      {mobilePrimary}
                    </span>
                    <button
                      type="button"
                      aria-label="More for these changes"
                      aria-pressed={openPanel === "changes"}
                      onClick={() => togglePanel("changes")}
                      className="grid h-8 w-7 shrink-0 place-items-center rounded-md text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
                    >
                      <ChevronDown size={15} />
                    </button>
                  </>
                }
                accountDot={activityCount > 0}
                onPublish={onPublish ?? (() => undefined)}
                publishSlot={publishSlot}
                onCompare={onCompare}
                publishState={
                  publishState === "idle" && validationErrorCount > 0
                    ? "blocked"
                    : publishState
                }
              />
            )}

            {setupFrameOnly ? null : breakpoint === "mobile" ? (
              <PhonePaneBar
                panes={phonePanes}
                shown={phonePane}
                fullScreen={phoneFullScreen}
                onFullScreenChange={setPhoneFullScreen}
                attention={activityCount > 0}
              />
            ) : (
              <LiveStatusBar
                breakpoint={breakpoint}
                mode={mode}
                autoSave={autoSave}
                onAutoSaveChange={onAutoSaveChange}
                branch={data.branch}
                unsavedInProposal={
                  proposals?.location.kind === "proposal"
                    ? proposals.location.unsaved
                    : 0
                }
                deployments={deployments}
                studioIsDeployer={studioIsDeployer}
                publishIndicator={publishIndicator}
                deploymentsOpen={deploymentsOpen}
                onDeploymentsOpenChange={setDeploymentsOpen}
                notice={
                  setupChrome === "building" ? (
                    <SetupStatusNotice />
                  ) : statusNotice === undefined &&
                    foldedNotices.length === 0 ? (
                    statusNotice
                  ) : (
                    <>
                      {foldedNotices.map((each) => (
                        <FoldedNoticeChip
                          key={each.id}
                          notice={each}
                          onOpen={() => toggleNotice(each.id, false)}
                        />
                      ))}
                      {statusNotice}
                    </>
                  )
                }
              />
            )}
            {breakpoint !== "mobile" && !setupFrameOnly && (
              <FloatingNotices
                notices={openNotices}
                onDismiss={(id) => toggleNotice(id, true)}
                // Above the status bar, at the right edge the bar ends at.
                className="bottom-14 right-3"
              />
            )}

            {openPanel === "pages" && (
              <PagesPanel
                breakpoint={breakpoint}
                pages={data.pages}
                externalPages={data.externalPages}
                selectedId={selection?.id ?? null}
                // A row with no source path is a path segment rather than a page —
                // `/blog` existing because `/blog/why-val` does. Clicking it expands
                // it; there is nothing to open.
                onSelectPage={(page) => {
                  const next = toPageSelection(page);
                  if (next) select(next);
                }}
                onOpenExternalPages={
                  renderExternalPages
                    ? () => setIsExternalPagesOpen(true)
                    : undefined
                }
                externalIssueCount={externalIssueCount}
                externalPagesLoading={data.externalPagesLoading}
                onNewPage={onNewPage ?? (() => undefined)}
                onDuplicatePage={onDuplicatePage}
                onRenamePage={onRenamePage}
                revealUrl={tourRevealRow?.page ?? null}
                revealNonce={tourRevealRow?.nonce ?? 0}
                onSketchPage={onSketchPage}
                // Only where a route accepts one. A project of static routes has no
                // key to invent, so there is nothing for a New page button to do.
                newPage={onNewPage ? data.newPage : undefined}
                onClose={closePanel}
                navSwitcher={navSwitcher}
                isLoading={isLoading}
                loadError={loadError}
              />
            )}

            {isExternalPagesOpen &&
              renderExternalPages?.({
                close: () => setIsExternalPagesOpen(false),
                onSelectExternalPage: (page) => {
                  const next = toExternalSelection(page);
                  if (next) select(next);
                },
                breakpoint,
              })}

            {openPanel === "media" && (
              <MediaPanel
                breakpoint={breakpoint}
                media={data.media}
                selectedId={selection?.id ?? null}
                onSelect={(gallery) => select(toMediaSelection(gallery))}
                onSelectFile={(gallery, file) =>
                  select({
                    kind: "media",
                    // The file's own entry, so the editor opens that one rather than
                    // the whole gallery.
                    id: file.sourcePath,
                    title: file.ref.split("/").pop() ?? file.ref,
                    urlPath: servedPath(gallery.dir),
                    sourcePath: file.sourcePath,
                  })
                }
                getFileUrl={getMediaFileUrl}
                // The panel asks which gallery; it used to guess from the selection,
                // so the button did nothing at all unless a gallery happened to be
                // open — which is most of the time.
                onUpload={onUploadMedia}
                onClose={closePanel}
                navSwitcher={navSwitcher}
                isLoading={isLoading}
                loadError={loadError}
              />
            )}

            {openPanel === "data" && (
              <DataPanel
                breakpoint={breakpoint}
                data={data.data}
                selectedId={selection?.id ?? null}
                revealNonce={tourRevealRow?.nonce ?? 0}
                revealId={
                  tourRevealRow?.module === undefined
                    ? null
                    : (data.data.find(
                        (module) =>
                          module.moduleFilePath === tourRevealRow.module,
                      )?.id ?? null)
                }
                onSelect={(module) => select(toDataSelection(module))}
                onClose={closePanel}
                navSwitcher={navSwitcher}
                isLoading={isLoading}
                loadError={loadError}
              />
            )}

            {openPanel === "settings" && (
              <SettingsPanel
                breakpoint={breakpoint}
                onClose={closePanel}
                navSwitcher={navSwitcher}
                isLoading={isLoading}
                loadError={loadError}
              >
                {renderSettings ? renderSettings() : <NoSettingsModule />}
              </SettingsPanel>
            )}

            <InstallAppGuide
              guide={installGuide}
              install={install}
              ios={isIosSafari()}
              siteUrl={inProposalForInstall ? installSiteUrl : null}
              iconSrc={studioAppIosIconSrc()}
              onClose={closeStudioInstallGuide}
              portalContainer={portalContainer}
            />
            {openPanel === "account" && (
              <AccountPanel
                breakpoint={breakpoint}
                // The status bar is not shown on a phone; this sheet is. Acting
                // on the notice closes the sheet, so what it brings back (the card
                // above the editor) is in view rather than underneath.
                notice={
                  breakpoint === "mobile" && statusNotice ? (
                    <div onClick={closePanel}>{statusNotice}</div>
                  ) : undefined
                }
                mode={mode}
                user={data.user}
                accountError={accountError}
                theme={theme}
                onThemeChange={onThemeChange}
                admin={data.admin}
                autoSave={autoSave}
                onAutoSaveChange={onAutoSaveChange}
                branch={data.branch}
                /**
                 * No deploy feed in dev.
                 *
                 * Running against the working copy on disk there is nothing to
                 * publish to, so the section could only ever say "nothing published
                 * yet" — a heading and an explanation for something that will never
                 * happen here. The status bar already applies this rule to its own
                 * feed (`mode === "http"`); the panel was missed.
                 */
                deployments={mode === "fs" ? undefined : deployments}
                onOpenLogs={
                  onOpenLogs
                    ? () => {
                        closePanel();
                        onOpenLogs();
                      }
                    : undefined
                }
                // Passed through as-is: absent means there is no session to end, and
                // the panel then shows no Sign out button rather than a dead one.
                onSignOut={onSignOut}
                onStartTour={
                  breakpoint === "mobile" && canStartTour
                    ? startTour
                    : undefined
                }
                upgrade={breakpoint === "mobile" ? upgrade : undefined}
                versions={versions}
                install={accountInstall}
                activity={
                  breakpoint === "mobile"
                    ? {
                        count: activityCount,
                        onOpen: () => setOpenPanel("notifications"),
                      }
                    : undefined
                }
                members={
                  breakpoint === "mobile" &&
                  orgOfProject(data.projectName) !== null &&
                  data.admin?.project !== undefined &&
                  data.webComponentsUrl !== undefined ? (
                    <ProjectMembersButton
                      variant="row"
                      projectName={data.projectName}
                      projectHref={data.admin.project}
                      webComponentsUrl={data.webComponentsUrl}
                      studioMode={data.studioMode}
                      breakpoint={breakpoint}
                    />
                  ) : undefined
                }
                onClose={closePanel}
                // Not on a phone: the account is not a destination, and its sheet
                // carrying the destination tabs made it a second navigation menu
                // beside the one behind the menu button.
                navSwitcher={breakpoint === "mobile" ? undefined : navSwitcher}
              />
            )}

            {breakpoint === "mobile" && logsPage !== undefined && (
              // No preview column on a phone to put it in: the whole screen,
              // with the page's own way back.
              <div className="fixed inset-0 z-overlay bg-bg-primary p-2">
                {logsPage}
              </div>
            )}

            {openPanel === "utility" && (
              <LiveUtilityPanel
                breakpoint={breakpoint}
                validationErrors={data.validationErrors}
                onSelectValidationError={
                  onSelectValidationError ?? (() => undefined)
                }
                // Both quick actions are shortcuts to the panel that owns the flow:
                // the route picker and the gallery picker live there, and a second
                // copy of either would be a second set of rules for what a URL or a
                // directory may be.
                onNewPage={() => setOpenPanel("pages")}
                onUploadMedia={() => setOpenPanel("media")}
                destinations={destinations}
                onOpenAI={aiEnabled ? () => setOpenPanel("ai") : undefined}
                onCompare={onCompare}
                // The tour's permanent home, whatever the project's setting says —
                // but not until the destinations it is built from are the real ones.
                onStartTour={canStartTour ? startTour : undefined}
                portalContainer={portalContainer}
                onSelectActivity={onSelectActivity ?? (() => undefined)}
                onClose={closePanel}
              />
            )}

            {/*
             * Mounted for as long as the studio is, and merely hidden when dismissed.
             * Everything else here comes and goes with `openPanel`; the assistant
             * cannot, because closing it would drop a turn in flight — see `hidden`
             * on `FloatingPanel`.
             */}
            {/*
             * On a phone the Assistant's Select is in a sheet that is out of the
             * way while it picks, so its pressed state is said here, over the
             * page it is picking on, with the way out.
             */}
            {breakpoint === "mobile" && assistantPicking && (
              <PointingPill
                codeMode={assistantSelect?.codeMode === true}
                onCancel={() => stopAssistantPicking?.(false)}
              />
            )}
            {aiEnabled && (
              <AIChatPanel
                breakpoint={breakpoint}
                // On a phone always there, on the phone's strip beside the
                // others, so it slides in and out like them (`phoneTrack`).
                hidden={breakpoint === "mobile" ? false : !assistantPlaced}
                phoneOffset={chatOffset}
                phoneAnimate={slide}
                docked={placed?.chat != null && !placed.chat.sheet}
                // As wide as its column: the layout's, which a drag of its
                // edge sets.
                width={placed?.chat?.width}
                // While pointing, a click on the page is a pick, not a click
                // outside the panel that closes it.
                // Commenting too: a click on the page is a target.
                modal={!assistantPicking && !commenting}
                // A sheet over the preview folds back to its strip when closed,
                // handing its room back to the page; a column closes.
                onClose={
                  // With Content switched off there is nothing to fold back
                  // to, so the X closes it.
                  placed?.chat?.sheet === true && contentOpen
                    ? () => usePane("content")
                    : closeAssistant
                }
                onUse={() => usePane("chat")}
                headerEnd={
                  placed?.chat?.tabs != null ? (
                    <SideTabs
                      tabs={placed.chat.tabs}
                      front="chat"
                      onChange={usePane}
                    />
                  ) : undefined
                }
                headerStart={
                  canPointAssistant && assistantSelect !== undefined ? (
                    <SelectButton
                      selectFor="assistant"
                      pressed={assistantPicking}
                      onPressedChange={pressAssistantSelect}
                      codeMode={assistantSelect.codeMode}
                      unavailable={assistantSelect.unavailable}
                    />
                  ) : undefined
                }
              >
                {aiSlot ?? <NoAssistantConfigured />}
              </AIChatPanel>
            )}
            {/* Setup mode: the person's prompt, over the preview. */}
            {setupFrameOnly && <SetupPromptCard />}
            <SetupModeDriver />

            {openPanel === "notifications" &&
              (breakpoint === "mobile" ? (
                <LiveActivitySheet
                  breakpoint={breakpoint}
                  notifications={
                    data.notifications === undefined ? undefined : notifications
                  }
                  onSelectNotification={markNotificationRead}
                  onMarkAllRead={markAllNotificationsRead}
                  validationErrors={data.validationErrors}
                  onSelectValidationError={
                    onSelectValidationError ?? (() => undefined)
                  }
                  onOpenValidate={onOpenValidate}
                  onSelectActivity={onSelectActivity ?? (() => undefined)}
                  onOpenHistory={historyEnabled ? onOpenHistory : undefined}
                  onClose={closePanel}
                />
              ) : (
                <NotificationsPanel
                  breakpoint={breakpoint}
                  notifications={notifications}
                  onSelect={markNotificationRead}
                  onMarkAllRead={markAllNotificationsRead}
                  onClose={closePanel}
                />
              ))}

            {openPanel === "proposals" && proposals !== undefined && (
              <ProposalSheet
                breakpoint={breakpoint}
                proposals={proposals}
                onClose={closePanel}
              />
            )}

            {openPanel === "changes" && (
              <LiveChangesSheet
                breakpoint={breakpoint}
                proposals={proposals}
                onCompare={onCompare}
                portalContainer={portalContainer}
                onClose={closePanel}
              />
            )}

            {/*
             * Not while the tour is open: one card at a time, and on a phone the
             * two were stacked on top of each other. The tour is started from it,
             * so it is back the moment the tour is left.
             */}
            {!isTourOpen && renderDemoBanner?.(startTour)}

            {isTourOpen && (
              <LiveStudioTour
                // A new run starts at its first step, even in place of another.
                key={tourRun === null ? "studio" : tourRunKey(tourRun)}
                steps={tourRunSteps ?? tourSteps}
                onFinish={tourRun?.onFinish}
                onClose={closeTour}
                onOpenPanel={openPanelForTour}
                onReveal={revealForTour}
                onStepEnd={tourRun?.onStepEnd}
                onStepChange={tourRun?.onStepChange}
                from={tourRun?.from}
                startAt={tourRun?.startAt}
                endButton={tourRun?.endButton}
                onBackToChat={
                  tourRun?.from === "assistant" && breakpoint === "mobile"
                    ? backToChatFromTour
                    : undefined
                }
                // The assistant's guide asks the person to DO things, as the
                // demo's does, so the Studio stays usable under it.
                look={tourRun?.from === "assistant" ? "ring" : tourLook}
                observed={tourObserved}
                act={tourActions}
                onHighlightPage={onTourHighlightPage}
              />
            )}

            {isSearchOpen && (
              <LiveGlobalSearch
                results={searchResults}
                contentResults={searchContentResults}
                isSearchingContent={isSearchingContent}
                contentLoad={searchContentLoad}
                onQueryChange={onSearchQueryChange}
                onSelect={(result) => {
                  setIsSearchOpen(false);
                  selectSearchResult(result);
                }}
                onClose={() => setIsSearchOpen(false)}
              />
            )}
          </div>
        </ShellTourProvider>
      </SetupHold>
    </ShellPanelProvider>
  );
});

/**
 * One page row as a selection, or null when the row cannot be opened.
 *
 * Every selection carries the source path the navigation data gave it. Nothing
 * here derives a path from a URL: which module serves `/blog/why-val` is the
 * router's answer, not a string the shell can build.
 */
/**
 * The assistant panel with no assistant behind it.
 *
 * Only reachable where the shell is rendered without `aiSlot` — a story, a
 * preview — because the app hides every way in when the project has no
 * assistant configured. It says so rather than showing a composer: this panel
 * used to hold a stand-in chat that echoed what you typed and called no tools,
 * which looked exactly like a working assistant and was not one.
 */
function NoAssistantConfigured() {
  return (
    <p className="p-4 text-xs text-fg-secondary-alt">
      No assistant is configured for this project.
    </p>
  );
}

function toPageSelection(
  page: ShellData["pages"][number],
): ShellSelection | null {
  if (page.sourcePath === undefined) return null;
  return {
    kind: "page",
    id: page.id,
    title: page.name,
    urlPath: page.urlPath,
    sourcePath: page.sourcePath,
    hasDraft: page.hasDraft,
    isTracked: page.isTracked,
  };
}

function toExternalSelection(page: ShellExternalPage): ShellSelection | null {
  if (page.sourcePath === undefined) return null;
  return {
    kind: "external",
    id: page.id,
    title: page.name,
    urlPath: page.url,
    sourcePath: page.sourcePath,
  };
}

/** A gallery opens the module that holds it, which renders the grid. */
function toMediaSelection(gallery: ShellMediaGallery): ShellSelection {
  return {
    kind: "media",
    id: gallery.id,
    title: gallery.name,
    // Where its files are served from, not where they are stored: `/public` is
    // the web root, so the ref and the URL differ by exactly that prefix.
    urlPath: servedPath(gallery.dir),
    sourcePath: gallery.moduleFilePath,
  };
}

function toDataSelection(module: ShellDataModule): ShellSelection {
  return {
    kind: "data",
    id: module.id,
    title: module.name,
    urlPath: module.moduleFilePath,
    sourcePath: module.moduleFilePath,
    hasDraft: module.hasDraft,
  };
}

/**
 * Resolve a selection id against every kind of navigable item.
 *
 * Exported because the app needs the same answer for more than the editor: the
 * canvas needs the URL of the page it is on, and deriving that a second way is
 * how the two come to disagree about what is selected.
 */
export function findShellSelection(
  data: ShellData,
  id: string,
): ShellSelection | null {
  const fromPages = (pages: ShellData["pages"]): ShellSelection | null => {
    for (const page of pages) {
      if (page.id === id) return toPageSelection(page);
      const child = fromPages(page.children ?? []);
      if (child) return child;
    }
    return null;
  };
  const page = fromPages(data.pages);
  if (page) return page;
  const external = data.externalPages.find((entry) => entry.id === id);
  if (external) return toExternalSelection(external);
  const gallery = data.media.find((entry) => entry.id === id);
  if (gallery) return toMediaSelection(gallery);
  const module = data.data.find((entry) => entry.id === id);
  if (module) return toDataSelection(module);
  return null;
}

/**
 * "Pointing the assistant", over the page on a phone while the Assistant's
 * Select is picking: the pressed button it stands in for is in the
 * assistant's sheet, which is out of the way. Cancel goes back to the
 * assistant, as a pick does.
 *
 * Where the preview's own notice is, at the top of the page, and dashed as
 * the outlines it draws are -- in the proposal's colour in code mode.
 */
function PointingPill({
  codeMode,
  onCancel,
}: {
  codeMode: boolean;
  onCancel: () => void;
}) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-3 z-window flex justify-center"
      style={{ top: "10.75rem" }}
    >
      <div
        className={cn(
          "pointer-events-auto flex items-center gap-2 rounded-full border border-dashed py-1 pl-3 pr-1 text-xs shadow-lg",
          codeMode
            ? "border-border-proposal bg-bg-proposal-soft text-fg-proposal"
            : "border-border-brand-secondary bg-bg-float text-fg-primary",
        )}
      >
        <MousePointerSquareDashed size={14} aria-hidden />
        <span>
          {codeMode
            ? "Tap anything to ask the assistant about it"
            : "Tap a field to ask the assistant about it"}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-border-float bg-bg-float-raised px-2.5 py-1 font-medium text-fg-secondary hover:text-fg-primary"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The module at a commit, where the preview is while History is open: the
 * editor beside it is "now", so the two read left to right as now and then.
 */
function HistoryInPreviewsPlace({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-val-pane="history">
      <div className="flex h-8 shrink-0 items-center gap-2 px-1 text-xs font-medium text-fg-secondary">
        <HistoryIcon size={14} aria-hidden />
        {label}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-border-float bg-bg-float p-4">
        {children}
      </div>
    </div>
  );
}

function hostOfUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
