"use client";

import React from "react";
import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import {
  BRIDGE_CAPABILITIES,
  DEFAULT_CANVAS_SELECTION,
  DEFAULT_CANVAS_SELECTION_SOFT,
  EMPTY_TEXT_RULES,
  holdKeys,
  installPageLog,
  interactWithPage,
  isOnValCanvasControls,
  VAL_CANVAS_EDITING_ATTRIBUTE,
  VAL_CANVAS_SELECTION_PROPERTY,
  VAL_CANVAS_NO_ADD_ATTRIBUTE,
  VAL_CANVAS_NO_REMOVE_ATTRIBUTE,
  VAL_CANVAS_NO_MOVE_ATTRIBUTE,
  VAL_COMPONENT_ATTRIBUTE,
  VAL_COMPONENT_LIST_ATTRIBUTE,
  VAL_COMPONENT_DRAGGING_ATTRIBUTE,
  isValCanvasStudioMessage,
  markEmptyTextFields,
  QUICK_PREVIEW_SERVICE_WORKER_PATH,
  readPageSnapshot,
  markRendered,
  VAL_RENDER_EVENT,
  VAL_RENDER_SHOWN_EVENT,
  replayKeys,
  screenshotPage,
  restoreScroll,
  startElementPicking,
  storeQuickPreview,
  startInlineEditFirst as startFirst,
  findElementByValPath as findByPath,
  watchPageLocation,
  VAL_CANVAS_MESSAGE,
  isCodeChangedDetail,
  type ElementPicking,
  type HeldKeys,
  type InlineEditCandidate,
  type InlineEditing,
  type PickModifier,
  ValCanvasElement,
  ValCanvasPageMessage,
  type ValCanvasStudioMessage,
} from "@valbuild/shared/client";
import { VERSION } from "./version";

/**
 * The colours Val outlines its content in, until the studio says otherwise.
 *
 * Not the `--bg-page-selection` tokens they mirror, and not because of
 * tidiness: this runs inside the customer's page, which has none of Val's
 * stylesheet — the tokens are not overridden there, they do not exist. So a
 * project that sets `theme.accent` cannot reach these by cascade, and the
 * studio SENDS them instead (the `theme` message, handled below).
 *
 * The defaults come from `@valbuild/shared/client` so there is one copy held
 * against the stylesheet by a test, rather than a comment asking the next
 * person to remember.
 */
const DEFAULT_SELECTION = {
  selection: DEFAULT_CANVAS_SELECTION,
  selectionSoft: DEFAULT_CANVAS_SELECTION_SOFT,
};

/**
 * How often the page is re-measured even when nothing said it changed.
 *
 * A backstop, not the mechanism — the observers below carry the responsive
 * case. Slow enough to be free, fast enough that a field which appeared late is
 * in the list before anyone goes looking for it.
 */
const RESCAN_INTERVAL_MS = 5000;

/**
 * This document, among the ones the frame loads: sent with every `ready`
 * (see `document` there). Made when the module is evaluated, which is once
 * per document. Not `crypto.randomUUID`, which an insecure context lacks.
 */
const DOCUMENT_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/**
 * The page's half of the canvas protocol.
 *
 * Mounted only in the studio's canvas frame. Its job is to tell the studio
 * where Val's content is on the page, and to do the two things the studio can
 * ask of a document it cannot touch: outline an element, and treat a click as a
 * pick rather than as a click.
 *
 * Nothing here is visible on the customer's own site — this component is not
 * mounted there at all.
 */
