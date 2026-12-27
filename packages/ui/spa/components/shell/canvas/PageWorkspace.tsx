import {
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isHiddenAt } from "../../../utils/lockedErrors";
import { useValSystem } from "../../../stores/react/SystemContext";
import {
  Eye,
  ListTree,
  LucideIcon,
  MousePointerSquareDashed,
  X,
} from "lucide-react";
import { cn } from "../../designSystem/cn";
import { usePrefersReducedMotion } from "./usePrefersReducedMotion";
import {
  PHONE_BOTTOM,
  PHONE_TOP,
  SLIDE_EASE,
  SLIDE_MS,
} from "../workspace/phoneTrack";
import { usePickingDefault } from "./usePickingDefault";
import { useFieldShownInColumn } from "./useFieldShownInColumn";
import { CanvasPage } from "./CanvasPage";
import { FieldsPanel } from "./FieldsPanel";
import {
  CanvasFields,
  type FocusRequest,
  type PickedHow,
} from "./CanvasFields";
import { useRetainedCanvasPaths } from "./useRetainedCanvasPaths";
import { collapseShownPaths } from "./shownPaths";
import { useSchemas } from "../../ValFieldProvider";
import { SitePreview, SitePreviewViewport } from "./SitePreview";
import { SelectButton } from "../SelectButton";
import type { CanvasSelectMode } from "../../../hooks/selectModePreference";
import type { ContentPlacement } from "../workspace/placePanes";
import { PaneStrip } from "../workspace/WorkspaceChrome";
import { ColumnDivider } from "../workspace/ColumnDivider";
import {
  GAP,
  GUTTER,
  RAIL_WIDTH,
  RESIZE_MIN,
} from "../workspace/workspaceLayout";
import { CANVAS_MAX_WIDTH } from "../EditorCanvas";
import { EditorDensityProvider } from "../../EditorDensity";
import { SourcePath } from "@valbuild/core";
import { ShellBreakpoint } from "../types";
import { CanvasPageData, CanvasTransform, CanvasView } from "./types";

// Re-exported: this module named the type before the canvas had a types file,
// and the whole shell imports it from here.
export type { CanvasView };

export type PageWorkspaceProps = {
  /** The module editor for the current selection. Shown when it is on. */
  children: ReactNode;
  breakpoint: ShellBreakpoint;
  /**
   * The fields Val found on the page.
   *
   * Drives the fields view and the demo page in Storybook. Absent in the app
   * until the running site can report what is on the route it is showing —
   * without it the canvas still works, it just only offers the normal view.
   */
  page?: CanvasPageData;
  /**
   * What to put on the canvas, at the size the device switch asks for.
   *
   * The app passes the running site itself; Storybook passes nothing and gets
   * the demo page built from `page`. A function rather than a node because the
   * device switch is owned here: the page has to be re-laid-out at the new
   * width, and something that was handed over already sized could not follow.
   */
  renderCanvas?: (
    viewport: SitePreviewViewport & {
      /**
       * Something on the page was picked.
       *
       * The pick itself is the caller's to act on — it owns navigation — but
       * the canvas has to know one happened, because selecting on the page is
       * a request to go and edit the thing selected, and where that is is the
       * canvas's business: the fields column, and on a phone the pane holding
       * it.
       *
       * Carries the path that was picked, because the column's "changed only"
       * filter has to know whether it is hiding it. `null` where a pick has no
       * source path behind it — the demo page's fields are not Val's.
       */
      onPicked: (path: SourcePath | null, how?: PickedHow) => void;
      /** Esc on the page while picking fields: Content's Select turns off. */
      onPickingStopped: () => void;
    },
  ) => ReactNode;
  /**
   * The content paths the running page reported finding on itself.
   *
   * The app's stand-in for `page`: Val cannot yet say what *kind* of field each
   * one is or what it holds, but it can say which ones are there, and that is
   * enough for the column to list them and for a click to open one.
   */
  canvasPaths?: readonly SourcePath[];
  /** Open one of those paths in the editor. */
  onSelectCanvasPath?: (path: SourcePath) => void;
  /** The path the editor is on, highlighted in the fields column to match. */
  selectedCanvasPath?: SourcePath | null;
  /**
   * The field being typed in ON the page, while it is (Select & edit: see
   * `useCanvasInlineEdit`). The editor does not move for it, so the column
   * is told here: it turns to "On this page", scrolls to the field and
   * shows it as the selected one. See `useFieldShownInColumn`.
   */
  editingCanvasPath?: SourcePath | null;
  /**
   * What Content's Select does with a pick (`CanvasSelectMode`), and how to
   * change it. With `onSelectModeChange`, Select has a menu for it; without
   * -- Storybook's demo page, which has no page to type on -- it is the one
   * Select it always was.
   */
  selectMode?: CanvasSelectMode;
  onSelectModeChange?: (mode: CanvasSelectMode) => void;
  /**
   * The route the canvas is showing, and how to change it.
   *
   * Present only where the canvas is a real browser — the app. Storybook's demo
   * page is not on a route, so it gets no address bar.
   */
  canvasRoute?: string;
  onCanvasRouteChange?: (route: string) => void;
  /** The page went to another route by itself: see `SitePreview`. */
  onCanvasRouteFollowed?: (route: string, how: { redirected: boolean }) => void;
  /** Routes Val tracks, offered as suggestions in the address bar. */
  canvasRoutes?: readonly string[];
  /**
   * Where the canvas was left looking, from a link.
   *
   * Applied instead of fitting the page: a link that says where to look should
   * not be overruled by the canvas's own idea of a good default.
   */
  initialTransform?: CanvasTransform | null;
  /** Reported as the canvas is panned and zoomed, so a link can carry it. */
  onTransformChange?: (transform: CanvasTransform) => void;
  isCanvasOpen: boolean;
  onCloseCanvas: () => void;
  view: CanvasView;
  onViewChange: (view: CanvasView) => void;
  /**
   * Which of the phone's two panes is on screen. Ignored above that breakpoint,
   * where both are.
   *
   * Owned by the shell rather than here, because the shell's Preview button is
   * the main way between them: on a phone it does not open a region beside the
   * editor, it takes you to the page and back again. Keeping the pane here as
   * well would give that button and this switch two different ideas of where
   * you are.
   */
  pane: WorkspacePane;
  onPaneChange: (pane: WorkspacePane) => void;
  isDevMode?: boolean;
  /** Hand a field to the assistant, which opens the AI panel. */
  /**
   * Mention this field in the assistant, by its val source path.
   *
   * The SOURCE path rather than the canvas's own field id: what reaches the
   * assistant is a reference the model can look up, and a canvas id means
   * nothing outside this component.
   */
  onAttachToChat?: (sourcePath: string) => void;
  /** Skips the entrance transition — for screenshots and for tests. */
  skipTransition?: boolean;
  /**
   * Whether the assistant's Select is picking on the page.
   *
   * A click on the page has one owner, so Content's Select is off while the
   * assistant's is on, and pressing Content's stops the assistant's
   * (`onStopAssistantPicking`).
   */
  isAssistantPicking?: boolean;
  onStopAssistantPicking?: () => void;
  /**
   * Where Content goes, from `workspaceLayout` (`placePanes`): its column at
   * the width the rule gives it, folded to a strip, or on a tablet a sheet
   * over the preview. Absent on a phone, and in the stories that predate the
   * rule: the column keeps its own width.
   */
  contentPlacement?: ContentPlacement;
  /**
   * Content dragged to a width, or back to its designed one (`null`), while
   * the layout places it (`contentPlacement` is a column): the layout is what
   * decides what fits beside the preview, so the width it uses is the one
   * the drag sets. Without it the split is this component's own.
   */
  onContentWidthChange?: (width: number | null) => void;
  /** How wide Content can be dragged: until the preview is at its minimum. */
  contentWidthMax?: number;
  /**
   * Something in the preview's place: History's past, while it is open.
   * The column is there whether or not the preview is, and the preview is
   * not mounted meanwhile.
   */
  replacePreview?: ReactNode;
  /**
   * In the preview's header, before the way out: code mode's status --
   * up to date, updating, could not update -- with its reload.
   */
  previewStatus?: ReactNode;
  /** Content was used: a click in it. Decides what keeps a column. */
  onUseContent?: () => void;
  /** Code mode: the preview's frame is in the proposal's colour. */
  codeMode?: boolean;
  /**
   * Setup mode (`hooks/setupMode.ts`): `bare` while the prompt card is over
   * the preview -- the page alone, the whole screen under a minimal top bar
   * -- and `pill` while the first version is built, in the preview's header.
   */
  setup?: { kind: "bare" } | { kind: "pill"; pill: ReactNode };
  /** Close Content's sheet, handing the room back to the pane beside it. */
  onFoldContent?: () => void;
  /**
   * Content has to be on screen: a pick on the page opened a field in it.
   * Switched off from the top bar or folded to a strip, it comes back, as a
   * field opened anywhere else brings it back -- otherwise a click on the
   * page opened a field nobody can see. The layout is the shell's, so it is
   * the shell that brings it back.
   */
  onRevealContent?: () => void;
};

