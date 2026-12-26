import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  bridgeAnswers,
  bridgeInfoOf,
  capabilitiesOf,
  DEFAULT_CANVAS_SELECTION,
  DEFAULT_CANVAS_SELECTION_SOFT,
  INTERACT_SETTLE_TIMEOUT_MS,
  interactCapability,
  interactOutcomeOf,
  isValCanvasPageMessage,
  type CanvasRequest,
  type InlineEditCandidate,
  type InlineEditValue,
  type InlineRect,
  type InlineRichTextNode,
  type InlineSelection,
  type PageAction,
  type PageInteraction,
  type PageInteractOutcome,
  type PageApproval,
  type PageState,
  type PageLocation,
  type PageLogLevel,
  type PageLogSnapshot,
  type PageScreenshot,
  type PageSnapshot,
  type QuickPreviewFiles,
  type PickedElement,
  type PickModifier,
  VAL_CANVAS_MESSAGE,
  ValCanvasElement,
  type ValCanvasComponentEdit,
  type ValCanvasPageMessage,
  ValCanvasStudioMessage,
  withValCanvasParam,
  type HeldKey,
} from "@valbuild/shared/internal";
import { useValSystem } from "../../../stores/react/SystemContext";
import { ModuleFilePath, SourcePath } from "@valbuild/core";
import { CanvasPinch } from "./CanvasWindow";
import { CanvasPreviewStatus } from "./CanvasPreviewNotice";
import { CANVAS_DEVICE_WIDTHS, CanvasDevice, CanvasPoint } from "./types";
import type { CanvasAddress } from "./frameAddress";
import { useFrameAddress } from "./useFrameAddress";
import {
  INTERACT_ANSWER_MARGIN_MS,
  PageNoAnswerError,
  PageRefusedError,
  PageReloadedError,
  sitePathOf,
  trustedApproval,
} from "./canvasInteraction";
import {
  frameHasContent,
  frameHasFocus,
  sameDocument,
  withQuickPreview,
  type CanvasDocument,
} from "./canvasSwap";
import {
  useValCatchUp,
  useValSourceUpdates,
} from "../../../stores/react/ValOverlayEmitter";
import {
  relayedRead,
  type HeldVersions,
} from "../../../stores/react/sourceRelay";
import type { ModuleVersion } from "@valbuild/shared/internal";
import { unansweredRequestError, type FrameBridge } from "./canvasCapabilities";
import { connectRenderTarget } from "../../../proposals/renders";
import {
  INLINE_TOOLBAR_ATTRIBUTE,
  PREVIEW_VIEW_CONTROL_ATTRIBUTE,
  type InlineEditLocation,
  type ViewportBox,
} from "./placeInlineToolbar";
import {
  type CanvasTextFields,
  NO_CANVAS_TEXT_FIELDS,
} from "./canvasTextFields";
import type { CanvasListLimits } from "./canvasListLimits";

/**
 * How the frame is currently doing.
 *
 * `waiting` is not the same as `no-draft-mode`: a page that has not answered
 * yet might be about to, and telling someone their preview is broken while it
 * is still loading is worse than saying nothing. The distinction is a timeout,
 * because a page that is not in draft mode has nothing to say — the bridge that
 * would speak is not mounted, so silence is the only signal there is.
 */
type FrameState =
  | { status: "waiting" }
  | {
      status: "ready";
      draftMode: boolean;
      /** What the page said it holds a draft of: see `ready` in the protocol. */
      holds: readonly ModuleFilePath[];
      /** The version it holds each at, where it said. */
      holdsVersions: HeldVersions;
    }
  | { status: "no-answer" };

/**
 * How long to wait for the page to announce itself before assuming it cannot.
 *
 * Generous, because the first load of a route in `next dev` compiles it. The
 * cost of being wrong in this direction is a spinner that lingers; in the other
 * it is telling someone to enable a mode that is already on.
 */
export const ANSWER_TIMEOUT_MS = 8000;

/**
 * How often a document swapped in is looked at, once it has said it is
 * there, for something rendered in it: the one it replaces is taken off the
 * screen when there is, and never before one look.
 */
export const SWAP_PAINT_MS = 50;

/**
 * How long that goes on at most. A page that says it is there and has
 * nothing in its `<body>` is a blank page by its own design, and it is
 * shown as one.
 */
export const SWAP_PAINT_MAX_MS = 3_000;

/** How often a new document held for a focused page looks again. */
export const FOCUS_RECHECK_MS = 500;

const NO_HOLDS: readonly ModuleFilePath[] = [];
/** A page that said no versions: everything it holds is sent. */
const NO_HELD_VERSIONS: HeldVersions = {};

export type CanvasFrameProps = {
  /** The page's own URL, e.g. `/blogs/blog1`. */
  url: string;
  width: number | string;
  height: number | string;
  /**
   * Whether this Studio's edits are relayed into the page. Off when the page is
   * not this Studio's content: a proposal's page reads its own drafts, and the
   * site's would be the wrong ones. The page is still told when there is
   * nothing to wait for (`sourcesSynced`), and not what this Studio's server
   * confirms (`confirmed`), which is about other content.
   */
  relaySources?: boolean;
  /** Bumped to reload. */
  reloadKey: number;
  /**
   * Which document of the page to hold, besides the reloads asked for: moves
   * when the server serves another build (`useServedBuild`), or when code
   * mode's status asks for the page again. A new value is a new document,
   * exactly as a new `reloadKey` is.
   */
  documentKey?: string | number;
  /**
   * A quick preview to show (`quickPreview.ts`): the page is opened as it
   * (`?val_quick=<id>`) instead of the served build. Its files must already
   * be stored, through `onQuickPreviewStorer`. `null` for the served build.
   *
   * Like a new `documentKey`, a new one waits while the page has the focus
   * -- someone typing in it, or using it -- and comes in once they leave it,
   * where they were: the same path, scrolled the same.
   */
  quickPreviewId?: string | null;
  /**
   * A document said it is there: which quick preview it is, or `null` for
   * the served build. Called once per document.
   */
  onDocument?: (document: { quick: string | null }) => void;
  /** Whether a click on the page picks the element under it. */
  isPicking: boolean;
  /**
   * What to outline the page's content in, from the project's accent.
   *
   * A prop rather than a `useTheme()` call here: this component is rendered
   * directly by the canvas tests, which mount it with no providers at all.
   * Absent means Val's own green — see `DEFAULT_CANVAS_SELECTION`.
   */
  selectionColors?: { selection: string; selectionSoft: string };
  /** The path to outline, or null for none. */
  highlightedPath: SourcePath | null;
  /** The elements Val tracks on the page, as the page reports them. */
  onElements?: (elements: ValCanvasElement[], lists: SourcePath[]) => void;
  /** Something on the page was picked. */
  onPick?: (paths: SourcePath[]) => void;
  /**
   * Picking ANY element (`pickElements` in
   * `valCanvasProtocol`): `null` off, absent never sent. `isPicking` is the
   * other kind, of the fields Val tagged.
   */
  elementPicking?: {
    active: boolean;
    modifier: PickModifier;
    keepPicked: boolean;
    /** Only Val's fields: the Studio's assistant outside code mode. */
    fieldsOnly?: boolean;
    /** The outline's colour, instead of the selection colour: code mode's. */
    color?: string;
  } | null;
  onPickElement?: (element: PickedElement) => void;
  /** Esc on the page while `elementPicking.active`. */
  onElementPickingStopped?: () => void;
  /** Esc on the page while `isPicking`. */
  onPickingStopped?: () => void;
  /**
   * Editing on the page (Select & edit: `useCanvasInlineEdit`). A new request
   * asks the page to put the caret in one of these fields where it shows
   * it; `null` ends an edit that is going on. The page answers each
   * request once, with `onInlineEditStarted` or `onInlineEditUnavailable`
   * -- at once, without asking, when its bridge predates editing in place.
   */
  inlineEdit?: {
    requestId: string;
    candidates: InlineEditCandidate[];
  } | null;
  /**
   * The caret is in the field at `path`, on the page: in answer to
   * `requestId`, or -- `null` -- started by the page on a click, from
   * `textFields`. False: the Studio will not have it, and the page is told
   * to stop.
   */
  onInlineEditStarted?: (requestId: string | null, path: SourcePath) => boolean;
  /**
   * What the page is told of its texts ahead of a click, while Select is on:
   * what lets it start an edit in the click itself, and keep an emptied
   * text pointable. See `canvasTextFields.ts`.
   */
  textFields?: CanvasTextFields;
  /**
   * Which lists of components on the page this person may not add to or
   * remove from, so the page can leave those controls out.
   */
  listLimits?: CanvasListLimits;
  /** Something was typed there: the field's new value, whole. */
  onInlineEdit?: (path: SourcePath, value: InlineEditValue) => void;
  /**
   * The edit ended: on the page (Enter, Esc, the focus going elsewhere), or
   * with the document it was in, when the frame loads another.
   */
  onInlineEditEnded?: (path: SourcePath) => void;
  /** The page can edit none of what was offered. */
  /**
   * `keys`: what was pressed on the page while it was asked, for the field
   * that opens in the column instead.
   */
  onInlineEditUnavailable?: (requestId: string, keys: HeldKey[]) => void;
  /**
   * What is selected in a richtext being edited on the page: what the
   * Studio's formatting controls act on.
   */
  onInlineEditSelection?: (
    path: SourcePath,
    selection: InlineSelection | null,
  ) => void;
  /**
   * What one of those controls made of the document: sent to the page when
   * `id` changes, to be shown in the text being typed in.
   */
  inlineEditApply?: {
    id: number;
    path: SourcePath;
    value: InlineRichTextNode[];
    selection: InlineSelection | null;
  } | null;
  /**
   * A control pressed with only a caret: the marks the next text typed on
   * the page has. Sent to the page when `id` changes.
   */
  inlineEditMarks?: {
    id: number;
    path: SourcePath;
    styles: string[] | null;
    selection: InlineSelection | null;
  } | null;
  /**
   * Handed the way to find the text being edited in the Studio's own
   * viewport, and to put the focus back in it -- and `null` when the frame
   * goes. The frame is the one that knows: it is scaled and moved, and the
   * page only knows where things are inside itself.
   */
  onInlineEditPlace?: (place: InlineEditPlace | null) => void;
  /**
   * A two-finger gesture on the page.
   *
   * Relayed rather than observed: a frame keeps its own touches, so nothing the
   * studio listens for ever sees a finger that landed here. See
   * `ValCanvasBridge` and the `pinch` message in `valCanvasProtocol`.
   */
  onPinch?: (gesture: CanvasPinch) => void;
  /** A ctrl/cmd + wheel zoom over the page, relayed for the same reason. */
  onZoom?: (factor: number, center: CanvasPoint) => void;
  /**
   * Bumped to turn preview mode on.
   *
   * A key rather than a method, for the reason `reloadKey` is one: the act is a
   * NAVIGATION of the frame, and only the thing holding the frame can perform
   * it. The notice that offers the button sits outside the canvas's zoom
   * transform — see `CanvasPreviewNotice` — so it cannot hold the frame.
   *
   * Ignored at its initial value, so mounting does not enable anything.
   */
  enableKey?: number;
  /**
   * How the conversation with the page is going.
   *
   * Reported rather than rendered here, because the thing that renders it must
   * not be inside the zoom transform: a status bar that shrinks to 7px at
   * auto-fit is not a status bar. See `CanvasPreviewNotice`.
   */
  onStatusChange?: (status: CanvasPreviewStatus) => void;
  /**
   * The modules the page could not show the Studio's content of, because it
   * was made with another schema than the page's build has (`codeChanged`):
   * the page shows its own for them. Empty when a new document loads, and
   * when the page's code catches up. See `CanvasCodeChangedNotice`.
   */
  onCodeChanged?: (modules: ModuleFilePath[]) => void;
  /**
   * The editor arranged a list of components on the page itself
   * (`ValComponentEditor`): moved one, removed one, asked to add one. The
   * page can only ask - see `useCanvasComponentEdits`, which writes it.
   */
  onComponentEdit?: (edit: ValCanvasComponentEdit) => void;
  /**
   * EXPERIMENTAL: the editor asked, from the controls over a component on
   * the page, to see it in the Components view.
   */
  onOpenComponent?: (path: SourcePath) => void;
  /** Whether the page says it is re-rendering. See `ValCanvasBridge`. */
  onRefreshingChange?: (isRefreshing: boolean) => void;
  /** Where the page is, as it moves: its path and scroll (`location`). */
  onLocation?: (location: PageLocation) => void;
  /**
   * Where the frame really is, as it moves: what the address bar shows. Not
   * only Val's pages, which say so themselves (`location`), but any page on
   * the site, and another site a link on the page went to. See
   * `CanvasAddress`.
   *
   * A `url` that moves to where the frame already is does not load it again:
   * that is the Studio catching up with a link followed on the page.
   */
  onAddress?: (address: CanvasAddress) => void;
  /**
   * Where each new document is scrolled to once it says it is there: a
   * new build swapped in where the last one was.
   */
  scrollTo?: { x: number; y: number } | null;
  /**
   * Handed the way to read the page (`readPage`), and `null` when the frame
   * goes: the assistant's `read_page`.
   */
  onPageReader?: (reader: PageReader | null) => void;
  /**
   * Handed the way to take a picture of the page (`screenshotPage`), and
   * `null` when the frame goes.
   */
  onPageCamera?: (camera: PageCamera | null) => void;
  /**
   * Handed the way to read what the page logged as going wrong
   * (`readPageLog`), and `null` when the frame goes: the assistant's
   * `read_page_log`.
   */
  onPageLogReader?: (reader: PageLogReader | null) => void;
  /**
   * Handed the way to store a quick preview's files in the page's worker
   * (`quickPreview`), and `null` when the frame goes.
   */
  onQuickPreviewStorer?: (store: QuickPreviewStorer | null) => void;
  /**
   * Handed the way to use the page (`interact`), and `null` when the frame
   * goes: the assistant's `interact_page`.
   */
  onPageInteractor?: (interactor: PageInteractor | null) => void;
  /**
   * Change the width the page is shown at, as the toolbar's device switch
   * does: what `interact_page`'s `viewport` calls, so there is one way the
   * preview is sized. Absent where the width is not the frame's to change
   * (Review's comparison sets it for both sides).
   */
  onDeviceChange?: (device: CanvasDevice) => void;
};