export function ValCanvasBridge({
  draftMode,
  isRefreshing,
  holds,
  holdsVersions,
  codeChanged,
}: {
  draftMode: boolean;
  /**
   * The modules the hooks could not read the Studio's content of, because it
   * was made with another schema than this page's build has
   * (`CodeChangedReporter.modules`): passed on as `codeChanged`, when the
   * bridge mounts and each time the page announces a change.
   */
  codeChanged?: () => ModuleFilePath[];
  /**
   * The modules this page holds a draft of (`<ValProvider draft>`), reported
   * with `ready`: the studio sends each of them in its catch-up. See `ready`
   * in the canvas protocol.
   */
  holds?: readonly ModuleFilePath[];
  /** The version it holds each at, where its draft says: see `ready`. */
  holdsVersions?: Partial<
    Record<ModuleFilePath, { schema: string; base: string; chain: string }>
  >;
  /**
   * Whether the server tree is being re-rendered because of an edit.
   *
   * Relayed to the studio so the canvas can say it is working. An edit updates
   * the client store at once but a server component only changes after a
   * `router.refresh()` and its round trip, which in development is long enough
   * that the canvas looked stuck rather than busy.
   */
  isRefreshing?: boolean;
}) {
  const [picking, setPicking] = React.useState(false);
  /**
   * The outline colours, as the studio last said.
   *
   * State rather than a prop, because it arrives over the protocol after mount:
   * the studio sends it when the frame reports ready and again whenever the
   * project's accent changes. Starts at Val's green so a page that is never
   * told — an older studio, or a message that never arrives — still outlines
   * its content.
   */
  const [selectionColors, setSelectionColors] =
    React.useState(DEFAULT_SELECTION);
  const [highlighted, setHighlighted] = React.useState<string | null>(null);
  // Kept in a ref as well, because the capture-phase click listener below is
  // installed once and would otherwise close over the first value forever.
  const pickingRef = React.useRef(false);
  pickingRef.current = picking;
  // Said on the document too, for the controls `ValComponentEditor` draws:
  // they are shown only while Select is on.
  React.useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute(VAL_CANVAS_EDITING_ATTRIBUTE, picking);
    return () => root.removeAttribute(VAL_CANVAS_EDITING_ATTRIBUTE);
  }, [picking]);
  /**
   * Picking ANY element (`pickElements`), as the studio last said. `null`
   * until it says.
   */
  const [elementPicking, setElementPicking] = React.useState<{
    enabled: boolean;
    active: boolean;
    modifier: PickModifier;
    keepPicked: boolean;
    fieldsOnly: boolean;
    color: string | null;
  } | null>(null);
  const elementPickingActive = React.useRef(false);
  elementPickingActive.current = elementPicking?.active === true;
  const elementPickingFieldsOnly = React.useRef(false);
  elementPickingFieldsOnly.current = elementPicking?.fieldsOnly === true;
  const elementPicker = React.useRef<ElementPicking | null>(null);
  /** A scroll back to where the last build was, still trying. */
  const stopRestoring = React.useRef<(() => void) | null>(null);
  React.useEffect(() => () => stopRestoring.current?.(), []);
  /**
   * The field being edited on the page itself (`editInline`), or the last
   * one that was, while its copy waits for the page to catch up. See
   * `inlineEditing.ts` in `@valbuild/shared`, which both bindings run.
   */
  const inlineEditing = React.useRef<InlineEditing | null>(null);
  React.useEffect(() => () => inlineEditing.current?.release(), []);
  /**
   * The last pick: the element and where on it. `editInline` is the Studio's
   * answer to a `clicked`, and the caret belongs where that click was.
   */
  const lastPick = React.useRef<{
    element: Element;
    x: number;
    y: number;
  } | null>(null);
  /**
   * The page's texts as the Studio last said (`textFields`), and the origin
   * that said it, which is the only one an edit started from them answers.
   * `null` until it says: a Studio that predates it never does, and every
   * click then asks, as before.
   */
  const textFields = React.useRef<{
    editing: boolean;
    editable: ReadonlyMap<string, InlineEditCandidate>;
    empty: ReadonlySet<string>;
    origin: string;
  } | null>(null);
  /**
   * Whether the edit in progress was started here, in a click, rather than
   * by `editInline`: an `editInline` that arrives after it answers a click
   * from before it, and must not take the caret away.
   */
  const startedOnClick = React.useRef(false);
  /**
   * The keys pressed since a click the Studio was asked about, until it
   * answers: see `inlineEditKeys.ts`.
   */
  const heldKeys = React.useRef<HeldKeys | null>(null);
  React.useEffect(
    () => () => {
      heldKeys.current?.release();
    },
    [],
  );
  // Read when an edit starts, long after the render that set it.
  const selectionColor = React.useRef(selectionColors.selection);
  selectionColor.current = selectionColors.selection;

  const post = React.useCallback((message: ValCanvasPageMessage) => {
    // `*` as the target origin: the studio and the page share an origin today,
    // but the frame does not know the parent's origin for certain and naming
    // the wrong one silently drops the message. Nothing sent here is
    // sensitive — it is the positions of elements on a page the parent is
    // already displaying.
    window.parent.postMessage(message, "*");
  }, []);

  /** The page shows the change `id`: written on it, and the Studio told. */
  const rendered = React.useCallback(
    (id: string) => {
      markRendered(document, id);
      post({ val: VAL_CANVAS_MESSAGE, type: "rendered", id });
    },
    [post],
  );
  React.useEffect(() => {
    const shown = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const id: unknown = Reflect.get(Object(event.detail), "id");
      if (typeof id === "string") rendered(id);
    };
    window.addEventListener(VAL_RENDER_SHOWN_EVENT, shown);
    return () => window.removeEventListener(VAL_RENDER_SHOWN_EVENT, shown);
  }, [rendered]);

  /**
   * The last payload posted, as a string.
   *
   * The periodic scan below runs whether or not anything moved, and an
   * unchanged payload costs the studio a re-render of the fields column for
   * nothing. Compared as a string because the comparison has to be by value —
   * every scan builds fresh objects.
   */
  const lastPosted = React.useRef<string | null>(null);

  /** Every element Val tagged, with where it is on the page. */
  const scan = React.useCallback(() => {
    // Before measuring: an emptied text measures with the room it is given
    // while Select is on, so the Studio's outline of it has a size too.
    markEmptyTextFields(
      document,
      pickingRef.current ? (textFields.current?.empty ?? NO_PATHS) : NO_PATHS,
      Internal.splitJoinedSourcePaths,
    );
    const elements: ValCanvasElement[] = [];
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    document.querySelectorAll("[data-val-path]").forEach((el) => {
      if (!(el instanceof HTMLElement) && !(el instanceof SVGElement)) return;
      const attribute = el.getAttribute("data-val-path");
      if (!attribute) return;
      /**
       * A `<source>` has no box of its own, so its `<video>`/`<picture>` parent
       * is measured instead — the same substitution the overlay makes, and for
       * the same reason: an element with a zero-size rect cannot be pointed at.
       */
      let measured: Element = el;
      if (el.tagName === "SOURCE") {
        const parent = el.parentElement;
        if (
          parent &&
          (parent.tagName === "VIDEO" || parent.tagName === "PICTURE")
        ) {
          measured = parent;
        }
      }
      /**
       * Skipped only when it has no box at all — `display: none`, or inside
       * something that is — and NOT when the box is merely empty.
       *
       * A field emptied in the Studio is still on the page: an inline element
       * whose only text is the invisible edit tag measures 0×0, and it is the
       * field being edited. Dropping it took the field out of the Studio's
       * "On this page" column mid-edit, and with it every other path on the
       * same element: clearing a link's label also removed its `href`. What the
       * column needs to know is whether the content is on the page, and an
       * empty box answers yes.
       */
      if (measured.getClientRects().length === 0) return;
      const rect = measured.getBoundingClientRect();
      elements.push({
        // Split by the same helper the rest of Val uses, so the studio gets
        // the paths back in exactly the form it holds them in.
        paths: Internal.splitJoinedSourcePaths(attribute),
        // Page coordinates, not viewport: the studio scales and offsets the
        // whole document, so a viewport-relative box would be wrong the moment
        // the frame scrolled.
        rect: {
          top: rect.top + scrollY,
          left: rect.left + scrollX,
          width: rect.width,
          height: rect.height,
        },
      });
    });
    const lists: SourcePath[] = [];
    document
      .querySelectorAll(`[${VAL_COMPONENT_LIST_ATTRIBUTE}]`)
      .forEach((el) => {
        const attribute = el.getAttribute(VAL_COMPONENT_LIST_ATTRIBUTE);
        // Empty where the page is not showing draft content
        if (!attribute) return;
        for (const path of Internal.splitJoinedSourcePaths(attribute)) {
          if (!lists.includes(path)) lists.push(path);
        }
      });
    const message: ValCanvasPageMessage = {
      val: VAL_CANVAS_MESSAGE,
      type: "elements",
      elements,
      pageSize: {
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      },
      ...(lists.length > 0 ? { lists } : {}),
    };
    const serialized = JSON.stringify(message);
    if (serialized === lastPosted.current) {
      return;
    }
    lastPosted.current = serialized;
    post(message);
  }, [post]);

  // Relayed as it changes, not polled: the studio only has to know the two
  // edges, and a message per render would be a message per keystroke.
  React.useEffect(() => {
    post({
      val: VAL_CANVAS_MESSAGE,
      type: "refreshing",
      pending: isRefreshing === true,
    });
  }, [post, isRefreshing]);

  // Announce the frame, and say whether it is actually showing draft content.
  React.useEffect(() => {
    post({
      val: VAL_CANVAS_MESSAGE,
      type: "ready",
      draftMode,
      url: window.location.href,
      ...(holds !== undefined && holds.length > 0 ? { holds: [...holds] } : {}),
      ...(holdsVersions !== undefined && Object.keys(holdsVersions).length > 0
        ? { holdsVersions }
        : {}),
      // What this bridge answers, so the Studio never waits on a request
      // it would not: see `capabilities` in the protocol.
      capabilities: [...BRIDGE_CAPABILITIES],
      document: DOCUMENT_ID,
      bridge: { package: "@valbuild/next", version: VERSION },
    });
  }, [post, draftMode, holds, holdsVersions]);

  /**
   * Re-scan whenever the page could have moved.
   *
   * Coalesced into one animation frame: a layout change fires mutation,
   * resize and scroll events together, and scanning three times produces three
   * identical messages.
   */
  React.useEffect(() => {
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        scan();
      });
    };
    schedule();
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "data-val-path",
        VAL_COMPONENT_LIST_ATTRIBUTE,
        "class",
        "style",
      ],
    });
    const resizes = new ResizeObserver(schedule);
    resizes.observe(document.documentElement);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Images and fonts land after the first paint and move everything below
    // them, so the boxes measured before `load` are stale by definition.
    window.addEventListener("load", schedule);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      mutations.disconnect();
      resizes.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("load", schedule);
    };
  }, [scan]);

  /**
   * And re-scan every few seconds regardless.
   *
   * The event-driven scan above is not enough in practice, and the way it fails
   * is confusing rather than obviously broken: the fields column shows some of
   * what is on the page and not the rest, until you happen to edit one of the
   * missing ones and they appear. Anything that tags content after the observers
   * are set up but produces no mutation they watch — a streamed-in server
   * component, an element that measured zero because its image had not decoded,
   * content revealed by something outside `data-val-path`, `class` and `style` —
   * is invisible until the next unrelated change. A slow poll costs nothing and
   * closes all of those at once, without having to guess which one it was.
   *
   * Idle-scheduled, and never on the frame's critical path. A scan is a
   * `querySelectorAll` plus a forced layout per tagged element, which is exactly
   * the kind of work that should wait for a gap rather than take one — and this
   * runs inside the customer's own page, where Val is a guest. Skipped entirely
   * while the frame is hidden, where the boxes cannot have moved and nobody is
   * looking at them.
   */
  React.useEffect(() => {
    let idle: number | null = null;
    const runWhenIdle = () => {
      if (document.hidden || idle !== null) return;
      // `requestIdleCallback` where it exists, a timeout where it does not
      // (Safari). The timeout option matters: without it a busy page can defer
      // an idle callback indefinitely, which is the one outcome worse than
      // scanning at a bad moment.
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(
          () => {
            idle = null;
            scan();
          },
          { timeout: 1000 },
        );
      } else {
        idle = window.setTimeout(() => {
          idle = null;
          scan();
        }, 0);
      }
    };
    const interval = window.setInterval(runWhenIdle, RESCAN_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
      if (idle === null) return;
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle);
      } else {
        window.clearTimeout(idle);
      }
    };
  }, [scan]);

  // What the studio asks for.
  React.useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (!isValCanvasStudioMessage(event.data)) return;
      const message = event.data;
      if (message.type === "rescan") {
        scan();
        return;
      }
      if (message.type === "setPicking") {
        setPicking(message.picking);
        return;
      }
      if (message.type === "listLimits") {
        // Said on the document, for the controls `ValComponentEditor` draws.
        const root = document.documentElement;
        root.setAttribute(
          VAL_CANVAS_NO_ADD_ATTRIBUTE,
          JSON.stringify(message.noAdd),
        );
        root.setAttribute(
          VAL_CANVAS_NO_REMOVE_ATTRIBUTE,
          JSON.stringify(message.noRemove),
        );
        root.setAttribute(
          VAL_CANVAS_NO_MOVE_ATTRIBUTE,
          JSON.stringify(message.noMove),
        );
        return;
      }
      if (message.type === "textFields") {
        // What starts an edit on a click, so as `editInline`: only from the
        // frame's parent, when that is the Studio here.
        if (event.source !== window.parent) return;
        if (event.origin !== window.location.origin) return;
        textFields.current = {
          editing: message.editing,
          editable: new Map(
            message.editable.map((candidate) => [candidate.path, candidate]),
          ),
          empty: new Set(message.empty),
          origin: event.origin,
        };
        scan();
        return;
      }
      if (message.type === "pickElements") {
        setElementPicking({
          enabled: message.enabled,
          active: message.active,
          modifier: message.modifier,
          keepPicked: message.keepPicked,
          fieldsOnly: message.fieldsOnly === true,
          color: message.color ?? null,
        });
        return;
      }
      if (message.type === "scrollTo") {
        // Where the build before this one was: a new build swapped in at the
        // same place.
        stopRestoring.current?.();
        stopRestoring.current = restoreScroll(window, message.x, message.y);
        return;
      }
      if (message.type === "readPage") {
        // The assistant's `read_page`: what is on the page, read here, where
        // the page's elements are. The page's words, unpublished ones
        // included, so only for the frame's parent, and only when that is the
        // Studio here, at this page's own origin -- and answered to it alone,
        // not to `*`.
        if (event.source !== window.parent) return;
        const asker = event.origin;
        if (asker !== window.location.origin) return;
        window.parent.postMessage(readPageReply(message), asker);
        return;
      }
      if (message.type === "readPageLog") {
        // The assistant's `read_page_log`: what the page logged as going
        // wrong. As `readPage`: only for the frame's parent, when that is
        // the Studio here, and answered to it alone.
        if (event.source !== window.parent) return;
        const asker = event.origin;
        if (asker !== window.location.origin) return;
        window.parent.postMessage(readPageLogReply(message), asker);
        return;
      }
      if (message.type === "interact") {
        // The assistant's `interact_page`: do something on the page and
        // read it once it settled (`pageInteraction.ts`) -- a click or
        // Enter/Space only once the person allowed it. As
        // `readPage`: only for the frame's parent, when that is the Studio
        // here, and answered to it alone.
        if (event.source !== window.parent) return;
        const asker = event.origin;
        if (asker !== window.location.origin) return;
        const { requestId } = message;
        void interactWithPage(
          window,
          {
            action: message.action,
            ...(message.maxItems !== undefined
              ? { maxItems: message.maxItems }
              : {}),
            ...(message.timeoutMs !== undefined
              ? { timeoutMs: message.timeoutMs }
              : {}),
            ...(message.logFrom !== undefined
              ? { logFrom: message.logFrom }
              : {}),
            // The person's Allow, for a click or Enter/Space, and which
            // document this is: both in the element's fingerprint.
            ...(message.approved !== undefined
              ? { approved: message.approved }
              : {}),
            document: DOCUMENT_ID,
          },
          pageLog(),
        ).then((outcome) => {
          const answer: ValCanvasPageMessage = {
            val: VAL_CANVAS_MESSAGE,
            type: "interacted",
            requestId,
            outcome,
            // Which document answered: see `interacted` in the protocol.
            document: DOCUMENT_ID,
          };
          window.parent.postMessage(answer, asker);
        });
        return;
      }
      if (message.type === "screenshotPage") {
        // The assistant's `screenshot_page`: a picture of the page, drawn
        // here. As `readPage`: only for the frame's parent, when that is the
        // Studio here, and answered to it alone.
        if (event.source !== window.parent) return;
        const asker = event.origin;
        if (asker !== window.location.origin) return;
        void screenshotReply(message).then((reply) =>
          window.parent.postMessage(reply, asker),
        );
        return;
      }
      if (message.type === "quickPreview") {
        // Code that will run on this address: only from the frame's parent,
        // and only when that is the Studio here. See `quickPreview.ts`.
        if (event.source !== window.parent) return;
        const { id, files } = message;
        const origin = event.origin;
        void (async () => {
          try {
            // The Studio here alone: this page's own origin.
            if (origin !== window.location.origin) {
              throw new Error(
                "Only this proposal's own Studio can show a quick preview of it.",
              );
            }
            await storeQuickPreview(id, files, {
              swUrl: `/api/val${QUICK_PREVIEW_SERVICE_WORKER_PATH}`,
            });
            post({ val: VAL_CANVAS_MESSAGE, type: "quickPreviewStored", id });
          } catch (error) {
            post({
              val: VAL_CANVAS_MESSAGE,
              type: "quickPreviewStored",
              id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        })();
        return;
      }
      if (message.type === "stopInlineEdit") {
        inlineEditing.current?.stop();
        return;
      }
      if (message.type === "focusInlineEdit") {
        inlineEditing.current?.focus();
        return;
      }
      if (message.type === "applyInlineEdit") {
        // What one of the Studio's controls made of the text being typed
        // in. It replaces what is on the page, so as `editInline`: only
        // from the frame's parent, when that is the Studio here.
        if (event.source !== window.parent) return;
        if (event.origin !== window.location.origin) return;
        const editing = inlineEditing.current;
        if (editing === null || !editing.isActive()) return;
        if (editing.path !== message.path) return;
        editing.apply(message.value, message.selection);
        return;
      }
      if (message.type === "markInlineEdit") {
        // Bold pressed with only a caret: for what is typed next. From the
        // Studio only, as `applyInlineEdit`.
        if (event.source !== window.parent) return;
        if (event.origin !== window.location.origin) return;
        const editing = inlineEditing.current;
        if (editing === null || !editing.isActive()) return;
        if (editing.path !== message.path) return;
        editing.mark(message.styles, message.selection);
        return;
      }
      if (message.type === "editInline") {
        // A field's words go back as they are typed, unpublished ones
        // included. As `readPage`: only for the frame's parent, when that
        // is the Studio here, and answered to it alone.
        if (event.source !== window.parent) return;
        const asker = event.origin;
        if (asker !== window.location.origin) return;
        const reply = (answer: ValCanvasPageMessage) =>
          window.parent.postMessage(answer, asker);
        const pick = lastPick.current;
        lastPick.current = null;
        const held = heldKeys.current;
        heldKeys.current = null;
        const keys = held?.release() ?? [];
        // The answer to a click from before the one that started the edit
        // in progress, by itself: that click is what the person did last.
        if (
          pick === null &&
          startedOnClick.current &&
          inlineEditing.current?.isActive() === true
        ) {
          reply({
            val: VAL_CANVAS_MESSAGE,
            type: "inlineEditUnavailable",
            requestId: message.requestId,
          });
          return;
        }
        // One edit at a time, and the element of the last one back as the
        // page has it: it may be the very one asked for again.
        inlineEditing.current?.release();
        inlineEditing.current = null;
        startedOnClick.current = false;
        const started = startFirst(message.candidates, pick, {
          color: selectionColor.current,
          reply,
        });
        if (started !== null) {
          inlineEditing.current = started.editing;
          reply({
            val: VAL_CANVAS_MESSAGE,
            type: "inlineEditStarted",
            requestId: message.requestId,
            path: started.path,
          });
          // What was typed while the Studio was being asked, now that
          // there is somewhere for it to go: after `inlineEditStarted`,
          // so the Studio is listening for what it types.
          replayKeys(document, keys);
          return;
        }
        // Nothing on the page shows one of them and nothing else: the
        // Studio opens the field in its own column, and types the keys
        // pressed meanwhile there, where it puts the caret.
        reply({
          val: VAL_CANVAS_MESSAGE,
          type: "inlineEditUnavailable",
          requestId: message.requestId,
          ...(keys.length > 0 ? { keys } : {}),
        });
        return;
      }
      if (message.type === "theme") {
        setSelectionColors({
          selection: message.selection,
          selectionSoft: message.selectionSoft,
        });
        return;
      }
      if (message.type === "sourceUpdate") {
        /**
         * Handed straight to the listener the page already has.
         *
         * `ValNextProvider` listens for this event on its own window to make an
         * inline edit visible behind the overlay; the only thing different here
         * is that the edit was made in another window. Re-dispatching rather
         * than reaching into the store keeps one path into the page. (What
         * re-reads the server's own content is `confirmed`, below.)
         */
        window.dispatchEvent(
          new CustomEvent("val-event", {
            detail: {
              type: "source-update",
              moduleFilePath: message.moduleFilePath,
              read: message.read,
            },
          }),
        );
        return;
      }
      if (message.type === "sourcesSynced") {
        // Relayed the same way and for the same reason as `sourceUpdate`: the
        // page is listening on its own window, and the studio is in another.
        window.dispatchEvent(
          new CustomEvent("val-event", {
            detail: { type: "sources-synced" },
          }),
        );
        return;
      }
      if (message.type === "render") {
        // Which change the page shows, written on it for `read_page`
        // (`renderMark.ts`). Only from the Studio: an id from anywhere else
        // would let another window say what the page shows.
        if (event.source !== window.parent) return;
        if (event.origin !== window.location.origin) return;
        const id = message.id;
        // The provider takes it when its server-read content has to reach
        // `seq` first, and says when it has (`VAL_RENDER_SHOWN_EVENT`).
        const taken = !window.dispatchEvent(
          new CustomEvent(VAL_RENDER_EVENT, {
            detail: { id, seq: message.seq },
            cancelable: true,
          }),
        );
        if (!taken) rendered(id);
        return;
      }
      if (message.type === "confirmed") {
        // How far the server holds the editor's changes: what the provider
        // re-reads its server-rendered content on. Relayed like the two above.
        window.dispatchEvent(
          new CustomEvent("val-event", {
            detail: { type: "confirmed", seq: message.seq },
          }),
        );
        return;
      }
      setHighlighted(message.path);
      if (message.path !== null && message.scrollIntoView) {
        const target = findByPath(message.path);
        // NOT `scrollIntoView` — see `scrollWithinPage`.
        if (target !== null) scrollWithinPage(target);
      }
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [scan, post, rendered]);

  // What the hooks could not read for its schema: the Studio says the code
  // changed, with a reload. What was refused before the bridge mounted, then
  // each change the page announces (`val-overlay-spa`, `codeChanged`).
  React.useEffect(() => {
    const already = codeChanged?.() ?? [];
    if (already.length > 0) {
      post({ val: VAL_CANVAS_MESSAGE, type: "codeChanged", modules: already });
    }
    const listener = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      if (!isCodeChangedDetail(event.detail)) return;
      post({
        val: VAL_CANVAS_MESSAGE,
        type: "codeChanged",
        modules: event.detail.modules,
      });
    };
    window.addEventListener("val-overlay-spa", listener);
    return () => window.removeEventListener("val-overlay-spa", listener);
  }, [codeChanged, post]);

  // The page's log, if the provider's module did not start it already.
  React.useEffect(() => {
    pageLog();
  }, []);

  // Where the page is, as it moves: a new build is opened there. The log
  // hears of it too, so a client-side navigation starts a new page in it.
  React.useEffect(
    () =>
      watchPageLocation(window, (location) => {
        pageLog().noteLocation();
        post({ val: VAL_CANVAS_MESSAGE, type: "location", ...location });
      }),
    [post],
  );

  /**
   * Picking.
   *
   * Capture phase, and the event is stopped: the point of picking mode is that
   * a click means "this one" rather than what the page would do with it, and a
   * link that navigates has taken the canvas somewhere else before the studio
   * hears anything.
   */
  React.useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      // Val's own controls on a list of components, not the page's content:
      // the click is theirs, wherever in the page they are drawn.
      if (isOnValCanvasControls(target)) return;
      // A click in the field being typed in places the caret, and that is
      // all it does: it is neither a pick nor a click on the link or button
      // the text happens to be in. (The caret is the mousedown's, so
      // cancelling the click leaves it where it was put.)
      const editing = inlineEditing.current;
      if (editing !== null && editing.isActive() && editing.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!pickingRef.current) return;
      const tagged = target.closest("[data-val-path]");
      const attribute = tagged?.getAttribute("data-val-path");
      if (!tagged || !attribute) return;
      event.preventDefault();
      event.stopPropagation();
      const paths = Internal.splitJoinedSourcePaths(attribute);
      const pick = { element: tagged, x: event.clientX, y: event.clientY };
      heldKeys.current?.release();
      heldKeys.current = null;
      /*
       * Select & edit, and the Studio has said which of this element's
       * fields are texts and what they hold: the edit starts HERE, in the
       * click, rather than a round trip across the frame later. Keys typed
       * straight after the click then go into the text -- in that round
       * trip they went to the page's body, which drops them -- and a phone
       * opens its keyboard, which it does only for a focus given in the tap.
       * Which element shows a field is still decided as `editInline` decides
       * it (`canEditInline`), from the values the Studio sent.
       */
      const known = textFields.current;
      const offered =
        known !== null && known.editing
          ? paths.flatMap((path) => known.editable.get(path) ?? [])
          : [];
      if (known !== null && offered.length > 0) {
        const reply = (answer: ValCanvasPageMessage) =>
          window.parent.postMessage(answer, known.origin);
        inlineEditing.current?.release();
        inlineEditing.current = null;
        startedOnClick.current = false;
        const started = startFirst(offered, pick, {
          color: selectionColor.current,
          reply,
        });
        if (started !== null) {
          inlineEditing.current = started.editing;
          startedOnClick.current = true;
          lastPick.current = null;
          reply({
            val: VAL_CANVAS_MESSAGE,
            type: "inlineEditStarted",
            requestId: null,
            path: started.path,
          });
          return;
        }
        /*
         * A text, but not as the Studio last said: its value changed since
         * (an edit a moment ago, still on its way). The Studio is asked, as
         * for any pick, and the keys pressed until it answers are held
         * rather than lost.
         */
        heldKeys.current = holdKeys(window);
      }
      lastPick.current = pick;
      post({ val: VAL_CANVAS_MESSAGE, type: "clicked", paths });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () =>
      document.removeEventListener("click", onClick, { capture: true });
  }, [post]);

  // Select off: an emptied text has its room taken away, and keys held for
  // an answer to a pick are dropped. Select on: it has its room again.
  React.useEffect(() => {
    if (!picking) {
      heldKeys.current?.release();
      heldKeys.current = null;
    }
    scan();
  }, [picking, scan]);

  // Esc while picking fields: the key goes to the page, which has the focus
  // once it has been clicked, so the studio hears of it only from here.
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && pickingRef.current) {
        post({ val: VAL_CANVAS_MESSAGE, type: "pickingStopped" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [post]);

  /**
   * Picking any element: the page's own elements, which
   * only this side of the frame can reach. The listeners and the outlines are
   * `startElementPicking`'s (`@valbuild/shared`), so both bindings run the
   * same picker; what crosses back is the element described.
   */
  const pickColor = elementPicking?.color ?? selectionColors.selection;
  const selectionColorRef = React.useRef(pickColor);
  selectionColorRef.current = pickColor;
  const pickingEnabled = elementPicking?.enabled === true;
  const pickModifier = elementPicking?.modifier ?? "alt";
  React.useEffect(() => {
    if (!pickingEnabled) return;
    const picker = startElementPicking(document.body, {
      modifier: pickModifier,
      active: () => elementPickingActive.current,
      fieldsOnly: () => elementPickingFieldsOnly.current,
      color: selectionColorRef.current,
      onPick: (element) =>
        post({ val: VAL_CANVAS_MESSAGE, type: "elementPicked", element }),
      onStop: () =>
        post({ val: VAL_CANVAS_MESSAGE, type: "elementPickingStopped" }),
    });
    elementPicker.current = picker;
    return () => {
      elementPicker.current = null;
      picker.stop();
    };
  }, [pickingEnabled, pickModifier, post]);
  const keepPicked = elementPicking?.keepPicked !== false;
  React.useEffect(() => {
    if (!keepPicked) elementPicker.current?.clearPicked();
  }, [keepPicked]);
  React.useEffect(() => {
    elementPicker.current?.setColor(pickColor);
  }, [pickColor]);

  /**
   * Two-finger gestures, handed to the studio.
   *
   * The window around the page is the studio's, and the page is a frame: a
   * finger that lands here is this document's and the studio never hears about
   * it. So a pinch on the page could not zoom the window, which on a phone is
   * the only zoom there is — the toolbar's + and - are a poor substitute for the
   * gesture everyone already makes.
   *
   * Two fingers and only two. One finger is the page's: it scrolls it, taps its
   * links, drags whatever the page put there. Two are the window's, for zooming
   * and for moving the page around inside it. Nothing has to be moded, and the
   * two cannot be confused for one another.
   *
   * `passive: false` because both handlers cancel: the default for two fingers
   * is the browser's own page zoom, which inside a frame the studio is already
   * scaling produces two zooms fighting over one gesture.
   */
  React.useEffect(() => {
    const midpoint = (touches: TouchList) => ({
      x: (touches[0].clientX + touches[1].clientX) / 2,
      y: (touches[0].clientY + touches[1].clientY) / 2,
    });
    const span = (touches: TouchList) =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
      );
    /**
     * Whether a gesture is in progress.
     *
     * `touchend` fires per finger, so lifting one of two leaves a `touchend`
     * carrying a single touch — which is the end of the gesture — and the
     * second leaves one carrying none. Without this the second would post a
     * second `end` for a gesture that was already over.
     */
    let active = false;
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      active = true;
      post({
        val: VAL_CANVAS_MESSAGE,
        type: "pinch",
        phase: "start",
        span: span(event.touches),
        center: midpoint(event.touches),
      });
    };
    const onMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !active) return;
      event.preventDefault();
      post({
        val: VAL_CANVAS_MESSAGE,
        type: "pinch",
        phase: "move",
        span: span(event.touches),
        center: midpoint(event.touches),
      });
    };
    const onEnd = (event: TouchEvent) => {
      if (!active || event.touches.length >= 2) return;
      active = false;
      post({
        val: VAL_CANVAS_MESSAGE,
        type: "pinch",
        phase: "end",
        span: 0,
        center: { x: 0, y: 0 },
      });
    };
    document.addEventListener("touchstart", onStart, { passive: false });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [post]);

  /**
   * And ctrl/cmd + wheel, which is what a trackpad pinch reports as.
   *
   * The same problem as touches and the same answer: the wheel event lands on
   * this document, so without relaying it a trackpad pinch over the page does
   * nothing while the identical gesture over the canvas background zooms.
   *
   * A PLAIN wheel is deliberately left alone — that is the page scrolling
   * itself, which is exactly what it should do.
   */
  React.useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      post({
        val: VAL_CANVAS_MESSAGE,
        type: "zoom",
        // The same response curve the studio uses for a wheel on its own
        // background, so the gesture feels the same on both sides of the frame.
        factor: 1 - event.deltaY / 300,
        center: { x: event.clientX, y: event.clientY },
      });
    };
    document.addEventListener("wheel", onWheel, { passive: false });
    return () => document.removeEventListener("wheel", onWheel);
  }, [post]);

  /**
   * The outlines, as a stylesheet rather than as injected elements.
   *
   * A style rule cannot disturb the page's layout, which an absolutely
   * positioned box on top of it eventually would — and the whole value of
   * showing the real page is that it is laid out the way the customer built
   * it. `outline` rather than `border` for the same reason: outlines do not
   * take up space.
   */
  return (
    <style
      // The attribute selector is built from the path, so it is escaped as a
      // CSS string. A path contains quotes (`?p="/"`) and would otherwise
      // close the selector early.
      dangerouslySetInnerHTML={{
        __html: [
          `:root { ${VAL_CANVAS_SELECTION_PROPERTY}: ${selectionColors.selection}; }`,
          // Not around a component's item: its controls outline it, and two
          // boxes on one element is one too many. The conditions are in
          // `:where()`, which counts for nothing: this rule must stay as
          // weak as `[data-val-path]` alone, or it beats the outline of the
          // field the Studio is on (`highlightRule`, below) and that field
          // looks like every other one while Select is on.
          picking
            ? `:where(:root:not([${VAL_COMPONENT_DRAGGING_ATTRIBUTE}])) [data-val-path]:where(:not([${VAL_COMPONENT_ATTRIBUTE}])) { outline: 1px solid ${selectionColors.selectionSoft}; outline-offset: 1px; cursor: pointer; }
:where(:root:not([${VAL_COMPONENT_DRAGGING_ATTRIBUTE}])) [data-val-path]:where(:not([${VAL_COMPONENT_ATTRIBUTE}])):hover { outline: 2px solid ${selectionColors.selection}; }`
            : "",
          // The one rule here that moves the page, and only while Select is
          // on: an emptied text's line of room, without which it cannot be
          // pointed at. See `emptyTextFields.ts` for why, and how narrowly.
          picking ? EMPTY_TEXT_RULES : "",
          highlighted
            ? highlightRule(highlighted, selectionColors.selection)
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      }}
    />
  );
}