/** Stable, so a page that has reported nothing does not re-merge every render. */
const NO_PATHS: readonly SourcePath[] = [];
/** Width the module column settles at once the canvas is beside it. */
const COLUMN_WIDTH = "clamp(340px, 34%, 520px)";
/**
 * How narrow the editor column may be dragged.
 *
 * Not a taste judgement: below this the field labels wrap and the rich text
 * toolbar starts collapsing, so a column narrower than this is not an editor
 * any more. The canvas gets the same floor for the same reason — a sliver of a
 * page is not a preview of it.
 */
const MIN_COLUMN_PX = 320;
/** Content in the middle, with the preview switched off: a readable line. */
const READABLE_WIDTH = 720;
const MIN_CANVAS_PX = 280;
/**
 * How wide the editor column may be dragged, as a share of the workspace.
 *
 * A cap rather than `container - MIN_CANVAS_PX` alone, so that on a very wide
 * screen the editor does not grow past the width it is designed to be read at
 * while leaving an ocean of canvas nobody asked for.
 */
const MAX_COLUMN_SHARE = 0.72;
/** Where the phone's strip of switches sits, below the floating top bar. */
const PHONE_STRIP_TOP = PHONE_TOP;
/** The height of everything on the phone's strip, switches and exit alike. */
const PHONE_STRIP_CONTROL_HEIGHT = "2.125rem";
/**
 * The air between the strip of switches and the pane under it.
 *
 * The 12px the strip is already inset from the sides of the screen
 * (`inset-x-3`), and the panes from theirs, so the gap above a pane is the gap
 * beside it. Enough for the strip to read as a row of its own — it used to be
 * 2px, which read as the switches being stuck to the top of the fields — and
 * no more than that, because on a phone every row of it is a row of the page
 * not being shown.
 */
const PHONE_STRIP_GAP = "0.75rem";
/**
 * Where a phone's pane content starts: below the top bar, below the strip of
 * switches under it, and one gap clear of it.
 *
 * Derived rather than written down, because written down it was wrong twice
 * over. It said 8.25rem against a strip that ends at 6.625rem, so the module
 * editor began 26px below the switches — and the canvas pane, which padded
 * itself by another 12px, began 38px below them: two paddings for one gap,
 * disagreeing with each other. The panes under this now add none of their own,
 * so this is the whole of it and all three modes start in the same place.
 */
const PHONE_STRIP_CLEARANCE = `calc(${PHONE_STRIP_TOP} + ${PHONE_STRIP_CONTROL_HEIGHT} + ${PHONE_STRIP_GAP})`;
/**
 * Long enough to follow the column across, short enough not to wait. The
 * phone's other panes slide the same way (`phoneTrack`).
 */
const OPEN_MS = SLIDE_MS;
/** The switch thumb moves faster: it is a short distance and a direct answer. */
const SWITCH_MS = 200;
const OPEN_EASE = SLIDE_EASE;

/**
 * The editor, with a canvas that can join it.
 *
 * Closed, this is exactly the shell's editor: one centred column, unchanged.
 * Opening the canvas does not replace that column with a different screen —
 * it narrows it and puts the page beside it, so what you were editing is
 * still the thing in front of you. That is the whole point of adding rather
 * than switching: there is no "back", because you never left.
 *
 * On a phone there is no room to put two things side by side, so the same two
 * regions become panes on a track that slides — editor first, canvas second —
 * which keeps both reachable without either being cramped.
 */