/** Where the text being edited on the page is, and how to get back to it. */
export type InlineEditPlace = {
  /** `null` while the page has not said, or nothing is being edited. */
  locate: () => InlineEditLocation | null;
  /** Put the focus back in the page, where the caret is. */
  focus: () => void;
};

/**
 * What `interact_page` asks of the preview: an action on the page, or one
 * the Studio does to the frame -- open a path on the site, change its width
 * -- after which the page is asked to `settle`.
 */
export type PageInteractRequest = {
  action:
    | PageAction
    | { kind: "open"; path: string }
    | { kind: "viewport"; device: CanvasDevice };
  /** At most this many items in the outline read afterwards. */
  maxItems?: number;
  /**
   * The fingerprint of the element the person allowed this click or
   * Enter/Space on (`ActionApproval`). Set by the Studio's gate after the
   * person's Allow, never from the model's arguments.
   */
  approved?: string;
};

/** What the preview answers `interact_page`. */
export type PageInteractAnswer =
  | {
      status: "done";
      interaction: PageInteraction;
      /** The action took the frame to another document. */
      navigated: boolean;
    }
  /**
   * The page tried to send data, held unsent: the person has to allow it,
   * which is a `release` of `approval.hold`. Checked by the Studio
   * (`trustedApproval`) before it is handed on.
   */
  | { status: "needs-approval"; approval: PageApproval };

/**
 * Use the page: see `pageInteraction.ts`. Rejects with what to tell the
 * model when it cannot be done.
 */
export type PageInteractor = (
  request: PageInteractRequest,
) => Promise<PageInteractAnswer>;

/** Store a quick preview's files at the page's origin: see `quickPreview.ts`. */
export type QuickPreviewStorer = (
  id: string,
  files: QuickPreviewFiles,
) => Promise<void>;

/** How long a page is given to store a quick preview. */
export const QUICK_PREVIEW_STORE_TIMEOUT_MS = 45_000;

/** Read what is on the page: see `readPageSnapshot`. */
export type PageReader = (options: {
  selector?: string;
  maxItems?: number;
}) => Promise<PageSnapshot>;

/** What a read sent to a document that was replaced before it answered says. */
const PAGE_RELOADED =
  "The page was replaced (it reloaded or navigated) before it answered, so it was asked nothing.";

/** How long a page is given to answer `readPage`. */
export const PAGE_READ_TIMEOUT_MS = 5000;

/** Take a picture of the page: see `screenshotPage`. */
export type PageCamera = (options: {
  fullPage?: boolean;
}) => Promise<PageScreenshot>;

/** Read what the page logged as going wrong: see `pageLog.ts`. */
export type PageLogReader = (options: {
  sinceNavigation?: boolean;
  levels?: PageLogLevel[];
}) => Promise<PageLogSnapshot>;

/** How long a page is given to draw itself: a long page with many images is slow. */
export const PAGE_SCREENSHOT_TIMEOUT_MS = 30_000;

/**
 * The running site, in a frame, talking to the studio.
 *
 * Two things make this more than an `<iframe src>`.
 *
 * The first is preview mode. Val only decorates a page with `data-val-path`
 * when it is rendering draft content, so without preview mode the canvas shows
 * the *published* page and nothing on it is selectable — which looks like a
 * broken canvas rather than a mode that is off. So the frame waits to be told,
 * and says so when it is not.
 *
 * The second is that a frame is a different document. Selecting an element on
 * the page, outlining the one being edited, knowing where anything is — none of
 * that can be read across the boundary, so the page reports it instead. See
 * `valCanvasProtocol`.
 */