/**
 * A rule that outlines exactly the elements carrying `path`.
 *
 * The attribute holds a comma-separated list, so this cannot be one `=`
 * comparison; and it cannot be a `*=` substring test either, because a path is
 * a prefix of every path below it. `?p="/blogs/blog1"` is contained in
 * `?p="/blogs/blog1"."title"`, so a substring test on the route would outline
 * every field on the page — which is what it did.
 *
 * Four selectors instead: the whole attribute, the first item, the last item,
 * and one in the middle. Between them they match the path as a complete list
 * item and nothing else.
 */
function highlightRule(path: string, selection: string): string {
  const value = JSON.stringify(path);
  const inner = JSON.stringify(`,${path},`);
  const first = JSON.stringify(`${path},`);
  const last = JSON.stringify(`,${path}`);
  const selectors = [
    `[data-val-path=${value}]`,
    `[data-val-path^=${first}]`,
    `[data-val-path$=${last}]`,
    `[data-val-path*=${inner}]`,
  ].join(",\n");
  return `${selectors} { outline: 2px solid ${selection}; outline-offset: 1px; }`;
}

/**
 * Bring an element into view WITHOUT scrolling anything outside this page.
 *
 * `Element.scrollIntoView` would be the obvious thing, and it is the thing that
 * broke the studio. It scrolls every scroll container between the element and
 * the viewport, and for a same-origin frame that chain does not stop at the
 * frame: it continues into the embedder and scrolls the studio's own containers
 * too. Measured in Chromium — with the studio's phone panes placed on the
 * editor, a single `scrollIntoView` in here pulls them back onto the canvas, and
 * because it reveals the element rather than the frame it can leave them
 * anywhere in between, showing half of each.
 *
 * That is not a thing the page has any business doing. It was asked to show one
 * of its own elements; where the studio is looking is the studio's affair. So
 * the scrolling is done by hand, one scrollport at a time, and the walk stops at
 * this document.
 *
 * Only the document centres the target vertically — it is being pointed out,
 * and something flush against the top edge of the fold does not read as pointed
 * out. Every scrollport inside the page is moved as little as it takes to bring
 * the target inside it: a carousel, a sticky sidebar or a sideways-scrolling
 * table is showing what it is showing on purpose, and re-centring one that did
 * not need moving is the page rearranging itself around a highlight.
 */