export function PageWorkspace({
  children,
  breakpoint,
  page,
  renderCanvas,
  canvasPaths,
  onSelectCanvasPath,
  selectedCanvasPath,
  editingCanvasPath = null,
  selectMode,
  onSelectModeChange,
  canvasRoute,
  onCanvasRouteChange,
  onCanvasRouteFollowed,
  canvasRoutes,
  initialTransform,
  onTransformChange,
  isCanvasOpen,
  onCloseCanvas,
  view,
  onViewChange,
  pane,
  onPaneChange,
  isDevMode,
  onAttachToChat,
  skipTransition,
  isAssistantPicking = false,
  onStopAssistantPicking,
  contentPlacement,
  onContentWidthChange,
  contentWidthMax,
  replacePreview,
  previewStatus,
  onUseContent,
  codeMode = false,
  onFoldContent,
  onRevealContent,
  setup,
}: PageWorkspaceProps) {
  const isPhone = breakpoint === "mobile";
  const reducedMotion = usePrefersReducedMotion();
  /**
   * Whether there is a canvas to open at all.
   *
   * Either source is enough: the app supplies the running page through
   * `renderCanvas`, Storybook supplies the demo page through `page`. Requiring
   * `page` specifically is what kept the app's canvas from ever opening — the
   * button appeared, the frame mounted, and the column never moved.
   */
  const hasCanvas = page !== undefined || renderCanvas !== undefined;
  /**
   * Whether the canvas is on screen, and therefore whether it exists at all.
   *
   * The canvas is built exactly while it is open — never before, and not one
   * render after it closes. Before, because in the app `renderCanvas` is an
   * iframe on the running site, and mounting it while the canvas is closed
   * loads the entire site on every studio load: a page load nobody asked for,
   * whose console output arrives as the studio's own. After, because a closed
   * canvas that is merely hidden is still a second copy of the site running in
   * this tab, still polling, still holding whatever it holds.
   *
   * What must NOT unmount it is anything short of closing: switching between
   * the phone's modes moves the panes and changes what the left one holds, and
   * the frame keeps its scroll position, its client state and its route
   * throughout. That is the whole point of the modes — edit, look, edit again —
   * and a reload between each of those is the one thing that would ruin it.
   */
  const open = isCanvasOpen && hasCanvas;

  const ease = (properties: string[]) =>
    reducedMotion || skipTransition
      ? undefined
      : properties.map((p) => `${p} ${OPEN_MS}ms ${OPEN_EASE}`).join(", ");

  /**
   * The position a link carried, for the first time the canvas opens and only
   * then.
   *
   * The preview applies it instead of fitting the page, which is right when
   * the link is what opened it. Once the canvas has been closed, opening it
   * again is a new look at the page, and it fits like any other opening: the
   * link's position belonged to the session it was copied from.
   */
  const [linkTransform, setLinkTransform] = useState(initialTransform ?? null);
  useEffect(() => {
    if (!open) setLinkTransform(null);
  }, [open]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [attachedFieldIds, setAttachedFieldIds] = useState<string[]>([]);
  /**
   * The fields view's "changed only" filter, held here rather than in the
   * column: the column unmounts whenever the view switches to Structure and
   * back, and a filter that forgets itself mid-review is one you set twice.
   */
  const [changedFieldsOnly, setChangedFieldsOnly] = useState(false);
  /**
   * A field picked on the page while the filter was on, not yet checked
   * against it. Handed to the column, which is the one that knows what has
   * changed, and which may not be mounted yet: a pick from Structure switches
   * the view, so the check has to wait for the column rather than happen here.
   */
  const [pickToReveal, setPickToReveal] = useState<SourcePath | null>(null);
  /*
   * The field picked on the page last, for the fields column to put the
   * cursor in. Numbered, so picking the same field again focuses it again.
   */
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const clearPickToReveal = useCallback(() => setPickToReveal(null), []);

  /**
   * A text being typed in on the page is shown in the column too.
   *
   * What a pick does, less the part that would take the caret away. The
   * column turns to the page's fields and stops hiding the one being edited
   * behind its filter, exactly as `onPicked` does further down; the column
   * then scrolls to the field because it is told which one is selected
   * (`fieldShownInColumn`). What it does NOT do is change pane on a phone:
   * the person is typing on the page, and the column is the other pane.
   *
   * Only when an edit starts. The filter is read through a ref so that
   * turning it on mid-edit is not answered by turning it straight off.
   */
  const fieldShownInColumn = useFieldShownInColumn(
    selectedCanvasPath ?? null,
    editingCanvasPath,
  );
  const whenEditingStarts = useRef({ onViewChange, changedFieldsOnly });
  whenEditingStarts.current = { onViewChange, changedFieldsOnly };
  useEffect(() => {
    if (editingCanvasPath === null) return;
    const { onViewChange, changedFieldsOnly } = whenEditingStarts.current;
    onViewChange("fields");
    if (changedFieldsOnly) setPickToReveal(editingCanvasPath);
  }, [editingCanvasPath]);

  /**
   * Leaving the canvas leaves nothing behind.
   *
   * Both of these describe a session with a page — what you had picked on it,
   * what you had handed to the assistant from it — and a page that is no longer
   * mounted has neither. Kept, they would come back with the NEXT page opened on
   * the canvas, pointing at fields that are not on it.
   */
  useEffect(() => {
    if (open) return;
    setSelectedFieldId(null);
    setAttachedFieldIds((current) => (current.length === 0 ? current : []));
  }, [open]);

  const splitRef = useRef<HTMLDivElement>(null);

  /**
   * The split between editor and canvas.
   *
   * `null` means nobody has dragged it, and the column keeps its designed
   * width — a responsive clamp, which is a better default at every screen size
   * than any single number this could be initialised to. Once dragged it is a
   * pixel width, because that is what the drag produces and what the person
   * dragging is choosing.
   */
  const [columnPx, setColumnPx] = useState<number | null>(null);
  /**
   * How many times the preview's reload control was used.
   *
   * The preview reloads the page itself; this only counts, because the fields
   * the page reported are reset by a reload the person asked for and by
   * nothing else. See `useRetainedCanvasPaths`.
   */
  const [reloadKey, setReloadKey] = useState(0);
  const onPreviewReload = useCallback(() => setReloadKey((key) => key + 1), []);
  const [isDragging, setIsDragging] = useState(false);
  // The workspace's own width, which is what the limits are relative to: the
  // same column is reasonable on a 1600px screen and far too wide on a 900px
  // one.
  const [splitWidth, setSplitWidth] = useState(0);
  useEffect(() => {
    const el = splitRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSplitWidth(el.clientWidth));
    observer.observe(el);
    setSplitWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  /**
   * The range the divider may sit in, for this workspace at this width.
   *
   * Both ends can be impossible at once on a narrow window — there is not
   * always room for a usable editor *and* a usable canvas — so the floor wins
   * and the max is never allowed below it. That keeps the editor whole and lets
   * the canvas be the thing that gets cramped, which is the right way round:
   * the editor is what the work happens in.
   */
  const columnBounds = useMemo(() => {
    if (splitWidth === 0) return { min: MIN_COLUMN_PX, max: MIN_COLUMN_PX };
    const max = Math.max(
      MIN_COLUMN_PX,
      Math.min(splitWidth * MAX_COLUMN_SHARE, splitWidth - MIN_CANVAS_PX),
    );
    return { min: Math.min(MIN_COLUMN_PX, max), max };
  }, [splitWidth]);

  const clampColumn = useCallback(
    (px: number) =>
      Math.round(Math.min(columnBounds.max, Math.max(columnBounds.min, px))),
    [columnBounds],
  );

  // A window resize can put the divider outside the range it was dragged
  // within, so it follows the range down rather than leaving the canvas at
  // nothing.
  useEffect(() => {
    if (columnPx === null) return;
    const next = clampColumn(columnPx);
    if (next !== columnPx) setColumnPx(next);
  }, [columnPx, clampColumn]);

  const attachField = useCallback(
    (fieldId: string) => {
      setAttachedFieldIds((current) =>
        current.includes(fieldId) ? current : [...current, fieldId],
      );
      const field = page?.fields[fieldId];
      if (field) onAttachToChat?.(field.sourcePath);
    },
    [page, onAttachToChat],
  );

  /**
   * Content's Select. See {@link usePickingDefault} — the view sets the
   * default, the button disagrees.
   */
  const [contentSelect, setContentSelect] = usePickingDefault(view);
  /** Content's Select, unless the assistant's has the page. */
  const isPicking = contentSelect && !isAssistantPicking;
  useEffect(() => {
    if (isAssistantPicking) setContentSelect(false);
  }, [isAssistantPicking, setContentSelect]);
  const setIsPicking = useCallback(
    (next: boolean) => {
      setContentSelect(next);
      if (!next) return;
      onStopAssistantPicking?.();
      // On a phone the page is the other pane: go to it to pick. A pick
      // brings you back (`onPicked`).
      if (isPhone) onPaneChange("canvas");
    },
    [setContentSelect, onStopAssistantPicking, isPhone, onPaneChange],
  );
  const stopPicking = useCallback(
    () => setContentSelect(false),
    [setContentSelect],
  );
  /*
   * Esc stops it, from anywhere in the Studio. From the page it comes as a
   * message, since the page has the keyboard once it has been clicked
   * (`onPickingStopped`).
   */
  useEffect(() => {
    if (!open || !isPicking) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContentSelect(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isPicking, setContentSelect]);
  /*
   * Content's Select, in Content's header: on the right of the column, the
   * side the preview is on. Only while there is a preview to pick on.
   */
  /**
   * Content is a column the layout placed, at the width the layout decided,
   * and a drag of its edge goes back to the layout (`onContentWidthChange`).
   */
  const layoutPlacesContent =
    onContentWidthChange !== undefined && contentPlacement?.kind === "column";
  /**
   * Whether "Select" can be written beside the icon, in the header beside
   * the preview: the view switch takes about 260px of it, the padding 48px
   * and, on a desktop, the rail another 88px. Below that the word goes and
   * the icon stays, rather than the switch's count being cut off.
   */
  const columnWidth = layoutPlacesContent
    ? contentPlacement.width + (breakpoint === "desktop" ? RAIL_WIDTH : GUTTER)
    : (columnPx ?? Math.min(520, Math.max(340, splitWidth * 0.34)));
  const selectHasRoom = columnWidth >= (breakpoint === "desktop" ? 470 : 390);
  const contentSelectButton = (compact: boolean) => (
    <SelectButton
      selectFor="content"
      // Pressed only once there is something to pick: before the page has
      // said what is on it, a click on it goes to the page, and a page with
      // the focus is one the preview will not turn preview mode on in.
      pressed={isPicking && fieldCount > 0}
      onPressedChange={setIsPicking}
      mode={selectMode}
      onModeChange={onSelectModeChange}
      unavailable={
        fieldCount > 0
          ? undefined
          : "Nothing on the page can be selected until the preview has loaded it"
      }
      label={!compact}
      className={
        compact && isPhone
          ? // With the menu beside it the button is wider than it is tall.
            onSelectModeChange !== undefined
            ? "h-[2.125rem]"
            : "h-[2.125rem] w-[2.125rem] justify-center px-0"
          : undefined
      }
    />
  );

  /**
   * Selecting something on the page takes you to it.
   *
   * Picking is not an end in itself: nobody outlines a headline to admire the
   * outline. The point of pointing at a thing is to change it, so a pick puts
   * the thing's field in front of you — the fields column, which is where the
   * page's own content lives, and which scrolls itself to the picked field
   * because it is told which one is selected.
   *
   * On a phone that also means changing pane. The fields column is in the
   * editor pane and the page is in the canvas pane, so a pick that only
   * switched the view left you looking at the page you had just selected on,
   * with the answer on a screen you had to know to swipe to.
   *
   * Both unconditionally, so that a pick always ends in the same place: asking
   * first whether the pane was already the editor's made the answer depend on
   * where you happened to be, which is exactly the kind of "sometimes" this
   * screen had too much of.
   *
   * The caller acts on the pick itself — it owns navigation — and only calls
   * this once that has SUCCEEDED. A pick that could not be turned into a field
   * to open must not move anything: half a transition, with the fields column
   * in front of you and the field it was opened for missing from it, is the
   * state that reads as the canvas being broken.
   */
  const onPicked = useCallback(
    (path: SourcePath | null, how?: PickedHow) => {
      if (!isPicking) return;
      onViewChange("fields");
      if (isPhone) onPaneChange("editor");
      // The column the field opened in, wherever the layout had put it --
      // in this same render, so the field is on screen to be focused.
      onRevealContent?.();
      // Pointing at something is asking to edit it, and a filter hiding it
      // would answer with an empty column. See `pickToReveal`.
      if (path !== null && changedFieldsOnly) setPickToReveal(path);
      // Pointing at a field is asking to type in it, on a phone as well.
      if (path !== null) {
        setFocusRequest((previous) => ({
          path,
          id: (previous?.id ?? 0) + 1,
          added: how?.added === true,
          ...(how?.typed !== undefined && how.typed.length > 0
            ? { typed: how.typed }
            : {}),
        }));
      }
    },
    [
      isPicking,
      onViewChange,
      isPhone,
      onPaneChange,
      onRevealContent,
      changedFieldsOnly,
    ],
  );

  /**
   * Clears the floating rail, which the narrowed column now reaches under.
   *
   * Inline because `md:px-6` lives in a media query and would otherwise win
   * over any `pl-*` utility regardless of class order.
   */
  const railPadding =
    breakpoint === "desktop" &&
    (open ||
      replacePreview !== undefined ||
      // The middle of the workspace, with Sketch or the Assistant beside it:
      // no longer a centred column the rail is clear of.
      contentPlacement?.kind === "anchor")
      ? { paddingLeft: "5.5rem" }
      : undefined;

  /**
   * The switch that decides what the column holds.
   *
   * Always both options, even before the page has reported anything. It used to
   * appear only once there was a list to show, which meant the one state where
   * someone needs to be told something — the page is not in preview mode, so it
   * mounts none of Val's client code and tags nothing — was the state with no
   * way to ask. The control went missing rather than explaining itself, and a
   * missing control cannot say why.
   *
   * The count is held back until there is one, so the tab does not read "On
   * page 0" at a page that simply has not answered yet.
   */
  const { paths: reportedPaths, offPage: offPagePaths } =
    useRetainedCanvasPaths(canvasPaths ?? NO_PATHS, {
      selected: selectedCanvasPath ?? null,
      // The reload BUTTON's counter, which nothing else bumps — see the hook.
      resetKey: `${canvasRoute ?? ""}\n${reloadKey}`,
    });
  // A component's own fields are in its row: listed once, not twice.
  const schemas = useSchemas();
  const valForLocks = useValSystem();
  const listedPaths = useMemo(() => {
    if (schemas.status !== "success") {
      return reportedPaths;
    }
    // Not a hidden field: the page shows it, the Studio does not offer it,
    // and listing it drew an empty card and counted it in the tab. Sources
    // read, not subscribed to: they decide only a union's variant here.
    const sources =
      valForLocks === null ? {} : valForLocks.system.sourceStore.allSources();
    return collapseShownPaths(reportedPaths, schemas.data).filter(
      (path) => !isHiddenAt(path, schemas.data, sources),
    );
  }, [reportedPaths, schemas, valForLocks]);
  const fieldCount = page
    ? Object.keys(page.fields).length
    : listedPaths.length;
  const viewToggle = (
    <ViewToggle
      view={view}
      onChange={onViewChange}
      fieldCount={fieldCount > 0 ? fieldCount : undefined}
      animate={!reducedMotion}
    />
  );

  /**
   * The phone's one switch, and the three places it can put you.
   *
   * On a phone the view and the pane are not two questions. "Structure or on
   * page" only ever describes the left pane, and "editor or canvas" only ever
   * moves between that pane and the page — so asking them separately produced a
   * control whose two halves each changed meaning depending on the other, which
   * is how "Editor" came to mean "not the page" rather than anything about the
   * editor. One control over the three states there actually are says what it
   * does at every press: Structure is the module's own content, On page is what
   * this page reported having on it, Preview is the page. Leaving is the X
   * beside it, and nothing else.
   *
   * All three always, the same rule the desktop switch follows. On page used to
   * appear only once the page had reported some, which took the control away in
   * the one state where someone needs to be told something — and a tab that
   * comes and goes cannot explain its own absence. It explains itself instead;
   * see {@link FieldsAwaitingPage}.
   */
  const mobileMode: MobileMode = view === "fields" ? "fields" : "normal";
  const setMobileMode = useCallback(
    (next: MobileMode) => {
      onPaneChange("editor");
      onViewChange(next);
    },
    [onPaneChange, onViewChange],
  );

  /**
   * Whether the row above the column is there to clear the floating top bar.
   *
   * Wherever the switch is in a row of its own — beside the editor, with the
   * canvas open — that row supplies the gap and the column does not pay for it
   * again. It used to also ask whether there WAS a switch, which stopped being
   * a question when the switch stopped coming and going.
   */
  const columnHasHeaderRow = open && !isPhone;
  /**
   * Whether the column has to clear the shell's floating top bar itself.
   *
   * Something above it usually does: the switch row on desktop, and on a phone
   * with the canvas open the track's own `PHONE_STRIP_CLEARANCE`, which is sized
   * for the top bar AND the strip of switches under it. The phone case was
   * missing, so the column added its own 80px on top of that clearance — 188px
   * of emptiness above the first field, with the switches sitting in the middle
   * of it.
   */
  const columnClearsTopBar = !columnHasHeaderRow && !isPhone;
  /**
   * What a pane adds above its own content, where something else already
   * cleared what is covering it.
   *
   * A hairline beside the editor, where the switch row above stops 10px short
   * of the scroller and the column just keeps that from being flush. Nothing at
   * all on a phone: there the track's {@link PHONE_STRIP_CLEARANCE} is the gap
   * below the strip of switches, and a pane that added its own would be
   * measuring the same gap twice.
   */
  const paneTopPadding = isPhone ? "pt-0" : "pt-1";

  const moduleColumn = (
    // `val-content-area` is what ValRouter scrolls when it is asked to bring a
    // field into view, so the id has to be on the element that actually
    // scrolls the editor.
    <div
      id="val-content-area"
      /**
       * How far below the container's top a field has to land.
       *
       * Read by `doScroll` in `ValRouter`, because only this layout knows what
       * is covering the column. Where something above the scroller supplies the
       * gap — the view switch's own row on a desktop, the phone track's
       * clearance under the strip of switches — a small one is enough. Where
       * nothing does, the column runs up under the shell's floating top bar and
       * a field scrolled flush to the top lands behind it. That is the same
       * question {@link columnClearsTopBar} answers, so it answers this too:
       * asking about the switch row alone left the phone reserving 96px inside
       * a pane that already started below everything covering it.
       */
      data-scroll-clearance={columnClearsTopBar ? 96 : 16}
      className="h-full overflow-y-auto scrollbar-slim"
    >
      {/*
       * `w-full` matters: without a definite width the box shrink-to-fits its
       * content, and `mx-auto` then centres a box wider than the column —
       * which clips the editor on both sides instead of scrolling it.
       */}
      <div
        style={{
          // In the middle of the workspace, with the preview switched off,
          // the fields are kept to a width a line of them can be read at.
          maxWidth:
            contentPlacement?.kind === "anchor"
              ? READABLE_WIDTH + (railPadding !== undefined ? RAIL_WIDTH : 0)
              : CANVAS_MAX_WIDTH,
          ...railPadding,
        }}
        className={cn(
          "w-full mx-auto px-4 md:px-6",
          // On a phone, inside its card: the pane bar is below the card, not
          // over the column.
          isPhone ? "pb-6 pt-4" : "pb-24",
          // See `columnClearsTopBar`: whatever is above the column supplies the
          // gap where there is one, and only where there is nothing does the
          // column pay for it.
          !isPhone &&
            (columnClearsTopBar ? "pt-20 desktop:pt-24" : paneTopPadding),
        )}
      >
        {/*
         * The editor is told how much room it is entitled to, and the canvas
         * being open is the whole of the answer.
         *
         * Open, this column is one of three panes that start on the same line,
         * and the other two are using their space by then: the preview's
         * address bar is a control you type in, the On page header is a count
         * and a filter. A 24px title with 124px of chrome around it does not
         * read as the heading having presence beside those — it reads as a pane
         * that has not finished loading. See {@link EditorDensity}.
         */}
        <EditorDensityProvider density={open ? "compact" : "full"}>
          {children}
        </EditorDensityProvider>
      </div>
    </div>
  );

  /**
   * The fields view, in whichever of its three forms applies.
   *
   * Storybook's demo page carries the values, so it gets the designed panel; a
   * real page can only report which fields are on it, so it gets the list of
   * those; and a page that has reported nothing gets told why, which is the
   * form that used to be a missing tab.
   *
   * The wrapper is padded exactly as the module editor's box is — `px-4
   * md:px-6`, and the same hairline above. The two views are the same column
   * holding different things, and they were inset differently: switching to
   * On page slid the content sideways by 16px and pinned the card to the edge
   * a phone screen.
   */
  const fieldsColumn = (
    <div
      // Measured by the phone layout's spacing test, which is the only way to
      // catch a pane that pads itself on top of the track's own clearance.
      data-val-pane="fields"
      // Clear of whatever is along the bottom: the status bar, or on a phone
      // the floating pane bar (`PHONE_BOTTOM`).
      style={
        isPhone ? { ...railPadding, paddingBottom: PHONE_BOTTOM } : railPadding
      }
      className={cn("h-full px-4 md:px-6", !isPhone && "pb-14", paneTopPadding)}
    >
      {page ? (
        <FieldsPanel
          page={page}
          selectedFieldId={selectedFieldId}
          onSelectField={setSelectedFieldId}
          onChangeField={() => undefined}
          onAttachField={attachField}
          attachedFieldIds={attachedFieldIds}
          isDevMode={isDevMode}
        />
      ) : listedPaths.length > 0 ? (
        <CanvasFields
          paths={listedPaths}
          offPagePaths={offPagePaths}
          changedOnly={changedFieldsOnly}
          onChangedOnlyChange={setChangedFieldsOnly}
          pickToReveal={pickToReveal}
          focusRequest={focusRequest}
          onPickRevealed={clearPickToReveal}
          selectedPath={fieldShownInColumn}
          onSelect={onSelectCanvasPath}
        />
      ) : (
        <FieldsAwaitingPage
          // Only where the page is somewhere else. Beside the editor it is
          // already on screen, with its own button in it, and a control that
          // says "go there" pointing at something already in front of you is
          // worse than none.
          onGoToPreview={isPhone ? () => onPaneChange("canvas") : undefined}
        />
      )}
    </div>
  );

  /**
   * The column, with the switch that decides what is in it.
   *
   * The switch sits at the top of the column rather than on the canvas,
   * because the column is what it changes — and it stays in exactly the same
   * place in both views, so the control does not move out from under you at
   * the moment the thing below it is swapped.
   */
  const column = (
    <div className="flex h-full min-h-0 flex-col">
      {columnHasHeaderRow && (
        <div
          style={railPadding}
          className="flex shrink-0 items-center gap-2 px-4 md:px-6 pt-20 pb-2.5"
        >
          {contentPlacement?.kind === "sheet" && onFoldContent && (
            <button
              type="button"
              aria-label="Close Content"
              onClick={onFoldContent}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border-float bg-bg-float text-fg-secondary hover:text-fg-primary"
            >
              <X size={15} />
            </button>
          )}
          {viewToggle}
          <div className="flex-1" />
          {/* Nothing to pick on while History is in the preview's place. */}
          {replacePreview === undefined && contentSelectButton(!selectHasRoom)}
        </div>
      )}
      {view === "fields" && open ? (
        <div className="min-h-0 flex-1">{fieldsColumn}</div>
      ) : isPhone ? (
        /*
         * On a phone, a card like every other pane's -- On this page, the
         * preview, the Assistant, the Sketch: inset from the edges, above the
         * pane bar, and below the top bar where nothing else clears it.
         */
        <div
          className="min-h-0 flex-1 px-3"
          style={{
            paddingBottom: PHONE_BOTTOM,
            ...(open ? {} : { paddingTop: PHONE_TOP }),
          }}
        >
          <div className="h-full overflow-hidden rounded-xl border border-border-float bg-bg-float">
            {moduleColumn}
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1">{moduleColumn}</div>
      )}
    </div>
  );

  /**
   * The canvas: the site's preview, with what this workspace adds to it — the
   * way out, and what a pick on the page does here.
   */
  const canvasPane = open && (
    <SitePreview
      // On a phone the controls are the card's bottom edge, as the
      // Sketchpad's tools are its page's.
      docked={isPhone}
      route={canvasRoute}
      onRouteChange={onCanvasRouteChange}
      onRouteFollowed={onCanvasRouteFollowed}
      routes={canvasRoutes}
      /*
       * Leaving the canvas, said as well as drawn.
       *
       * An X on its own is ambiguous — it could close the page, the studio,
       * or the thing the page is showing — and this one does something worth
       * being sure about, so where the canvas is a region beside the editor
       * the word is there beside the icon.
       *
       * On a phone the icon alone: the preview is a pane of its own there,
       * reached from the pane bar, and this is the one way to stop the page
       * from it.
       */
      headerEnd={
        <>
          {/*
           * On a phone the preview is a pane of its own, away from Content's
           * strip, and the page is what a Select picks on: so Content's Select
           * is here too, where a pick is made and where it is stopped.
           */}
          {previewStatus}
          {isPhone && contentSelectButton(true)}
          <button
            type="button"
            aria-label="Exit Preview"
            title="Close the preview, and stop the page"
            onClick={onCloseCanvas}
            className={cn(
              "ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-md",
              // On a phone the height of the Select beside it.
              isPhone
                ? "h-[2.125rem] w-[2.125rem] justify-center"
                : "h-8 pl-2.5 pr-3",
              "border border-border-float bg-bg-float text-fg-secondary",
              "hover:text-fg-primary",
            )}
          >
            <X size={15} />
            {/* The word where there is room: on a phone the icon alone. */}
            {!isPhone && (
              <span className="text-xs font-medium">Exit Preview</span>
            )}
          </button>
        </>
      }
      /*
       * A phone starts on the phone layout, and that is not a nicety: a
       * 1280px page fitted into a phone-width pane lands at about 25%, which
       * is a thumbnail rather than a preview.
       */
      initialDevice={isPhone ? "mobile" : "desktop"}
      initialTransform={linkTransform}
      onTransformChange={onTransformChange}
      isPicking={isPicking}
      // Only where reloading means something. The demo page renders from
      // data that is already live, so it has nothing to fetch again.
      reloadable={renderCanvas !== undefined}
      onReload={onPreviewReload}
      onPageClick={() => setSelectedFieldId(null)}
      tone={codeMode && setup?.kind !== "bare" ? "proposal" : undefined}
      bare={setup?.kind === "bare"}
      headerCenter={setup?.kind === "pill" ? setup.pill : undefined}
      renderPage={(viewport) =>
        renderCanvas?.({
          ...viewport,
          onPicked,
          onPickingStopped: stopPicking,
        }) ??
        (page && (
          <CanvasPage
            page={page}
            device={viewport.device}
            selectedFieldId={isPicking ? selectedFieldId : null}
            attachedFieldIds={isPicking ? attachedFieldIds : []}
            onSelectField={(fieldId) => {
              if (!isPicking) return;
              setSelectedFieldId(fieldId);
              // The demo page's version of what a pick does on a real one: go
              // to the field. Kept in step deliberately, since this is the
              // copy the design is reviewed against.
              onPicked(null);
            }}
            isSelectMode={isPicking}
          />
        ))
      }
    />
  );

  if (isPhone) {
    return (
      <div className="absolute inset-0 bg-bg-canvas">
        {/*
         * The two panes, on a track that is MOVED rather than scrolled.
         *
         * This was a scroll-snap container, and the trouble with it was never
         * the animation: it was that "which mode am I in" was a scroll offset,
         * so anything that touched the layout could answer the question. The
         * panes change contents as they sit there — the fields column fills in
         * one row at a time as each schema resolves — and a snap container
         * re-snaps to the area it last considered current whenever its contents
         * change, so a mode you had just chosen would be quietly undone a frame
         * later. Reading the offset back to find the mode then agreed with the
         * undo and scrolled the rest of the way, and a tap looked like it did
         * nothing. Clicking inside the frame made it worse, because focusing a
         * frame makes the browser scroll it back into view and that cancels a
         * smooth scroll trying to take it off screen.
         *
         * Three refs and two timers existed to paper over that, and all of it
         * came down to owning a number the browser also owned. A transform is
         * not a position anything else writes to: the mode is the state, the
         * track follows it, and there is nothing to read back. The move is
         * still smooth, and swiping — which the snap container gave for free —
         * is what the strip of switches above replaces.
         *
         * `overflow-clip` rather than `overflow-hidden`, and that is the
         * load-bearing half of it. A hidden box whose content overflows is
         * still a scroll PORT — it just has no scrollbar — so anything that
         * reveals an element can move it. Which is not hypothetical here: the
         * canvas pane holds a same-origin frame, `scrollIntoView` inside such a
         * frame walks out of it and scrolls the embedder's containers, and
         * clicking inside a frame makes the browser reveal the frame itself.
         * Both reveal an ELEMENT rather than a pane, so both can leave the track
         * anywhere — half the editor and half the page, which is the state the
         * phone kept getting stuck in. A clipped box is not a scroll port at
         * all, so there is no offset for any of that to write to.
         */}
        <div
          className="h-full overflow-clip"
          style={
            open
              ? {
                  // Below the strip of Content's header on the editor's
                  // pane; on the page's, the strip is not there.
                  paddingTop:
                    pane === "editor" ? PHONE_STRIP_CLEARANCE : PHONE_STRIP_TOP,
                }
              : undefined
          }
        >
          {/*
           * The transform is dropped while the track is at rest, and that is
           * not a micro-optimisation.
           *
           * A transformed element is the containing block for every
           * `position: fixed` descendant, so `translateX(0%)` — a transform
           * that moves nothing — silently re-bases the whole editor pane's
           * fixed positioning onto this box. dnd-kit's `DragOverlay` is
           * `position: fixed` at the dragged row's CLIENT rect, and it is
           * rendered inside the list, so with the preview open its `top` was
           * resolved against a box already pushed down by
           * `PHONE_STRIP_CLEARANCE`: the card floated 132px below the finger,
           * and — because the same rect is what dnd-kit collides against —
           * dropping it landed the row about three positions too far down.
           *
           * `isolation` keeps the stacking context the transform used to
           * create, which the strip above depends on (see the `z-window` note
           * below); unlike a transform it does not touch fixed positioning.
           */}
          <div
            className="flex h-full w-full isolate"
            style={{
              ...(open && pane === "canvas"
                ? { transform: "translateX(-100%)" }
                : {}),
              transition: ease(["transform"]),
            }}
          >
            <div className="h-full w-full shrink-0">{column}</div>
            {/*
             * Mounted for as long as the canvas is open, whichever mode is on
             * screen. Switching modes must not cost a page load — see `open`.
             */}
            {open && (
              // `px-3`, with no top padding of its own: the track's
              // clearance above is the gap below the strip of switches, and
              // this pane adding another put the address bar 38px under it.
              <div
                data-val-pane="canvas"
                // Clears the floating pane bar (`PHONE_BOTTOM`).
                className="h-full w-full shrink-0 px-3"
                style={{ paddingBottom: PHONE_BOTTOM }}
              >
                {canvasPane}
              </div>
            )}
          </div>
        </div>
        {/*
         * The switches ride above the panes rather than inside one of them:
         * they reach across both, and belong to neither.
         *
         * `z-window` because the canvas pane's own route bar is at that level
         * and `relative` alone does not scope it — without this the address bar
         * of a page you are not looking at can paint over the strip.
         */}
        {open && pane === "editor" && (
          <div
            className="absolute inset-x-3 z-window flex items-center gap-2"
            style={{ top: PHONE_STRIP_TOP }}
          >
            <MobileModeToggle
              mode={mobileMode}
              onChange={setMobileMode}
              // Held back until there is one, so the tab does not read
              // "On page 0" at a page that has not answered yet.
              fieldCount={fieldCount > 0 ? fieldCount : undefined}
              animate={!reducedMotion}
            />
            <div className="ml-auto" />
            {contentSelectButton(true)}
          </div>
        )}
      </div>
    );
  }

  /** Whether the preview's column is there: the preview, or History. */
  const split = open || replacePreview !== undefined;
  const contentFolded = contentPlacement?.kind === "strip";
  /** Switched off from the top bar: still mounted, not on screen. */
  const contentHidden = contentPlacement?.kind === "hidden";
  const contentSheet = contentPlacement?.kind === "sheet";
  /** What is left of the column: the rail on a desktop, the gutter below. */
  const contentInset = breakpoint === "desktop" ? RAIL_WIDTH : GUTTER;
  const stripRoom =
    contentPlacement !== undefined && contentPlacement.kind === "strip"
      ? contentInset + contentPlacement.width + GAP
      : 0;

  return (
    <div
      ref={splitRef}
      className="absolute inset-0 flex overflow-hidden bg-bg-canvas"
    >
      {split && contentFolded && (
        <div className="relative h-full shrink-0" style={{ width: stripRoom }}>
          <PaneStrip
            panes={["content"]}
            onUse={() => onUseContent?.()}
            style={{ left: contentInset, width: contentPlacement.width }}
          />
        </div>
      )}
      <div
        onPointerDownCapture={onUseContent}
        style={{
          width: !split
            ? "100%"
            : contentSheet
              ? `${contentPlacement.width + contentInset}px`
              : columnPx !== null && !layoutPlacesContent
                ? `${columnPx}px`
                : contentPlacement?.kind === "column"
                  ? `${contentPlacement.width + contentInset}px`
                  : COLUMN_WIDTH,
          // A width being animated cannot also be dragged — the column would
          // lag a third of a second behind the pointer — so the transition
          // belongs to opening and closing, not to the drag.
          transition: isDragging ? undefined : ease(["width"]),
        }}
        className={cn(
          "relative h-full min-w-0 shrink-0",
          // Folded, it stays mounted, so coming back is where it was left.
          split && contentFolded && "hidden",
          contentHidden && "hidden",
          // A sheet over the preview: the same column, placed over it.
          split &&
            contentSheet &&
            "absolute inset-y-0 left-0 z-window bg-bg-canvas shadow-2xl",
        )}
      >
        {column}
      </div>
      {split && !contentFolded && !contentSheet && !contentHidden && (
        <ColumnDivider
          label="Resize the editor and canvas"
          edge="right"
          className="relative z-hover self-stretch"
          lineClassName="inset-y-14"
          onDraggingChange={setIsDragging}
          {...(layoutPlacesContent
            ? {
                width: contentPlacement.width,
                min: RESIZE_MIN.content,
                max: contentWidthMax ?? contentPlacement.width,
                onResize: (width: number) => onContentWidthChange(width),
                onReset: () => onContentWidthChange(null),
              }
            : {
                width: columnWidth,
                min: columnBounds.min,
                max: columnBounds.max,
                onResize: setColumnPx,
                onReset: () => setColumnPx(null),
              })}
        />
      )}
      {/*
       * Scales up as it arrives, so it reads as the page being placed beside
       * the editor rather than sliding in from off screen.
       *
       * `invisible` rather than only `opacity-0` when closed: a transparent
       * pane is still in the accessibility tree and still in the tab order,
       * so the canvas controls would be reachable on a page that has no
       * canvas open. `visibility` takes both away and still transitions.
       */}
      <div
        style={{ transition: ease(["opacity", "transform"]) }}
        className={cn(
          /*
           * `pl-1.5` against `pr-3`, which is not a typo: the two add up to
           * the same gap.
           *
           * The divider is a 12px hit area with its line down the middle (a
           * 1px target is a target nobody hits), so 6px of it is already on
           * this side of the line. Six more here puts the canvas 12px from the
           * line — the same 12px it keeps from the right edge of the window —
           * where it used to sit 6px off on the left and 12px off on the
           * right, which reads as the divider being nudged towards the page.
           */
          setup?.kind === "bare"
            ? // Under the setup's top bar, and nothing else around it.
              "min-w-0 flex-1 px-3 pt-[4.25rem] pb-3"
            : "min-w-0 flex-1 pt-20 pb-14 pl-1.5 pr-3",
          // With Content switched off the preview starts where it would
          // have: clear of the rail, or of the gutter.
          setup?.kind !== "bare" &&
            contentHidden &&
            (breakpoint === "desktop" ? "pl-[5.5rem]" : "pl-3"),
          split
            ? "scale-100 opacity-100"
            : "invisible pointer-events-none scale-95 opacity-0",
        )}
      >
        {replacePreview ?? canvasPane}
      </div>
    </div>
  );
}

/**
 * The On page view before the page has said what is on it.
 *
 * Almost always one thing: preview mode is off. This does not say so, and the
 * short line is the point — the canvas is holding the page, so the canvas knows
 * which of the several reasons it is, and it has the button. Two explanations
 * of one situation, on screen at the same time on a desktop, is one more than
 * the situation has.
 *
 * It used to carry that explanation itself: what preview mode is, what a page
 * without it does not do, and the caveat that a page which simply has no Val
 * content on it looks identical from here. All true, all already said by the
 * notice over the page, and none of it a thing to DO.
 *
 * This used to be no tab at all. The switch appeared only once there was a list
 * to show, so the one state where someone needs to be told something was the
 * state with nothing to click, and the view read as a feature that comes and
 * goes. Saying it here costs a tab that is occasionally empty and buys an
 * answer to "where did On page go".
 */
function FieldsAwaitingPage({
  onGoToPreview,
}: {
  /** Absent where the page is already on screen beside this column. */
  onGoToPreview?: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-border-float bg-bg-float px-6 text-center">
      <ListTree size={20} className="text-fg-secondary-alt" />
      <div className="space-y-1.5">
        <h2 className="text-[0.8125rem] font-medium text-fg-primary">
          Nothing reported yet
        </h2>
        <p className="text-[0.6875rem] leading-relaxed text-fg-secondary-alt">
          The preview says why, and has the button that fixes it.
        </p>
      </div>
      {onGoToPreview && (
        <button
          type="button"
          onClick={onGoToPreview}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-3",
            "border border-border-float bg-bg-float-raised text-xs font-medium",
            "text-fg-secondary hover:text-fg-primary",
          )}
        >
          <Eye size={13} />
          Go to Preview
        </button>
      )}
    </div>
  );
}

/** Which half of the workspace a phone is showing. */
export type WorkspacePane = "editor" | "canvas";

/**
 * Where a phone is looking: one of the two left-hand views, or the page.
 *
 * The view and the pane, as the one question they are on a screen that can only
 * show one of them at a time. See `mobileMode` in `PageWorkspace`.
 */
type MobileMode = "normal" | "fields";

/** One option on {@link MobileModeToggle}. */
type MobileModeOption = {
  value: MobileMode;
  label: string;
  icon: LucideIcon;
  badge?: number;
};

/** Where the thumb sits, in pixels from the inside of the control's border. */
type SegmentedThumb = { left: number; width: number };

/**
 * A switch whose selected state travels between the options.
 *
 * The thumb moves rather than the highlight jumping, because on a phone the
 * switch and the panes do the same thing — the track slides to the mode the
 * thumb slid to — and a control that slides says that, where one that blinks
 * between two colours does not.
 *
 * Each option is as wide as what is written on it, so every label gets the
 * SAME padding either side of it. Equal columns (`auto-cols-fr`) did not: the
 * widest option decides the column, so it ends up flush against its own
 * padding while every shorter one is centred in the slack left over. On the
 * canvas switch that is "On page 18" against "Structure" — the count made the
 * on-page option the wide one, so the selected pill looked tight around
 * "On page 18" and roomy around "Structure", from the same `px-4`.
 *
 * The price is that the thumb can no longer be "one column, moved by one
 * column": it is measured off the selected button instead, which is what
 * {@link SegmentedThumb} holds.
 */
function SegmentedControl<T extends string>({
  label,
  value,
  onChange,
  options,
  animate,
  compact,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{
    value: T;
    label: string;
    icon: LucideIcon;
    /** Shown after the label, held back. */
    badge?: number;
  }>;
  animate: boolean;
  /**
   * The tighter padding, for where the room is not there.
   *
   * The phone strip carries three options and the exit button on one line that
   * does not wrap, in `viewport - 24`; at the roomier padding that line runs off
   * a 390px screen and takes Preview — the only visible way to the page — with
   * it. Every option still gets the same padding as every other, which is what
   * this control is for; there is just less of it.
   */
  compact?: boolean;
}) {
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<SegmentedThumb | null>(null);

  /*
   * Measured, and re-measured whenever a label's width can have changed.
   *
   * A layout effect rather than an effect: the first measurement has to land
   * before the browser paints, or the thumb is drawn at zero width and then
   * springs open. The observer covers the rest — a webfont arriving, the badge
   * going from 9 to 10, the control being laid out in a narrower column.
   */
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null) {
      return;
    }
    const measure = () => {
      const buttons = list.querySelectorAll("button");
      const selected = buttons[index];
      if (selected === undefined) {
        return;
      }
      // Against the padding box, which is what `absolute; left: 0` is measured
      // from — `clientLeft` takes the border back off.
      const left =
        selected.getBoundingClientRect().left -
        list.getBoundingClientRect().left -
        list.clientLeft;
      const width = selected.getBoundingClientRect().width;
      setThumb((current) =>
        current !== null && current.left === left && current.width === width
          ? current
          : { left, width },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    list
      .querySelectorAll("button")
      .forEach((button) => observer.observe(button));
    return () => observer.disconnect();
    // `options.length` rather than `options`: the array is a literal at every
    // call site, so depending on it would tear down and re-observe on every
    // render. What the effect reads off it is how many buttons there are; a
    // label or badge that changes width is what the observer is for.
  }, [index, options.length]);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      className="relative inline-flex rounded-md border border-border-float bg-bg-float p-0.5"
    >
      {/*
       * Only once there is a measurement to draw it at.
       *
       * Not `width: 0` until then: a transition runs off the style the element
       * was last painted with, and measuring forces a style recalculation — so
       * a thumb that exists at zero width has a zero width to animate FROM,
       * and every mount of the control played the pill growing out of nothing.
       * A node that was not there has no previous style, so its first paint is
       * simply where it belongs.
       */}
      {thumb !== null && (
        <span
          aria-hidden
          style={{
            width: thumb.width,
            transform: `translateX(${thumb.left}px)`,
            transition: animate
              ? `transform ${SWITCH_MS}ms ${OPEN_EASE}, width ${SWITCH_MS}ms ${OPEN_EASE}`
              : undefined,
          }}
          className="absolute inset-y-0.5 left-0 rounded bg-bg-float-raised shadow-sm"
        />
      )}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            // Above the thumb, which is painted behind the whole row.
            "relative inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded text-[0.6875rem] transition-colors",
            compact ? "px-2.5" : "px-4",
            value === option.value
              ? "font-medium text-fg-primary"
              : "text-fg-secondary hover:text-fg-primary",
          )}
        >
          <option.icon size={12} />
          {option.label}
          {option.badge !== undefined && (
            <span className="tabular-nums text-fg-secondary-alt">
              {option.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * The phone's one switch: the module's own content, the fields the page
 * reported, or the page.
 *
 * Three options in reading order, left to right, matching where each one puts
 * you. Structure and On page are both the left pane and sit together on the
 * left; Preview is the pane to their right and sits on the right. Every option
 * names a destination — there is no "Editor" meaning "away from the page",
 * which is what the pair of two-state switches this replaces ended up saying.
 */
function MobileModeToggle({
  mode,
  onChange,
  fieldCount,
  animate,
}: {
  mode: MobileMode;
  onChange: (mode: MobileMode) => void;
  /** How many fields the page reported. Absent shows On page with no count. */
  fieldCount?: number;
  animate: boolean;
}) {
  const options: ReadonlyArray<MobileModeOption> = [
    { value: "normal", label: "Content", icon: MousePointerSquareDashed },
    {
      value: "fields",
      label: "On this page",
      icon: ListTree,
      badge: fieldCount,
    },
  ];
  return (
    <SegmentedControl
      label="Workspace view"
      value={mode}
      onChange={onChange}
      animate={animate}
      options={options}
      // Only ever on the phone strip, which is where the room runs out.
      compact
    />
  );
}

/**
 * The module's own content, or the fields Val found on the page.
 *
 * Two labelled states rather than one button that toggles, so the control
 * says which view you are in as well as where you can go.
 *
 * "Structure" and "On page" name what each one holds, which the pair they
 * replace did not: "Normal" said only that the other one was not, and
 * "Fields" is what both of them are made of. The difference is scope — one is
 * everything in this module, the other is what this page rendered — and the
 * labels are the only place a reader can learn that.
 */
function ViewToggle({
  view,
  onChange,
  fieldCount,
  animate,
}: {
  view: CanvasView;
  onChange: (view: CanvasView) => void;
  /** How many fields the page reported. Shown on the Fields tab. */
  fieldCount?: number;
  animate: boolean;
}) {
  return (
    <SegmentedControl
      label="Preview view"
      value={view}
      onChange={onChange}
      animate={animate}
      options={[
        {
          value: "normal",
          label: "Content",
          icon: MousePointerSquareDashed,
        },
        {
          value: "fields",
          label: "On this page",
          icon: ListTree,
          badge: fieldCount,
        },
      ]}
    />
  );
}