export function CanvasFrame({
  url,
  width,
  height,
  relaySources = true,
  reloadKey,
  documentKey = 0,
  quickPreviewId = null,
  onDocument,
  isPicking,
  selectionColors,
  highlightedPath,
  onElements,
  onPick,
  elementPicking,
  onPickElement,
  onElementPickingStopped,
  onPickingStopped,
  inlineEdit = null,
  onInlineEditStarted,
  onInlineEdit,
  onInlineEditEnded,
  onInlineEditUnavailable,
  onInlineEditSelection,
  inlineEditApply = null,
  inlineEditMarks = null,
  onInlineEditPlace,
  textFields,
  listLimits,
  onPinch,
  onZoom,
  onRefreshingChange,
  enableKey = 0,
  onStatusChange,
  onCodeChanged,
  onComponentEdit,
  onOpenComponent,
  onLocation,
  onAddress,
  scrollTo = null,
  onPageReader,
  onPageCamera,
  onPageLogReader,
  onQuickPreviewStorer,
  onPageInteractor,
  onDeviceChange,
}: CanvasFrameProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const valSystem = useValSystem();
  const [state, setState] = useState<FrameState>({ status: "waiting" });
  const [isEnabling, setIsEnabling] = useState(false);
  /**
   * Bumped every time the page announces itself.
   *
   * The catch-up snapshot below has to run once per DOCUMENT, and `reloadKey`
   * only counts the reloads the studio asked for. A page reloads itself too —
   * `next dev` does it when a `.val.ts` changes, which is exactly what
   * publishing writes — and that new document arrives as another `ready` with
   * the same `draftMode`, so nothing in `state` changes and the effect keyed on
   * it did not re-run. The document then kept whatever the server rendered
   * until the next keystroke happened to relay something, which with auto-save
   * on is how the canvas came to sit on pre-publish content.
   *
   * A counter rather than a flag: `ready` is also posted when draft mode
   * changes, and re-sending the snapshot then is harmless — it is the same
   * sources again.
   */
  const [documentEpoch, setDocumentEpoch] = useState(0);

  /**
   * The path most recently picked ON the page.
   *
   * A pick is followed by a highlight of the thing picked, and asking the page
   * to scroll to it is asking it to reveal something the finger is still on.
   * Harmless in itself, and not harmless in practice: the page's scroll walks
   * out of the frame and moves the studio's own containers with it, which on a
   * phone is how a pick ended up back on the canvas — or half way to it.
   *
   * Consumed by the highlight it suppresses, rather than held: what it excuses
   * is the ONE highlight that follows a pick. Left standing, it would go on
   * suppressing the scroll for that field however you arrived at it later — a
   * row in the fields column, a search hit — where finding it on the page is the
   * whole point.
   *
   * A ref because it is not rendered and must not cause one: it is read while
   * deciding what to send, and written from a message handler.
   */
  const pickedHere = useRef<SourcePath | null>(null);
  /**
   * The field being edited on the page, from the page saying it started
   * until it says it ended. A ref: it is read to decide what to send and to
   * say an edit ended with its document, never rendered.
   */
  const inlineEditing = useRef<SourcePath | null>(null);
  /** Where the page last said that text and its caret are, inside itself. */
  const inlineRects = useRef<{
    rect: InlineRect;
    caret: InlineRect | null;
  } | null>(null);

  /*
   * The document the frame holds, which follows the one asked for
   * (`documentKey`, `quickPreviewId`) -- except while the page has the
   * focus. Then a new build or quick preview waits, and comes in once the
   * person leaves the page, at the path and scroll they were at.
   */
  const wanted = useMemo<CanvasDocument>(
    () => ({ documentKey, quick: quickPreviewId }),
    [documentKey, quickPreviewId],
  );
  const [held, setHeld] = useState<CanvasDocument>(wanted);
  /** Where the page last said it was (`location`). */
  const lastLocation = useRef<PageLocation | null>(null);
  /**
   * Where the Studio last loaded the frame, which is `url` -- unless `url`
   * moved to where the frame had already gone by itself (a link followed on
   * the page, reported by `onAddress`). Loading it again then would be a
   * second, pointless load of the page on screen, which also throws away its
   * scroll and anything typed into it. A reload is always a load of `url`.
   *
   * A document swapped in is opened where the last one was (`at`), not at
   * `url`: the page it was swapped on, until the Studio asks for another --
   * picked in Pages, typed in the address bar -- which opens where it says.
   *
   * `loads` counts the loads asked for, and is in the frame's key: after a
   * link was followed, the frame's `src` is still the route it was loaded at,
   * so going back to that route is a load the `src` alone would not show.
   */
  const [loaded, setLoaded] = useState({ url, reloadKey, at: url, loads: 0 });
  /** Where a document swapped in is scrolled to, once it is there. */
  const swapScroll = useRef<{ x: number; y: number } | null>(null);
  /*
   * The document a swap replaces, left on screen over the one loading under
   * it until that one says it is there: the page it shows is taken away when
   * there is another to look at, never for a blank frame. `epoch` is the
   * {@link documentEpoch} the swap was made at -- the next one is the new
   * document's.
   *
   * Only for a swap: the same page, as another build or quick preview. A
   * reload the person asked for and another route load in the open, as they
   * did, because what was there is what they asked to be rid of.
   */
  const [leaving, setLeaving] = useState<{
    key: string;
    src: string;
    epoch: number;
  } | null>(null);
  /**
   * How many swaps there have been, in the frame's key: a swap is always a
   * new `<iframe>`, also back to a document the canvas held a moment ago.
   * Without it that frame's key is the one still leaving, React hands the
   * old element back as the frame, and the canvas waits for a `ready` that
   * document said long ago.
   */
  const [swaps, setSwaps] = useState(0);
  /** The frame as it is rendered now, for the swap to leave on screen. */
  const frameNow = useRef<{
    key: string;
    src: string;
    epoch: number;
    answered: boolean;
  } | null>(null);
  useEffect(() => {
    if (sameDocument(held, wanted)) return;
    const swap = (): boolean => {
      if (frameHasFocus(frameRef.current)) return false;
      // Someone is editing a text on the page. The focus alone does not
      // say so: a press on the Studio's own formatting toolbar takes it
      // for a moment, and a swap then would end the edit with its document.
      if (inlineEditing.current !== null) return false;
      const at = lastLocation.current;
      swapScroll.current =
        at === null ? null : { x: at.scrollX, y: at.scrollY };
      if (at !== null) setLoaded((before) => ({ ...before, at: at.path }));
      const now = frameNow.current;
      setLeaving((before) => {
        if (now === null) return before;
        // One still leaving: it stays, over a document nobody has seen yet.
        if (before !== null) return { ...before, epoch: now.epoch };
        // A page that never answered is not worth keeping on screen.
        if (!now.answered) return null;
        return { key: now.key, src: now.src, epoch: now.epoch };
      });
      setSwaps((count) => count + 1);
      setHeld(wanted);
      return true;
    };
    if (swap()) return;
    const root = frameRef.current?.getRootNode() ?? null;
    const retry = () => void swap();
    // Focus moving into the Studio says it at once; a page left for another
    // window says nothing, so it is looked at now and then too.
    root?.addEventListener("focusin", retry);
    const timer = setInterval(retry, FOCUS_RECHECK_MS);
    return () => {
      root?.removeEventListener("focusin", retry);
      clearInterval(timer);
    };
  }, [held, wanted, url]);
  const openAt = loaded.at;
  const heldQuick = useRef(held.quick);
  heldQuick.current = held.quick;

  // The URL the frame is actually given: the page, marked as a canvas load so
  // it renders itself without its own overlay.
  const frameSrc = useMemo(
    () => withValCanvasParam(withQuickPreview(openAt, held.quick)),
    [openAt, held.quick],
  );
  // The page is the Studio's own origin: the canvas frames the site it is on.
  const origin = typeof window === "undefined" ? "" : window.origin;

  /** Send one message into the frame. */
  const send = useCallback(
    (message: ValCanvasStudioMessage) => {
      // The page's origin -- the Studio's own -- named rather than left as `*`.
      frameRef.current?.contentWindow?.postMessage(message, origin);
    },
    [origin],
  );

  /**
   * What the document said it answers (`ready`), and the modules it read:
   * `null` until it says. A ref, as it is read when a request is made,
   * not rendered.
   */
  const bridge = useRef<FrameBridge | null>(null);
  const bridgeHolds = useRef<readonly ModuleFilePath[]>(NO_HOLDS);
  /** Why the page will not answer `request`: see `unansweredRequestError`. */
  const unanswered = useCallback((request: CanvasRequest): Error | null => {
    const error = unansweredRequestError(request, bridge.current);
    // A bridge that cannot answer this (not ready, or older than the
    // Studio): the page is not answering it, whatever is asked.
    return error === null ? null : new PageNoAnswerError(error);
  }, []);

  /**
   * How many documents have said `ready`, and who is waiting for the next:
   * an interaction that took the frame to another document (`interactPage`).
   * Refs, as they are read and written by handlers, never rendered.
   */
  const documentsSeen = useRef(0);
  /** The last document's id (`ready`'s `document`), where it said one. */
  const lastDocument = useRef<string | null>(null);
  const documentWaiters = useRef(new Set<() => void>());
  /**
   * `interact` requests the page has not answered yet, by id, with the
   * document they were sent to: an answer from any other is not theirs.
   */
  const interactions = useRef(
    new Map<
      string,
      {
        document: string | null;
        answer: (outcome: PageInteractOutcome | null) => void;
      }
    >(),
  );
  /**
   * Interactions waiting on the frame, told when the Studio loads it again
   * itself -- a new build, a quick preview, another route: that document is
   * not one the action took the page to, and must not be read as if it were.
   */
  const interruptions = useRef(new Set<(error: Error) => void>());
  const loads = loaded.loads;
  const frameIdentity = `${frameSrc}\n${loads}\n${held.documentKey}`;
  const frameKey = `${frameSrc}-${loads}-${held.documentKey}-${swaps}`;
  const { observe, onFrameLoad, observedPath } = useFrameAddress({
    frameRef,
    frameKey,
    askedPath: openAt,
    onAddress,
  });
  /*
   * `loaded` follows the props: see there. A layout effect, so the frame is
   * loaded before anything is painted. The render before it still has the
   * last `loaded`, and nothing in the frame's key is a prop for that reason:
   * the key moves with `loads`, so that render keeps the frame as it is
   * rather than load it at the route it is leaving, and the next loads it
   * once, where it should be.
   */
  useLayoutEffect(() => {
    setLoaded((before) => {
      if (before.url === url && before.reloadKey === reloadKey) return before;
      if (before.reloadKey === reloadKey && url === observedPath) {
        return { ...before, url };
      }
      return { url, reloadKey, at: url, loads: before.loads + 1 };
    });
  }, [url, reloadKey, observedPath]);
  frameNow.current = {
    key: frameKey,
    src: frameSrc,
    epoch: documentEpoch,
    answered: state.status === "ready",
  };
  // Another page, or a reload asked for: nothing of the last one is kept.
  const lastAsked = useRef({ url, reloadKey });
  useEffect(() => {
    if (
      lastAsked.current.url === url &&
      lastAsked.current.reloadKey === reloadKey
    ) {
      return;
    }
    lastAsked.current = { url, reloadKey };
    setLeaving(null);
  }, [url, reloadKey]);
  // The new document is there (and has had a moment to paint), or will not
  // be: either way the old one has nothing left to stand in for.
  const leavingEpoch = leaving?.epoch ?? null;
  useEffect(() => {
    if (leavingEpoch === null) return;
    if (state.status === "no-answer") {
      setLeaving(null);
      return;
    }
    if (documentEpoch === leavingEpoch) return;
    /*
     * It said it is there, which is its bridge mounting, not its page being
     * drawn: a quick preview renders in the browser from an emptied
     * `<body>`, and a route can still be loading its own code. So the old
     * document goes when the new one has something in it.
     */
    let looks = 0;
    const timer = setInterval(() => {
      looks += 1;
      if (
        frameHasContent(frameRef.current) ||
        looks * SWAP_PAINT_MS >= SWAP_PAINT_MAX_MS
      ) {
        setLeaving(null);
      }
    }, SWAP_PAINT_MS);
    return () => clearInterval(timer);
  }, [leavingEpoch, documentEpoch, state.status]);
  const isSwapping = leaving !== null && leaving.key !== frameKey;
  const lastFrameIdentity = useRef(frameIdentity);
  useEffect(() => {
    if (lastFrameIdentity.current === frameIdentity) return;
    lastFrameIdentity.current = frameIdentity;
    const error = new Error(
      "The Studio loaded the preview again while the action ran (a new build, a quick preview, or another page picked in the Studio), so what happened after it cannot be told apart. Read the page with read_page, and do the action again if it is still needed.",
    );
    for (const interrupt of Array.from(interruptions.current)) {
      interrupt(error);
    }
  }, [frameIdentity]);

  // A reload is a new document, so whatever the last one said no longer holds.
  useEffect(() => {
    bridge.current = null;
    bridgeHolds.current = NO_HOLDS;
    setState({ status: "waiting" });
    onRefreshingChange?.(false);
  }, [frameSrc, loads, held.documentKey, onRefreshingChange]);

  useEffect(() => {
    if (state.status !== "waiting") return;
    const timer = setTimeout(
      () => setState({ status: "no-answer" }),
      ANSWER_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [state.status, frameSrc, loads, held.documentKey]);

  // What the page says.
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      // Only this frame, and only messages shaped like the protocol: a window
      // hears from anything holding a handle on it.
      if (event.source !== frameRef.current?.contentWindow) return;
      if (!isValCanvasPageMessage(event.data)) return;
      const message = event.data;
      if (message.type === "ready") {
        // Read leniently: a shape this Studio does not expect is as if
        // absent, never a reason to ignore the page altogether.
        const capabilities = capabilitiesOf(message.capabilities);
        const info = bridgeInfoOf(message.bridge);
        bridge.current = {
          ...(capabilities !== undefined ? { capabilities } : {}),
          ...(info !== undefined ? { bridge: info } : {}),
        };
        bridgeHolds.current = message.holds ?? NO_HOLDS;
        // A new document: an edit that was going on in the last one went
        // with it, and that page is not there to say so.
        const cutShort = inlineEditing.current;
        if (cutShort !== null) {
          inlineEditing.current = null;
          inlineRects.current = null;
          onInlineEditEnded?.(cutShort);
        }
        setState({
          status: "ready",
          draftMode: message.draftMode,
          holds: message.holds ?? [],
          holdsVersions: message.holdsVersions ?? {},
        });
        // The page may be a newer build than this Studio -- a proposal
        // built since it loaded -- and its paths name fields this Studio
        // has not got: read the manifest now, so the build's code is in
        // before the editor picks one, not after (`BuildCode`)
        valSystem?.system.checkCodeNow();
        setDocumentEpoch((epoch) => epoch + 1);
        // An interaction waiting for another document (`interactPage`):
        // this one, unless it is the same document speaking again.
        const document =
          typeof message.document === "string" ? message.document : null;
        if (document === null || document !== lastDocument.current) {
          lastDocument.current = document;
          documentsSeen.current += 1;
          for (const waiter of Array.from(documentWaiters.current)) waiter();
          // A read sent to the document that went is never answered: it
          // ends now, saying so, instead of waiting out its timeout.
          for (const gone of Array.from(sentToGoneDocument.current)) gone();
          sentToGoneDocument.current.clear();
          // A quick preview handed to the document that went: that one
          // will never answer, and this one has not heard of it. On a
          // site's first proposal the page reloads (code mode turned on)
          // just as the Studio hands it over, so without this it waits out
          // the whole timeout for an answer that cannot come.
          resendQuickPreviews.current();
        }
        onDocument?.({ quick: heldQuick.current });
        setIsEnabling(false);
        // A new document says again what it could not read, if anything.
        onCodeChanged?.([]);
      } else if (message.type === "elements") {
        onElements?.(message.elements, message.lists ?? []);
      } else if (message.type === "refreshing") {
        onRefreshingChange?.(message.pending);
      } else if (message.type === "pinch") {
        onPinch?.({
          phase: message.phase,
          span: message.span,
          center: message.center,
        });
      } else if (message.type === "zoom") {
        onZoom?.(message.factor, message.center);
      } else if (message.type === "elementPicked") {
        onPickElement?.(message.element);
      } else if (message.type === "elementPickingStopped") {
        onElementPickingStopped?.();
      } else if (message.type === "pickingStopped") {
        onPickingStopped?.();
      } else if (message.type === "location") {
        lastLocation.current = {
          path: message.path,
          scrollX: message.scrollX,
          scrollY: message.scrollY,
        };
        onLocation?.({
          path: message.path,
          scrollX: message.scrollX,
          scrollY: message.scrollY,
        });
        observe(message.path);
      } else if (message.type === "quickPreviewStored") {
        const storing = storings.current.get(message.id);
        if (storing === undefined) return;
        storings.current.delete(message.id);
        storing.settle(message.error);
      } else if (message.type === "pageRead") {
        const reading = readings.current.get(message.requestId);
        if (reading === undefined) return;
        readings.current.delete(message.requestId);
        reading(message);
      } else if (message.type === "codeChanged") {
        onCodeChanged?.(message.modules);
      } else if (message.type === "inlineEditStarted") {
        inlineEditing.current = message.path;
        if (onInlineEditStarted?.(message.requestId, message.path) === false) {
          inlineEditing.current = null;
          send({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
        }
      } else if (message.type === "inlineEdit") {
        onInlineEdit?.(message.path, message.value);
      } else if (message.type === "inlineEditEnded") {
        if (inlineEditing.current === message.path) {
          inlineEditing.current = null;
          inlineRects.current = null;
        }
        onInlineEditEnded?.(message.path);
      } else if (message.type === "inlineEditSelection") {
        if (inlineEditing.current !== message.path) return;
        inlineRects.current = {
          rect: message.rect,
          caret: message.caret ?? null,
        };
        onInlineEditSelection?.(message.path, message.selection);
      } else if (message.type === "inlineEditUnavailable") {
        onInlineEditUnavailable?.(message.requestId, message.keys ?? []);
      } else if (message.type === "pageLogRead") {
        const reading = logReadings.current.get(message.requestId);
        if (reading === undefined) return;
        logReadings.current.delete(message.requestId);
        reading(message);
      } else if (message.type === "interacted") {
        const interacting = interactions.current.get(message.requestId);
        if (interacting === undefined) return;
        // Answered by the document it was asked of, or it is not the answer:
        // any script of the site sees the request in its window.
        if (
          interacting.document !== null &&
          message.document !== interacting.document
        ) {
          return;
        }
        interactions.current.delete(message.requestId);
        interacting.answer(interactOutcomeOf(message.outcome));
      } else if (message.type === "componentEdit") {
        onComponentEdit?.(message.edit);
      } else if (message.type === "openComponent") {
        onOpenComponent?.(message.path);
      } else if (message.type === "pageScreenshot") {
        const shooting = shootings.current.get(message.requestId);
        if (shooting === undefined) return;
        shootings.current.delete(message.requestId);
        shooting(message);
      } else if (message.type === "rendered") {
        // The page wrote the id on itself: `read_page` reads it from there.
      } else {
        pickedHere.current = message.paths[0] ?? null;
        onPick?.(message.paths);
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [
    send,
    valSystem,
    onElements,
    onPick,
    onPickElement,
    onElementPickingStopped,
    onPickingStopped,
    onInlineEditStarted,
    onInlineEdit,
    onInlineEditEnded,
    onInlineEditUnavailable,
    onInlineEditSelection,
    onPinch,
    onZoom,
    onRefreshingChange,
    onLocation,
    observe,
    onDocument,
    onCodeChanged,
    onComponentEdit,
    onOpenComponent,
  ]);

  /**
   * What each read waiting for the page does when the document it was sent
   * to is replaced (a navigation, a reload, a quick preview coming to the
   * front): it ends at once, as `PageReloadedError`, and the assistant's
   * tools ask the new document (`runTool`).
   */
  const sentToGoneDocument = useRef(new Set<() => void>());

  /** `readPage` requests the page has not answered yet, by id. */
  const readings = useRef(
    new Map<
      string,
      (answer: Extract<ValCanvasPageMessage, { type: "pageRead" }>) => void
    >(),
  );
  const readPage = useCallback<PageReader>(
    (options) =>
      new Promise<PageSnapshot>((resolve, reject) => {
        const refused = unanswered("readPage");
        if (refused !== null) return reject(refused);
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const gone = () => {
          clearTimeout(timer);
          readings.current.delete(requestId);
          reject(new PageReloadedError(PAGE_RELOADED));
        };
        sentToGoneDocument.current.add(gone);
        const timer = setTimeout(() => {
          sentToGoneDocument.current.delete(gone);
          readings.current.delete(requestId);
          reject(
            new PageNoAnswerError(
              "The page did not answer. It may still be loading, or its Val packages may be older than the Studio's and cannot be read from here.",
            ),
          );
        }, PAGE_READ_TIMEOUT_MS);
        readings.current.set(requestId, (answer) => {
          clearTimeout(timer);
          sentToGoneDocument.current.delete(gone);
          if (answer.snapshot !== null) {
            // What the page read, which the page said in `ready`.
            resolve({ ...answer.snapshot, modules: [...bridgeHolds.current] });
          } else {
            reject(new Error(answer.error ?? "The page could not be read."));
          }
        });
        send({
          val: VAL_CANVAS_MESSAGE,
          type: "readPage",
          requestId,
          ...(options.selector !== undefined
            ? { selector: options.selector }
            : {}),
          ...(options.maxItems !== undefined
            ? { maxItems: options.maxItems }
            : {}),
        });
      }),
    [send, unanswered],
  );
  useEffect(() => {
    if (onPageReader === undefined) return;
    onPageReader(readPage);
    return () => onPageReader(null);
  }, [onPageReader, readPage]);

  /** `readPageLog` requests the page has not answered yet, by id. */
  const logReadings = useRef(
    new Map<
      string,
      (answer: Extract<ValCanvasPageMessage, { type: "pageLogRead" }>) => void
    >(),
  );
  const readPageLog = useCallback<PageLogReader>(
    (options) =>
      new Promise<PageLogSnapshot>((resolve, reject) => {
        const refused = unanswered("readPageLog");
        if (refused !== null) return reject(refused);
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const gone = () => {
          clearTimeout(timer);
          logReadings.current.delete(requestId);
          reject(new PageReloadedError(PAGE_RELOADED));
        };
        sentToGoneDocument.current.add(gone);
        const timer = setTimeout(() => {
          sentToGoneDocument.current.delete(gone);
          logReadings.current.delete(requestId);
          reject(
            new PageNoAnswerError(
              "The page did not answer. It may still be loading: try again in a moment.",
            ),
          );
        }, PAGE_READ_TIMEOUT_MS);
        logReadings.current.set(requestId, (answer) => {
          clearTimeout(timer);
          sentToGoneDocument.current.delete(gone);
          if (answer.log !== null) resolve(answer.log);
          else
            reject(
              new Error(answer.error ?? "The page's log could not be read."),
            );
        });
        send({
          val: VAL_CANVAS_MESSAGE,
          type: "readPageLog",
          requestId,
          ...(options.sinceNavigation !== undefined
            ? { sinceNavigation: options.sinceNavigation }
            : {}),
          ...(options.levels !== undefined ? { levels: options.levels } : {}),
        });
      }),
    [send, unanswered],
  );
  useEffect(() => {
    if (onPageLogReader === undefined) return;
    onPageLogReader(readPageLog);
    return () => onPageLogReader(null);
  }, [onPageLogReader, readPageLog]);

  /** `screenshotPage` requests the page has not answered yet, by id. */
  const shootings = useRef(
    new Map<
      string,
      (
        answer: Extract<ValCanvasPageMessage, { type: "pageScreenshot" }>,
      ) => void
    >(),
  );
  const screenshotPage = useCallback<PageCamera>(
    (options) =>
      new Promise<PageScreenshot>((resolve, reject) => {
        const refused = unanswered("screenshotPage");
        if (refused !== null) return reject(refused);
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const gone = () => {
          clearTimeout(timer);
          shootings.current.delete(requestId);
          reject(new PageReloadedError(PAGE_RELOADED));
        };
        sentToGoneDocument.current.add(gone);
        const timer = setTimeout(() => {
          sentToGoneDocument.current.delete(gone);
          shootings.current.delete(requestId);
          reject(
            new PageNoAnswerError(
              "The page did not answer. It may still be loading, or its Val packages may be older than the Studio's and cannot take a picture.",
            ),
          );
        }, PAGE_SCREENSHOT_TIMEOUT_MS);
        shootings.current.set(requestId, (answer) => {
          clearTimeout(timer);
          sentToGoneDocument.current.delete(gone);
          if (answer.screenshot !== null) resolve(answer.screenshot);
          else
            reject(
              new Error(answer.error ?? "The page could not be pictured."),
            );
        });
        send({
          val: VAL_CANVAS_MESSAGE,
          type: "screenshotPage",
          requestId,
          ...(options.fullPage !== undefined
            ? { fullPage: options.fullPage }
            : {}),
        });
      }),
    [send, unanswered],
  );
  useEffect(() => {
    if (onPageCamera === undefined) return;
    onPageCamera(screenshotPage);
    return () => onPageCamera(null);
  }, [onPageCamera, screenshotPage]);

  /**
   * Quick previews the page has not said it stored, by id, with their files,
   * so a document that replaces the one they were handed to can be handed
   * them again (`resendQuickPreviews`).
   */
  const storings = useRef(
    new Map<
      string,
      {
        files: Parameters<QuickPreviewStorer>[1];
        settle: (error?: string) => void;
      }
    >(),
  );
  const storeQuickPreview = useCallback<QuickPreviewStorer>(
    (id, files) =>
      new Promise<void>((resolve, reject) => {
        const refused = unanswered("quickPreview");
        if (refused !== null) return reject(refused);
        const timer = setTimeout(() => {
          storings.current.delete(id);
          reject(
            new Error(
              "The page did not take the quick preview. Its Val packages may be older than the Studio's: build the proposal instead.",
            ),
          );
        }, QUICK_PREVIEW_STORE_TIMEOUT_MS);
        storings.current.set(id, {
          files,
          settle: (error) => {
            clearTimeout(timer);
            if (error === undefined) resolve();
            else reject(new Error(error));
          },
        });
        send({ val: VAL_CANVAS_MESSAGE, type: "quickPreview", id, files });
      }),
    [send, unanswered],
  );
  /**
   * Hand every quick preview still waiting to the document that just said
   * `ready`. The wait keeps its first deadline: a reload does not buy more
   * time. A document that cannot take one ends that wait at once, with why.
   */
  const resendQuickPreviews = useRef(() => {});
  resendQuickPreviews.current = () => {
    for (const [id, { files, settle }] of Array.from(storings.current)) {
      const refused = unanswered("quickPreview");
      if (refused !== null) {
        storings.current.delete(id);
        settle(refused.message);
        continue;
      }
      send({ val: VAL_CANVAS_MESSAGE, type: "quickPreview", id, files });
    }
  };
  useEffect(() => {
    if (onQuickPreviewStorer === undefined) return;
    onQuickPreviewStorer(storeQuickPreview);
    return () => onQuickPreviewStorer(null);
  }, [onQuickPreviewStorer, storeQuickPreview]);

  /**
   * Wait until a document after the `seen`th says `ready`, until `deadline`.
   * Counted rather than awaited from now, so a document that arrived while
   * nobody was waiting yet is not waited for again.
   */
  const nextDocument = useCallback(
    (seen: number, deadline: number) =>
      new Promise<void>((resolve, reject) => {
        if (documentsSeen.current > seen) return resolve();
        const timer = setTimeout(
          () => {
            documentWaiters.current.delete(arrived);
            interruptions.current.delete(interrupted);
            reject(
              new Error(
                `The preview started loading another page, and none arrived within ${Math.round(INTERACT_SETTLE_TIMEOUT_MS / 1000)} seconds. It may still be loading (read_page in a moment says), it may have downloaded a file, or it went to a page that is not the site's own -- which the Studio cannot read.`,
              ),
            );
          },
          Math.max(0, deadline - Date.now()),
        );
        const arrived = () => {
          clearTimeout(timer);
          documentWaiters.current.delete(arrived);
          interruptions.current.delete(interrupted);
          resolve();
        };
        const interrupted = (error: Error) => {
          clearTimeout(timer);
          documentWaiters.current.delete(arrived);
          interruptions.current.delete(interrupted);
          reject(error);
        };
        documentWaiters.current.add(arrived);
        interruptions.current.add(interrupted);
      }),
    [],
  );

  /**
   * Ask the page to do one action and wait for its answer -- or for the
   * next document, when the page was replaced without saying so first.
   */
  const askToInteract = useCallback(
    (
      action: PageAction,
      options: {
        deadline: number;
        maxItems?: number;
        logFrom?: "action" | "document";
        approved?: string;
      },
    ) =>
      new Promise<PageInteractOutcome | "replaced">((resolve, reject) => {
        // A bridge that cannot hold what the page sends is never asked to
        // act: `release` is how it answers the person.
        const refused =
          unanswered(interactCapability(action.kind)) ??
          unanswered("interact:release");
        if (refused !== null) return reject(refused);
        const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const remaining = Math.max(0, options.deadline - Date.now());
        const done = () => {
          clearTimeout(timer);
          interactions.current.delete(requestId);
          documentWaiters.current.delete(replaced);
          interruptions.current.delete(interrupted);
        };
        const interrupted = (error: Error) => {
          done();
          reject(error);
        };
        interruptions.current.add(interrupted);
        const timer = setTimeout(() => {
          done();
          reject(
            new Error(
              "The page did not answer. It may still be loading: read_page in a moment says what it shows.",
            ),
          );
        }, remaining + INTERACT_ANSWER_MARGIN_MS);
        const replaced = () => {
          done();
          resolve("replaced");
        };
        documentWaiters.current.add(replaced);
        interactions.current.set(requestId, {
          document: lastDocument.current,
          answer: (outcome) => {
            done();
            if (outcome === null) {
              reject(
                new Error(
                  "The page answered in a way this Studio does not understand: its Val package may be newer than the Studio. Reload the Studio.",
                ),
              );
            } else {
              resolve(outcome);
            }
          },
        });
        send({
          val: VAL_CANVAS_MESSAGE,
          type: "interact",
          requestId,
          action,
          timeoutMs: remaining,
          ...(options.maxItems !== undefined
            ? { maxItems: options.maxItems }
            : {}),
          ...(options.logFrom !== undefined
            ? { logFrom: options.logFrom }
            : {}),
          ...(options.approved !== undefined
            ? { approved: options.approved }
            : {}),
        });
      }),
    [send, unanswered],
  );

  const sizeTo = useRef(onDeviceChange);
  sizeTo.current = onDeviceChange;
  const interactPage = useCallback<PageInteractor>(
    async (request) => {
      // The one bound on all of it: see `INTERACT_SETTLE_TIMEOUT_MS`.
      const deadline = Date.now() + INTERACT_SETTLE_TIMEOUT_MS;
      const maxItems = request.maxItems;
      const where = (): PageState => ({
        url: lastLocation.current?.path ?? url,
      });

      /**
       * What the page asked the person about, checked before any of it is
       * shown -- every field of it is the page's (`trustedApproval`). What
       * cannot be shown is refused, and the page told so, which drops what
       * it held.
       */
      const approvalAnswer = (approval: PageApproval): PageInteractAnswer => {
        const trusted = trustedApproval(approval, origin);
        if ("error" in trusted) {
          if (approval.kind === "requests") {
            void askToInteract(
              { kind: "release", hold: approval.hold, allow: false },
              { deadline: Date.now() + INTERACT_ANSWER_MARGIN_MS },
            ).catch(() => {});
          }
          throw new PageRefusedError(trusted.error);
        }
        return { status: "needs-approval", approval: trusted.approval };
      };

      /**
       * The document the action took the frame to, once it said `ready`:
       * asked to settle and read, its log from when it started loading.
       * Again for each document after it -- a redirect, a page that
       * navigates on load -- until one stays, or the time is up.
       */
      const settleNewDocument = async (
        seen: number,
        did: string,
        before: PageState,
      ): Promise<PageInteractAnswer> => {
        for (;;) {
          await nextDocument(seen, deadline);
          // The one bound holds here too: a page that reloads itself, or
          // redirects to itself, would otherwise be followed for ever.
          if (Date.now() >= deadline) {
            throw new Error(
              `The page kept loading new pages -- a redirect or a reload that repeats -- and did not stay on one within ${Math.round(INTERACT_SETTLE_TIMEOUT_MS / 1000)} seconds. read_page_log may say why.`,
            );
          }
          seen = documentsSeen.current;
          const outcome = await askToInteract(
            { kind: "settle" },
            {
              deadline,
              logFrom: "document",
              ...(maxItems !== undefined ? { maxItems } : {}),
            },
          );
          if (outcome === "replaced" || outcome.status === "leaving") {
            continue;
          }
          if (outcome.status === "refused") {
            throw new PageRefusedError(outcome.error);
          }
          if (outcome.status === "needs-approval") {
            // The new page tried to send something while it settled, after
            // it said `ready`: held, and asked about like any other. What it
            // sent while it LOADED, before then, was not held -- nothing
            // runs in a document before it does.
            return approvalAnswer(outcome.approval);
          }
          return {
            status: "done",
            interaction: { ...outcome.interaction, did, before },
            navigated: true,
          };
        }
      };

      const action = request.action;
      if (action.kind === "open") {
        // Asked before navigating, so a page that cannot answer is refused
        // with nothing changed.
        const refused =
          unanswered("interact:settle") ?? unanswered("interact:release");
        if (refused !== null) throw refused;
        const target = sitePathOf(action.path, origin);
        if ("error" in target) throw new Error(target.error);
        const frame = frameRef.current;
        if (frame === null) throw new Error("The preview is not open.");
        const before = where();
        const seen = documentsSeen.current;
        // As turning preview mode on does: a navigation of the frame, which
        // the new document answers with `ready`. What the frame said so far
        // stands until it does: a navigation that never lands (a hash on
        // the same page, an empty answer, a download) leaves it as it was.
        frame.src = withValCanvasParam(
          withQuickPreview(target.path, heldQuick.current),
        );
        return settleNewDocument(seen, `opened ${target.path}`, before);
      }

      let did: string | null = null;
      let outcome: PageInteractOutcome | "replaced";
      const seen = documentsSeen.current;
      if (action.kind === "viewport") {
        const resize = sizeTo.current;
        if (resize === undefined) {
          throw new Error(
            "The preview's width is set by what it is shown beside here, not by the preview: it cannot be changed from the assistant.",
          );
        }
        // Asked before resizing, so an older page is refused with nothing
        // changed.
        const refused =
          unanswered("interact:settle") ?? unanswered("interact:release");
        if (refused !== null) throw refused;
        const width = CANVAS_DEVICE_WIDTHS[action.device];
        did = `set the preview to ${action.device} width (${width}px)`;
        // The settle is asked for FIRST, so its hold is up before the page
        // is resized -- best effort: the page hears the message and the
        // resize as two separate tasks, in the order the browser runs them.
        const settling = askToInteract(
          { kind: "settle", width },
          { deadline, ...(maxItems !== undefined ? { maxItems } : {}) },
        );
        resize(action.device);
        outcome = await settling;
      } else {
        outcome = await askToInteract(action, {
          deadline,
          ...(maxItems !== undefined ? { maxItems } : {}),
          ...(request.approved !== undefined
            ? { approved: request.approved }
            : {}),
        });
      }
      if (outcome === "replaced") {
        // Gone without saying so first: the next document says what it is.
        return settleNewDocument(
          seen,
          did ?? `did ${action.kind} on the page, and it loaded another`,
          where(),
        );
      }
      switch (outcome.status) {
        case "leaving":
          return settleNewDocument(seen, outcome.did, outcome.before);
        case "needs-approval":
          return approvalAnswer(outcome.approval);
        case "refused":
          throw new PageRefusedError(outcome.error);
        case "done":
          return {
            status: "done",
            interaction:
              did === null
                ? outcome.interaction
                : { ...outcome.interaction, did },
            navigated: false,
          };
      }
    },
    [askToInteract, nextDocument, unanswered, origin, url],
  );
  useEffect(() => {
    if (onPageInteractor === undefined) return;
    onPageInteractor(interactPage);
    return () => onPageInteractor(null);
  }, [onPageInteractor, interactPage]);

  // A document swapped in, scrolled to where the one before it was.
  useEffect(() => {
    const at = swapScroll.current;
    if (at === null || documentEpoch === 0) return;
    swapScroll.current = null;
    send({ val: VAL_CANVAS_MESSAGE, type: "scrollTo", x: at.x, y: at.y });
  }, [send, documentEpoch]);

  /*
   * The frame's first document, scrolled to where it is told to be -- once:
   * a page the person then navigates in, or that reloads itself, is where
   * they took it, not where the build before it was.
   */
  const scrolled = useRef(false);
  const scrollX = scrollTo?.x ?? null;
  const scrollY = scrollTo?.y ?? null;
  useEffect(() => {
    if (scrolled.current || scrollX === null || scrollY === null) return;
    if (documentEpoch === 0) return;
    scrolled.current = true;
    send({ val: VAL_CANVAS_MESSAGE, type: "scrollTo", x: scrollX, y: scrollY });
  }, [send, scrollX, scrollY, documentEpoch]);

  // Picking and highlighting are pushed rather than set on the frame: they are
  // properties of the page's behaviour, and only the page can apply them.
  useEffect(() => {
    send({ val: VAL_CANVAS_MESSAGE, type: "setPicking", picking: isPicking });
  }, [send, isPicking, state.status]);

  /*
   * Editing on the page. Each request is asked once, by its id -- the
   * candidates are a new array every time and say nothing about whether the
   * request is new.
   */
  const inlineRequestId = inlineEdit?.requestId ?? null;
  const inlineCandidates = useRef(inlineEdit?.candidates ?? []);
  inlineCandidates.current = inlineEdit?.candidates ?? [];
  const unavailable = useRef(onInlineEditUnavailable);
  unavailable.current = onInlineEditUnavailable;
  useEffect(() => {
    if (inlineRequestId === null) {
      // Withdrawn while the caret is still on the page: the page is told.
      // An edit the page ended itself needs nothing said.
      if (inlineEditing.current !== null) {
        send({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
      }
      return;
    }
    // A page whose bridge predates editing in place never answers: said for
    // it, so the pick opens the field in the column as it always did.
    if (!bridgeAnswers(bridge.current?.capabilities, "editInline")) {
      unavailable.current?.(inlineRequestId, []);
      return;
    }
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "editInline",
      requestId: inlineRequestId,
      candidates: inlineCandidates.current,
    });
  }, [send, inlineRequestId]);
  /*
   * The page's texts, said ahead of a click: whenever what would be said
   * changes, and again to every new document. Only while Select is on --
   * the page uses it for nothing else, and a value per edit is a message
   * per edit -- and compared by value, as every render builds it afresh.
   */
  const sentTextFields =
    textFields === undefined
      ? undefined
      : isPicking
        ? textFields
        : NO_CANVAS_TEXT_FIELDS;
  const textFieldsKey = useMemo(
    () =>
      sentTextFields === undefined ? null : JSON.stringify(sentTextFields),
    [sentTextFields],
  );
  const textFieldsToSend = useRef(sentTextFields);
  textFieldsToSend.current = sentTextFields;
  useEffect(() => {
    const fields = textFieldsToSend.current;
    if (fields === undefined || documentEpoch === 0) return;
    send({ val: VAL_CANVAS_MESSAGE, type: "textFields", ...fields });
  }, [send, textFieldsKey, documentEpoch]);

  // What may be done to the lists on the page, by value for the same reason.
  const listLimitsKey = useMemo(
    () => (listLimits === undefined ? null : JSON.stringify(listLimits)),
    [listLimits],
  );
  const listLimitsToSend = useRef(listLimits);
  listLimitsToSend.current = listLimits;
  useEffect(() => {
    const limits = listLimitsToSend.current;
    if (limits === undefined || documentEpoch === 0) return;
    send({ val: VAL_CANVAS_MESSAGE, type: "listLimits", ...limits });
  }, [send, listLimitsKey, documentEpoch]);

  // Leaving Select leaves all of it, the caret on the page included.
  useEffect(() => {
    if (!isPicking && inlineEditing.current !== null) {
      send({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
    }
  }, [send, isPicking]);

  // What one of the Studio's formatting controls made of the text.
  const applyId = inlineEditApply?.id ?? null;
  const applying = useRef(inlineEditApply);
  applying.current = inlineEditApply;
  useEffect(() => {
    const apply = applying.current;
    if (applyId === null || apply === null) return;
    if (inlineEditing.current !== apply.path) return;
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "applyInlineEdit",
      path: apply.path,
      value: apply.value,
      selection: apply.selection,
    });
  }, [send, applyId]);
  // ...and what a control pressed with only a caret means for the next text.
  const marksId = inlineEditMarks?.id ?? null;
  const marking = useRef(inlineEditMarks);
  marking.current = inlineEditMarks;
  useEffect(() => {
    const marks = marking.current;
    if (marksId === null || marks === null) return;
    if (inlineEditing.current !== marks.path) return;
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "markInlineEdit",
      path: marks.path,
      styles: marks.styles,
      selection: marks.selection,
    });
  }, [send, marksId]);

  const locateInlineEdit = useCallback((): InlineEditLocation | null => {
    const frame = frameRef.current;
    const at = inlineRects.current;
    if (frame === null || at === null || inlineEditing.current === null) {
      return null;
    }
    const box = frame.getBoundingClientRect();
    // The frame is laid out at the page's own size and then scaled: what
    // the page measured in its pixels is that many of these.
    const scale = frame.offsetWidth > 0 ? box.width / frame.offsetWidth : 1;
    const inStudio = (rect: InlineRect): ViewportBox => ({
      top: box.top + rect.top * scale,
      left: box.left + rect.left * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    });
    return {
      field: inStudio(at.rect),
      caret: at.caret === null ? null : inStudio(at.caret),
      clip: visibleBox(frame),
    };
  }, []);
  const focusFrame = useCallback(() => {
    // The frame, and then the text in it: a document that lost the focus
    // to the one around it has forgotten which of its elements had it.
    frameRef.current?.contentWindow?.focus();
    send({ val: VAL_CANVAS_MESSAGE, type: "focusInlineEdit" });
  }, [send]);

  /*
   * A press anywhere in the Studio ends the edit, but for two kinds of
   * thing.
   *
   * The page no longer ends it when the focus leaves for the Studio -- it
   * cannot tell the controls from the rest (`onFocusOut` in
   * `inlineEditing.ts`) -- so the Studio says. On `window`, capturing, and
   * by the composed path: the Studio is in a shadow root, and from outside
   * it every press looks like a press on its host.
   *
   * What does not end it:
   *
   * - **The floating controls** (`INLINE_TOOLBAR_ATTRIBUTE`): they act on
   *   the text being typed in.
   * - **The preview's view controls** (`PREVIEW_VIEW_CONTROL_ATTRIBUTE`):
   *   zoom in and out, fit, the device widths, and the window the page is
   *   scrolled and pinched in. They change how the page is LOOKED at and
   *   leave the document as it is, and someone zooming in to see what they
   *   are typing is still typing it. The floating controls follow the text
   *   (they ask where it is every frame), and once the press is over the
   *   caret is put back in the text: the button took the focus.
   *
   * Everything else ends it, deliberately: the reload button and the
   * address bar replace the document the caret is in, Exit Preview and
   * turning Select off leave the mode, and a press in the column is the
   * person turning to the column. Ending writes what was typed at once
   * (`useCanvasInlineEdit`'s `onEnded`), so none of them loses a letter.
   */
  const viewControlRelease = useRef<(() => void) | null>(null);
  useEffect(() => {
    const forgetRelease = () => {
      viewControlRelease.current?.();
      viewControlRelease.current = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      forgetRelease();
      const editing = inlineEditing.current;
      if (editing === null) return;
      const path = event.composedPath();
      const on = (attribute: string) =>
        path.some(
          (target) =>
            target instanceof Element && target.hasAttribute(attribute),
        );
      if (on(INLINE_TOOLBAR_ATTRIBUTE)) return;
      if (on(PREVIEW_VIEW_CONTROL_ATTRIBUTE)) {
        /*
         * Back to the text once the press is done, and after what it did
         * (a click comes after the release). Only if it is still the same
         * edit, and forgotten at the next press: a scrollbar being dragged
         * may never say it was released.
         */
        let timer: ReturnType<typeof setTimeout> | null = null;
        const onRelease = () => {
          window.removeEventListener("pointerup", onRelease, true);
          window.removeEventListener("pointercancel", onRelease, true);
          timer = setTimeout(() => {
            timer = null;
            if (inlineEditing.current === editing) focusFrame();
          }, 0);
        };
        window.addEventListener("pointerup", onRelease, true);
        window.addEventListener("pointercancel", onRelease, true);
        viewControlRelease.current = () => {
          window.removeEventListener("pointerup", onRelease, true);
          window.removeEventListener("pointercancel", onRelease, true);
          if (timer !== null) clearTimeout(timer);
        };
        return;
      }
      send({ val: VAL_CANVAS_MESSAGE, type: "stopInlineEdit" });
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      forgetRelease();
    };
  }, [send, focusFrame]);
  useEffect(() => {
    if (onInlineEditPlace === undefined) return;
    onInlineEditPlace({ locate: locateInlineEdit, focus: focusFrame });
    return () => onInlineEditPlace(null);
  }, [onInlineEditPlace, locateInlineEdit, focusFrame]);

  // Whole, every time, and again for every new document: a reload starts the
  // page's picker afresh.
  const pickActive = elementPicking?.active === true;
  const pickModifier = elementPicking?.modifier ?? "alt";
  const keepPicked = elementPicking?.keepPicked !== false;
  const pickFieldsOnly = elementPicking?.fieldsOnly === true;
  const pickColor = elementPicking?.color;
  const pickEnabled =
    elementPicking === undefined ? undefined : elementPicking !== null;
  useEffect(() => {
    if (pickEnabled === undefined) return;
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "pickElements",
      enabled: pickEnabled,
      active: pickActive,
      modifier: pickModifier,
      keepPicked,
      // Only when asked for, so a page is sent what it was sent before.
      ...(pickFieldsOnly ? { fieldsOnly: true } : {}),
      ...(pickColor !== undefined ? { color: pickColor } : {}),
    });
  }, [
    send,
    pickEnabled,
    pickActive,
    pickModifier,
    keepPicked,
    pickFieldsOnly,
    pickColor,
    state.status,
    documentEpoch,
  ]);

  /**
   * The outline colours, pushed for a stronger reason than picking is.
   *
   * The page has none of Val's stylesheet, so a project's accent cannot reach
   * the outlines by cascade the way it reaches everything else in the studio —
   * the tokens are not overridden in that document, they are absent. Telling
   * the page is the only route.
   *
   * Keyed on `state.status` as well as on the colours, because a reload is a
   * new document: the bridge starts again at Val's green and has to be told
   * afresh. Same reason `setPicking` above is.
   */
  useEffect(() => {
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "theme",
      selection: selectionColors?.selection ?? DEFAULT_CANVAS_SELECTION,
      selectionSoft:
        selectionColors?.selectionSoft ?? DEFAULT_CANVAS_SELECTION_SOFT,
    });
  }, [
    send,
    selectionColors?.selection,
    selectionColors?.selectionSoft,
    state.status,
  ]);

  useEffect(() => {
    // Everywhere except straight after a pick on the page, where the thing
    // being highlighted is the thing that was just clicked and is therefore
    // already in front of the person who clicked it. See `pickedHere`.
    const justPicked =
      highlightedPath !== null && highlightedPath === pickedHere.current;
    pickedHere.current = null;
    send({
      val: VAL_CANVAS_MESSAGE,
      type: "highlight",
      path: highlightedPath,
      scrollIntoView: !justPicked,
    });
  }, [send, highlightedPath, state.status]);

  /**
   * Turn preview mode on.
   *
   * `/enable` rather than `/draft/enable`, because two switches have to be on
   * for the canvas to work and this is the one that flips both: it sets the Val
   * Enable cookie *and* turns on draft mode. Draft mode alone is not enough —
   * without the cookie the page mounts none of Val's client code, so nothing
   * tags the content and nothing reports back, and the canvas would sit there
   * looking like a plain screenshot.
   *
   * Navigating the frame through it rather than the studio: the endpoint sets
   * the cookie and then redirects to wherever it is told, so one navigation
   * both enables preview and lands on the page in it. Taking the whole studio
   * through a redirect and back would lose everything unsaved on screen.
   */
  const enablePreview = useCallback(() => {
    setIsEnabling(true);
    /*
     * A fresh attempt, on the same terms as a reload.
     *
     * The frame is about to hold a NEW document, and whatever the last one said
     * no longer holds - so the wait for an answer starts again, and with it the
     * timeout that turns silence into `no-answer`. Without this the state stayed
     * wherever it was and `isEnabling`, which only a `ready` message clears, was
     * the whole of what the notice had to go on: an enable that never landed -
     * a redirect that 404s, a page that does not come back - said "Turning on…"
     * for as long as the tab was open.
     */
    setState({ status: "waiting" });
    if (frameRef.current) {
      frameRef.current.src = enableUrlOf(frameSrc);
    }
  }, [frameSrc]);

  /**
   * Relay every edit into the frame.
   *
   * Only once the page has said it is there and in draft mode: before that
   * there is nothing listening, and a page that is not rendering draft content
   * would not know what to do with the update anyway.
   *
   * This is what makes the canvas keep up with typing. The page's own copy of
   * the content came from the server when it was requested, so without a relay
   * the canvas is only correct for the instant after it loads.
   */
  const isLive = state.status === "ready" && state.draftMode;
  const sendSourceUpdate = useCallback(
    (
      moduleFilePath: ModuleFilePath,
      source: unknown,
      version: ModuleVersion | null,
    ) => {
      const read = relayedRead(source, version);
      if (read === null) return;
      send({
        val: VAL_CANVAS_MESSAGE,
        type: "sourceUpdate",
        moduleFilePath,
        read,
      });
    },
    [send],
  );
  useValSourceUpdates(isLive && relaySources, sendSourceUpdate, () =>
    state.status === "ready" ? state.holdsVersions : NO_HELD_VERSIONS,
  );

  /**
   * And catch the page up the moment it is listening, then say how far the
   * server has confirmed the editor's changes (`useValCatchUp`).
   *
   * The relay above only carries a *change*, which is nothing at all for a page
   * that has just loaded: whatever it got from the server is what it shows, and
   * a freshly opened canvas sometimes showed published content beside an editor
   * full of edits — then corrected itself on the next keystroke, which made it
   * look intermittent rather than like a missing step.
   *
   * Keyed on {@link documentEpoch} rather than on `reloadKey`: every new
   * document has this problem, not only the ones the studio asked for, and the
   * page announcing itself is the one signal that covers both.
   *
   * Then `sourcesSynced`: only modules with changes are ever sent — an
   * unedited module has no draft to send — so a page waiting for draft sources
   * cannot tell "not sent yet" from "nothing to send". Left to work it out, it
   * waited out its own ten second timeout once per unedited module it reads,
   * which is what left a newly created page sitting on its loading fallback
   * long enough to look broken. After this the page knows a module it has not
   * been given has no draft, and renders committed source for it immediately.
   *
   * And then `confirmed`, each time the server takes more of the editor's
   * changes: what makes the page re-read what its server rendered (a loader,
   * a server component), once the server has the edit rather than when it is
   * typed.
   */
  const holds = state.status === "ready" ? state.holds : NO_HOLDS;
  const holdsVersions =
    state.status === "ready" ? state.holdsVersions : NO_HELD_VERSIONS;
  /**
   * The page in the preview, as the target of render ids
   * (`proposals/renders.ts`): each document that is live and says it writes
   * them is sent every id it can show. A page this Studio relays nothing to
   * (a proposal's, reading its own drafts) is told no version to wait for:
   * nothing here tells it when its content moves.
   */
  const rendersHere =
    state.status === "ready" &&
    bridgeAnswers(bridge.current?.capabilities, "render");
  useEffect(() => {
    if (!rendersHere) return;
    return connectRenderTarget((id, seq) =>
      send({
        val: VAL_CANVAS_MESSAGE,
        type: "render",
        id,
        seq: relaySources ? seq : null,
      }),
    );
  }, [rendersHere, documentEpoch, relaySources, send]);

  useValCatchUp(isLive, documentEpoch, {
    update: relaySources ? sendSourceUpdate : null,
    holds: () => holds,
    holdsVersions: () => holdsVersions,
    synced: () => send({ val: VAL_CANVAS_MESSAGE, type: "sourcesSynced" }),
    confirmed: (seq) =>
      send({ val: VAL_CANVAS_MESSAGE, type: "confirmed", seq }),
  });

  /**
   * Turn preview mode on when asked from outside.
   *
   * The button lives in the notice above the canvas, which is outside the zoom
   * transform and therefore cannot be this component; the navigation has to
   * happen here, where the frame is. See `enableKey`.
   *
   * Guarded on the KEY's value rather than on "have I run before", and that is
   * the whole of it. `enablePreview` is a `useCallback` over `frameSrc`, so the
   * effect re-runs whenever the canvas changes route — and a "skip the first
   * run" flag says yes to every run after it. The canvas then navigated itself
   * through `/api/val/enable` the moment somebody typed a different route: it
   * turned preview mode on by itself, which is a cookie being set on somebody's
   * site because they looked at a second page.
   */
  const lastEnableKey = useRef(enableKey);
  useEffect(() => {
    if (enableKey === lastEnableKey.current) {
      return;
    }
    lastEnableKey.current = enableKey;
    enablePreview();
  }, [enableKey, enablePreview]);

  /**
   * Say how it is going, once per change.
   *
   * `isEnabling` is part of it: an enable is a redirect and a fresh document,
   * so between the click and the page answering there is nothing in `state`
   * that distinguishes "waiting because we just asked" from "waiting because
   * nothing is coming".
   *
   * But it does not outrank `no-answer`, which is the answer to exactly that
   * question once the timeout has run: an enable that never lands has to reach
   * a diagnosis and the actions that go with it, rather than saying "Turning
   * on…" forever. `isEnabling` is cleared by the page announcing itself, and
   * a page that never announces itself never clears it.
   */
  const status: CanvasPreviewStatus =
    state.status === "no-answer"
      ? "no-answer"
      : isEnabling
        ? "enabling"
        : state.status === "waiting"
          ? isSwapping
            ? "swapping"
            : "connecting"
          : state.draftMode
            ? "live"
            : "preview-off";
  useEffect(() => {
    onStatusChange?.(status);
  }, [onStatusChange, status]);

  return (
    // `data-val-tour`: the page itself is what a tour step about editing
    // points at. See `StudioTour`.
    <div
      style={{ width, height }}
      className="relative bg-white"
      data-val-tour="canvas"
    >
      <iframe
        ref={frameRef}
        // Remounting is the reload: assigning the same `src` to a live frame is
        // not reliably a navigation, and `contentWindow.location.reload()` is a
        // cross-document call a stricter origin setup would refuse.
        key={frameKey}
        src={frameSrc}
        onLoad={onFrameLoad}
        title={`Preview of ${url}`}
        style={{ width, height, border: "none", display: "block" }}
        referrerPolicy="same-origin"
      />
      {/*
       * The document a swap replaces, over the one loading under it. It is
       * the element that WAS the frame (same key), and it must never be
       * moved in the DOM: an `<iframe>` that is moved loads its page again,
       * which is the blank frame this is here to avoid. AFTER the frame in
       * this list for that reason -- React puts the new frame in before it
       * and leaves it where it is -- and `canvasSwap.test.tsx` holds it to
       * that. Out of reach: a click or a key press in a page about to go
       * would be lost with it.
       */}
      {leaving !== null && leaving.key !== frameKey && (
        <iframe
          key={leaving.key}
          src={leaving.src}
          title=""
          aria-hidden
          tabIndex={-1}
          data-val-canvas-leaving=""
          style={{
            width,
            height,
            border: "none",
            display: "block",
            position: "absolute",
            top: 0,
            left: 0,
            zIndex: 1,
            pointerEvents: "none",
          }}
          referrerPolicy="same-origin"
        />
      )}
      {/*
       * Nothing is drawn over the page here any more.
       *
       * A panel with a blurred backdrop used to cover the frame whenever the
       * canvas could not do its job, which stopped the canvas being a canvas:
       * the published page underneath is real and worth reading and scrolling,
       * and it was unreachable behind an explanation of why it could not be
       * EDITED. `CanvasPreviewNotice`, above the viewport, says the same thing
       * without taking the page away.
       */}
    </div>
  );
}