function scrollWithinPage(target: Element): void {
  let node = target.parentElement;
  while (node !== null) {
    const isRoot = node === document.body || node === document.documentElement;
    if (isRoot) break;
    if (isScrollable(node)) {
      const port = node.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      node.scrollTop += delta(
        box.top - port.top,
        box.height,
        node.clientHeight,
        false,
      );
      node.scrollLeft += delta(
        box.left - port.left,
        box.width,
        node.clientWidth,
        false,
      );
    }
    node = node.parentElement;
  }
  // And this document, which is the last scrollport there is as far as the page
  // is concerned. `window`, not `documentElement.scrollIntoView`-by-another-name:
  // this cannot reach past the frame.
  const box = target.getBoundingClientRect();
  window.scrollTo({
    top: Math.max(
      0,
      window.scrollY + delta(box.top, box.height, window.innerHeight, true),
    ),
    left: Math.max(
      0,
      window.scrollX + delta(box.left, box.width, window.innerWidth, false),
    ),
    behavior: "smooth",
  });
}

/**
 * How far a scrollport has to move for `size` at `offset` to be shown.
 *
 * `center` asks for the middle of the port; without it the answer is zero
 * whenever the thing is already inside, which is what keeps a scrollport that
 * did not need moving from being disturbed.
 */