/** The page, through `/api/val/enable`: sets the cookie, then lands on the page. */
export function enableUrlOf(frameSrc: string): string {
  const redirectTo = new URL(frameSrc, window.origin).toString();
  return `/api/val/enable?redirect_to=${encodeURIComponent(redirectTo)}`;
}

/**
 * The part of an element that is on screen: its box, cut down by every
 * ancestor that clips what overflows it, and by the window.
 *
 * The frame is scaled and panned inside the preview's pane, so its own box
 * can reach under the Studio's column or past the pane's edge. Controls
 * placed by that box would be drawn over the column, or cut off.
 */
function visibleBox(element: Element): ViewportBox {
  const box = element.getBoundingClientRect();
  let top = Math.max(box.top, 0);
  let left = Math.max(box.left, 0);
  let bottom = Math.min(box.bottom, window.innerHeight);
  let right = Math.min(box.right, window.innerWidth);
  for (
    let ancestor = element.parentElement;
    ancestor !== null;
    ancestor = ancestor.parentElement
  ) {
    const style = getComputedStyle(ancestor);
    if (style.overflowX === "visible" && style.overflowY === "visible") {
      continue;
    }
    const clip = ancestor.getBoundingClientRect();
    top = Math.max(top, clip.top);
    left = Math.max(left, clip.left);
    bottom = Math.min(bottom, clip.bottom);
    right = Math.min(right, clip.right);
  }
  return {
    top,
    left,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}