function delta(
  offset: number,
  size: number,
  port: number,
  center: boolean,
): number {
  if (center) return offset - (port - size) / 2;
  if (offset < 0) return offset;
  if (offset + size > port) return Math.min(offset, offset + size - port);
  return 0;
}

/** Whether this element scrolls its own content, rather than growing with it. */
function isScrollable(el: Element): boolean {
  const style = getComputedStyle(el);
  const scrolls = (value: string) =>
    value === "auto" || value === "scroll" || value === "overlay";
  return (
    (scrolls(style.overflowY) && el.scrollHeight > el.clientHeight) ||
    (scrolls(style.overflowX) && el.scrollWidth > el.clientWidth)
  );
}

const NO_PATHS: ReadonlySet<string> = new Set();

/** What `screenshotPage` answers: the picture, or why it could not be taken. */
async function screenshotReply(
  message: Extract<ValCanvasStudioMessage, { type: "screenshotPage" }>,
): Promise<ValCanvasPageMessage> {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageScreenshot",
      requestId: message.requestId,
      screenshot: await screenshotPage(window, {
        ...(message.fullPage !== undefined
          ? { fullPage: message.fullPage }
          : {}),
        // The picker's highlight is the Studio's, not the page's.
        exclude: (element) => element.hasAttribute("data-val-picker"),
      }),
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageScreenshot",
      requestId: message.requestId,
      screenshot: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * The page's log (`pageLog.ts`). Started when the provider's module was
 * evaluated in the canvas, before hydration; started here, as late as the
 * bridge mounts, only if that did not happen -- a document that was not the
 * canvas when the provider loaded (see `isValCanvasFrame`).
 */
function pageLog() {
  return installPageLog(window);
}

/** What `readPageLog` answers: the page's log, or why it could not be read. */
function readPageLogReply(
  message: Extract<ValCanvasStudioMessage, { type: "readPageLog" }>,
): ValCanvasPageMessage {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageLogRead",
      requestId: message.requestId,
      log: pageLog().read({
        ...(message.sinceNavigation !== undefined
          ? { sinceNavigation: message.sinceNavigation }
          : {}),
        ...(message.levels !== undefined ? { levels: message.levels } : {}),
      }),
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageLogRead",
      requestId: message.requestId,
      log: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** What `readPage` answers: the page read, or why it could not be. */
function readPageReply(
  message: Extract<ValCanvasStudioMessage, { type: "readPage" }>,
): ValCanvasPageMessage {
  try {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageRead",
      requestId: message.requestId,
      snapshot: {
        ...readPageSnapshot(document, {
          ...(message.selector !== undefined
            ? { selector: message.selector }
            : {}),
          ...(message.maxItems !== undefined
            ? { maxItems: message.maxItems }
            : {}),
        }),
        // So the assistant notices the page threw without asking.
        log: pageLog().counts(),
      },
    };
  } catch (error) {
    return {
      val: VAL_CANVAS_MESSAGE,
      type: "pageRead",
      requestId: message.requestId,
      snapshot: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
