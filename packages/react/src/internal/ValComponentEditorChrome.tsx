"use client";

import { Internal, type SourcePath } from "@valbuild/core";
import {
  DEFAULT_CANVAS_SELECTION,
  VAL_CANVAS_CONTROLS_ATTRIBUTE,
  VAL_CANVAS_EDITING_ATTRIBUTE,
  VAL_CANVAS_NO_ADD_ATTRIBUTE,
  VAL_CANVAS_NO_REMOVE_ATTRIBUTE,
  VAL_CANVAS_NO_MOVE_ATTRIBUTE,
  VAL_COMPONENT_LIST_ATTRIBUTE,
  VAL_CANVAS_SELECTION_PROPERTY,
  VAL_COMPONENT_ATTRIBUTE,
  VAL_COMPONENT_DRAGGING_ATTRIBUTE,
  VAL_CANVAS_MESSAGE,
  isValCanvasFrame,
  type ValCanvasComponentEdit,
  type ValCanvasPageMessage,
} from "@valbuild/shared/client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  CONTROL_FONT,
  Icon,
  ItemControls,
  type Bounds,
  type ItemRect,
} from "./ValComponentItemControls";

/**
 * On the element around each component `ValComponentEditor` renders. It has
 * no value: an item is known by its PLACE among its siblings, which is what
 * an edit to a list is made of.
 */
export { VAL_COMPONENT_ATTRIBUTE };

export { borderStrips, outlineRect } from "./ValComponentItemControls";

/** On the element around a list, with the list's path once there is one. */
export { VAL_COMPONENT_LIST_ATTRIBUTE };

/**
 * `true` where a list must not be arranged although the document is inside
 * the Studio: the preview of ONE component beside its fields
 * (`ValPreviewBridgeCore`). That frame is in the Studio too, so it looks like
 * the canvas from the inside, but nothing there is listening for an edit to
 * a list - the controls would be buttons that do nothing.
 */
export const ValComponentControlsOff = createContext(false);

/**
 * Whether a list runs across rather than down: its first two items sit side
 * by side. A list of one has no direction, and down is the answer that costs
 * nothing when it is wrong.
 */
export function isHorizontal(rects: readonly ItemRect[]): boolean {
  const [first, second] = rects;
  if (first === undefined || second === undefined) {
    return false;
  }
  return second.left >= first.left + first.width / 2;
}

/**
 * Where a dragged item would land if it were let go at `point`: the number of
 * items that come before that place, so `0` is the top of the list and
 * `rects.length` is the end of it.
 *
 * An item comes before the pointer once the pointer has passed its middle,
 * which is what makes a section give way when it is half covered instead of
 * at its very edge.
 */
export function slotAt(
  rects: readonly ItemRect[],
  point: { x: number; y: number },
): number {
  const horizontal = isHorizontal(rects);
  let slot = 0;
  for (const rect of rects) {
    const middle = horizontal
      ? rect.left + rect.width / 2
      : rect.top + rect.height / 2;
    if ((horizontal ? point.x : point.y) < middle) {
      break;
    }
    slot++;
  }
  return slot;
}

/**
 * The index an item ends up at when it is dropped in `slot`, or `null` when
 * that is where it already is. The two slots on either side of an item are
 * both its own place; past it, taking the item out moves everything up one.
 */
export function moveTarget(from: number, slot: number): number | null {
  if (slot === from || slot === from + 1) {
    return null;
  }
  return slot > from ? slot - 1 : slot;
}

/**
 * The element around a list of components, and - in the Studio's canvas - the
 * controls to arrange it. See `ValComponentEditor`.
 *
 * The controls exist only when three things are true: the page is in the
 * canvas frame, so there is a Studio to hear what was asked for; the list
 * has a path, which it has when the page is showing draft content; and the
 * Studio's Select is on. Anywhere else this is one element and its children.
 */
export function ValComponentList({
  path,
  className,
  count,
  children,
}: {
  path: SourcePath | undefined;
  className?: string;
  count: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inCanvas = useIsCanvasFrame();
  const off = useContext(ValComponentControlsOff);
  const editMode = useEditMode();
  const editing = inCanvas && editMode && !off && path !== undefined;
  const canAdd = !useIsListedOnPage(VAL_CANVAS_NO_ADD_ATTRIBUTE, path);
  const canRemove = !useIsListedOnPage(VAL_CANVAS_NO_REMOVE_ATTRIBUTE, path);
  const canMove = !useIsListedOnPage(VAL_CANVAS_NO_MOVE_ATTRIBUTE, path);
  return (
    <div
      ref={ref}
      className={className}
      {...{ [VAL_COMPONENT_LIST_ATTRIBUTE]: path ?? "" }}
    >
      {children}
      {editing && count === 0 && canAdd && <EmptyList path={path} />}
      {editing && (
        <ListControls
          listRef={ref}
          path={path}
          canAdd={canAdd}
          canRemove={canRemove}
          canMove={canMove}
        />
      )}
    </div>
  );
}

function subscribeToNothing() {
  return () => {};
}

/**
 * Whether this document is the Studio's canvas. `false` on the server and
 * for the first render in the browser, so what is hydrated is what was sent.
 */
function useIsCanvasFrame(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => isValCanvasFrame(window.location.search, readParentPathname()),
    () => false,
  );
}

function readParentPathname(): string | null {
  try {
    if (window.parent === window) {
      return null;
    }
    return window.parent.location.pathname;
  } catch {
    // A parent on another origin: not the Studio, whose canvas is the same app
    return null;
  }
}

function send(message: ValCanvasPageMessage) {
  // To the Studio, which is the same app: nothing on another origin is told
  // what an editor did.
  window.parent.postMessage(message, window.location.origin);
}

function sendEdit(edit: ValCanvasComponentEdit) {
  send({ val: VAL_CANVAS_MESSAGE, type: "componentEdit", edit });
}

/**
 * Whether the Studio's Select is on, which the canvas bridge says on `<html>`
 * ({@link VAL_CANVAS_EDITING_ATTRIBUTE}). Off, the page in the canvas is a
 * page - read and clicked as a visitor would - and nothing is drawn on it.
 */
function subscribeToCanvas(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [
      VAL_CANVAS_EDITING_ATTRIBUTE,
      VAL_CANVAS_NO_ADD_ATTRIBUTE,
      VAL_CANVAS_NO_REMOVE_ATTRIBUTE,
      VAL_CANVAS_NO_MOVE_ATTRIBUTE,
    ],
  });
  return () => observer.disconnect();
}

function useEditMode(): boolean {
  return useSyncExternalStore(
    subscribeToCanvas,
    () => document.documentElement.hasAttribute(VAL_CANVAS_EDITING_ATTRIBUTE),
    () => false,
  );
}

/**
 * Whether the list at `path` is one the Studio says this person may not add
 * to, remove from or reorder: see {@link VAL_CANVAS_NO_ADD_ATTRIBUTE}.
 */
function useIsListedOnPage(
  attribute: string,
  path: SourcePath | undefined,
): boolean {
  return useSyncExternalStore(
    subscribeToCanvas,
    () => path !== undefined && listedOnPage(attribute).includes(path),
    () => false,
  );
}

function listedOnPage(attribute: string): unknown[] {
  const value = document.documentElement.getAttribute(attribute);
  if (value === null) {
    return [];
  }
  try {
    const listed: unknown = JSON.parse(value);
    return Array.isArray(listed) ? listed : [];
  } catch {
    // Not written by the bridge
    return [];
  }
}

/**
 * The Studio's selection colour, which the canvas bridge sets on the page's
 * root ({@link VAL_CANVAS_SELECTION_PROPERTY}), or Val's green. A CSS value
 * rather than a colour read from a message: a list rendered after the Studio
 * said it - one inside a section just added, or on a page navigated to - was
 * not there to hear it.
 */
const SELECTION_COLOR = `var(${VAL_CANVAS_SELECTION_PROPERTY}, ${DEFAULT_CANVAS_SELECTION})`;

/** A list with nothing in it has nothing to hover: the way in is a button. */
function EmptyList({ path }: { path: SourcePath }) {
  const color = SELECTION_COLOR;
  return (
    <button
      type="button"
      onClick={() => sendEdit({ op: "insert", list: path, index: 0 })}
      style={{
        all: "unset",
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        width: "100%",
        minHeight: 96,
        border: `1px dashed ${color}`,
        borderRadius: 8,
        color,
        font: CONTROL_FONT,
        cursor: "pointer",
      }}
    >
      <Icon name="plus" />
      Add a section
    </button>
  );
}

/** Above the page, below nothing: the controls must not be covered. */
const CONTROL_Z_INDEX = 2147483000;

/** How near the edge of the window a drag starts scrolling, and how fast. */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 14;

function itemsOf(list: HTMLElement | null): HTMLElement[] {
  if (list === null) {
    return [];
  }
  const items: HTMLElement[] = [];
  for (const child of Array.from(list.children)) {
    if (
      child instanceof HTMLElement &&
      child.hasAttribute(VAL_COMPONENT_ATTRIBUTE)
    ) {
      items.push(child);
    }
  }
  return items;
}

/**
 * A rectangle measured in the window, as offsets from `origin`: where the
 * controls' layer actually is, which is the window's corner unless an
 * ancestor made itself the containing block of fixed elements.
 */
export function relativeTo(
  rect: ItemRect,
  origin: { x: number; y: number },
): ItemRect {
  return {
    top: rect.top - origin.y,
    left: rect.left - origin.x,
    width: rect.width,
    height: rect.height,
  };
}

function rectOf(element: HTMLElement): ItemRect {
  const { top, left, width, height } = element.getBoundingClientRect();
  return { top, left, width, height };
}

/** Where the controls' layer is in the window: see {@link relativeTo}. */
function originOf(layer: HTMLElement | null): { x: number; y: number } {
  const rect = layer?.getBoundingClientRect();
  return { x: rect?.left ?? 0, y: rect?.top ?? 0 };
}

/** Before anything is measured. Nothing is drawn then either. */
const NO_BOUNDS: Bounds = { top: 0, left: 0, right: 0, bottom: 0 };

/**
 * The window, less its scrollbars, as offsets from `origin`.
 */
function windowBounds(origin: { x: number; y: number }): Bounds {
  const { clientWidth, clientHeight } = document.documentElement;
  return {
    top: -origin.y,
    left: -origin.x,
    right: clientWidth - origin.x,
    bottom: clientHeight - origin.y,
  };
}

/**
 * The controls on a list, drawn over the page rather than in it: a layer of
 * its own, positioned from where the items are, so nothing about the page's
 * own layout has to make room for them.
 *
 * The layer is the list's last child and not a portal on `<body>`, which
 * would need `react-dom`: this file is reached from `val.config.ts` (through
 * the framework package's entry), which Val also evaluates where there is no
 * DOM to import. It is `position: fixed`, so it takes no room in the list;
 * and it is measured rather than assumed to sit at the window's corner,
 * because an ancestor with a `transform` or a `filter` moves a fixed
 * element's origin to itself ({@link relativeTo}).
 */
function ListControls({
  listRef,
  path,
  canAdd,
  canRemove,
  canMove,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  path: SourcePath;
  canAdd: boolean;
  canRemove: boolean;
  canMove: boolean;
}) {
  const color = SELECTION_COLOR;
  const layerRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // The item being dragged, and the place it would land in if let go now
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragSlot, setDragSlot] = useState(0);
  // Where the items are, in the window. Measured when something could have
  // moved them - the pointer reaching another item, a scroll, a resize, a
  // drag - and never while rendering.
  const [rects, setRects] = useState<readonly ItemRect[]>([]);
  const [bounds, setBounds] = useState<Bounds>(NO_BOUNDS);
  const measureItems = useCallback((): ItemRect[] => {
    const origin = originOf(layerRef.current);
    return itemsOf(listRef.current).map((item) =>
      relativeTo(rectOf(item), origin),
    );
  }, [listRef]);
  const measure = useCallback(() => {
    setRects(measureItems());
    setBounds(windowBounds(originOf(layerRef.current)));
  }, [measureItems]);
  // What `hover` is, for the handlers: they compare against it on every move
  // of the pointer, and must not wait for a render to know it.
  const hovered = useRef<number | null>(null);
  const hoverOn = useCallback(
    (next: number | null) => {
      if (hovered.current === next) return;
      hovered.current = next;
      setHover(next);
      if (next !== null) {
        measure();
      }
    },
    [measure],
  );
  const dragging = dragFrom !== null;

  // Which item the pointer is over.
  useEffect(() => {
    if (dragging) return;
    const onMove = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      // On the controls themselves: they belong to the item they are on.
      if (layerRef.current?.contains(target)) return;
      // The NEAREST component only, so a list inside a component of another
      // list answers for its own items and the outer one stays out of it.
      const item = target.closest(`[${VAL_COMPONENT_ATTRIBUTE}]`);
      const index =
        item instanceof HTMLElement && item.parentElement === listRef.current
          ? itemsOf(listRef.current).indexOf(item)
          : -1;
      hoverOn(index === -1 ? null : index);
    };
    const onLeave = () => hoverOn(null);
    document.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [dragging, listRef, hoverOn]);

  // The page scrolls and resizes under the controls.
  const active = hover !== null || dragging;
  useEffect(() => {
    if (!active) return;
    window.addEventListener("scroll", measure, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, { capture: true });
      window.removeEventListener("resize", measure);
    };
  }, [active, measure]);

  // A drag, once started, is the whole document's: the pointer leaves the
  // handle at once, and has to be followed wherever it goes.
  useEffect(() => {
    if (dragFrom === null) return;
    // Kept here as well as in state: letting go has to know the slot the
    // pointer is over NOW, and must send its edit exactly once - from the
    // handler, never from a state updater, which React may run twice.
    let slot = dragFrom;
    let pointer: { x: number; y: number } | null = null;
    const place = () => {
      if (pointer === null) return;
      setRects(measureItems());
      // In the window's own coordinates, which is what the pointer is in
      slot = slotAt(itemsOf(listRef.current).map(rectOf), pointer);
      setDragSlot(slot);
    };
    // Scrolling while the pointer rests near an edge: a pointer that is held
    // still sends no events, so the page is moved on every frame instead.
    let frame = requestAnimationFrame(function scroll() {
      frame = requestAnimationFrame(scroll);
      if (pointer === null) return;
      const step =
        pointer.y < SCROLL_EDGE
          ? -SCROLL_STEP
          : pointer.y > window.innerHeight - SCROLL_EDGE
            ? SCROLL_STEP
            : 0;
      if (step !== 0) {
        window.scrollBy(0, step);
        place();
      }
    });
    const end = () => {
      setDragFrom(null);
      hoverOn(null);
    };
    const onMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
      place();
    };
    const onUp = () => {
      const to = moveTarget(dragFrom, slot);
      if (to !== null) {
        sendEdit({ op: "move", list: path, from: dragFrom, to });
      }
      end();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        end();
      }
    };
    const selectable = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    document.documentElement.setAttribute(VAL_COMPONENT_DRAGGING_ATTRIBUTE, "");
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", end);
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.userSelect = selectable;
      document.documentElement.removeAttribute(
        VAL_COMPONENT_DRAGGING_ATTRIBUTE,
      );
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", onKey);
    };
  }, [dragFrom, listRef, path, measureItems, hoverOn]);

  const open = useCallback(
    (index: number) => {
      const itemPath = Internal.createValPathOfItem(path, index);
      if (itemPath !== undefined) {
        send({ val: VAL_CANVAS_MESSAGE, type: "clicked", paths: [itemPath] });
      }
    },
    [path],
  );

  const horizontal = isHorizontal(rects);
  const shown = dragFrom !== null ? dragFrom : hover;
  const rect = shown !== null ? rects[shown] : undefined;

  let controls: ReactNode = null;
  if (dragFrom !== null) {
    // The line at the start of slot `k`: before item `k`, or - past the
    // last item - after it.
    const lineAt = (k: number): CSSProperties | null => {
      const before = rects[k];
      const last = rects[rects.length - 1];
      if (before !== undefined) {
        return horizontal
          ? { top: before.top, left: before.left - 2, height: before.height }
          : { top: before.top - 2, left: before.left, width: before.width };
      }
      if (last !== undefined) {
        return horizontal
          ? {
              top: last.top,
              left: last.left + last.width - 2,
              height: last.height,
            }
          : {
              top: last.top + last.height - 2,
              left: last.left,
              width: last.width,
            };
      }
      return null;
    };
    const places: ReactNode[] = [];
    for (let k = 0; k <= rects.length; k++) {
      // The two places next to the item are where it already is
      if (moveTarget(dragFrom, k) === null) continue;
      const line = lineAt(k);
      if (line === null) continue;
      const chosen = k === dragSlot;
      places.push(
        <DropMarker
          key={k}
          chosen={chosen}
          horizontal={horizontal}
          color={color}
          line={line}
        />,
      );
    }
    controls = (
      <>
        {rect !== undefined && (
          <div
            style={{
              position: "absolute",
              ...rect,
              background: color,
              opacity: 0.12,
              pointerEvents: "none",
            }}
          />
        )}
        {places}
      </>
    );
  } else if (hover !== null && rect !== undefined) {
    const count = rects.length;
    const startDrag = (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      setDragSlot(hover);
      setDragFrom(hover);
    };
    controls = (
      <ItemControls
        // Another item is another set of controls: a removal waiting to be
        // confirmed is for the item it was asked on, and no other
        key={hover}
        rect={rect}
        bounds={bounds}
        index={hover}
        count={count}
        horizontal={horizontal}
        color={color}
        onStartDrag={canMove ? startDrag : undefined}
        onInsert={
          canAdd
            ? (index) => sendEdit({ op: "insert", list: path, index })
            : undefined
        }
        onMove={
          canMove
            ? (to) => {
                sendEdit({ op: "move", list: path, from: hover, to });
                hoverOn(null);
              }
            : undefined
        }
        onOpen={() => open(hover)}
        onOpenComponent={() => {
          const itemPath = Internal.createValPathOfItem(path, hover);
          if (itemPath !== undefined) {
            send({
              val: VAL_CANVAS_MESSAGE,
              type: "openComponent",
              path: itemPath,
            });
          }
        }}
        onRemove={
          canRemove
            ? () => {
                sendEdit({ op: "remove", list: path, index: hover });
                hoverOn(null);
              }
            : undefined
        }
      />
    );
  }

  return (
    <div
      ref={layerRef}
      {...{ [VAL_CANVAS_CONTROLS_ATTRIBUTE]: "" }}
      style={{ position: "fixed", top: 0, left: 0, zIndex: CONTROL_Z_INDEX }}
    >
      {controls}
    </div>
  );
}

/** How long a place a section could go to takes to fade from full to faint. */
const MARKER_FADE_MS = 700;
const MARKER_FAINT = 0.35;

/**
 * One place the dragged section could land. All of them are drawn at full
 * strength when the drag starts, so the editor sees where they are, and then
 * settle to faint so the page can be read. The place it would land in now
 * stays solid and carries `data-val-component-drop`.
 *
 * The fade runs once, when the marker appears: `animate` is the Web
 * Animations API, so it needs no stylesheet in the customer's page and does
 * not restart when the marker is re-rendered as the pointer moves.
 */
function DropMarker({
  chosen,
  horizontal,
  color,
  line,
}: {
  chosen: boolean;
  horizontal: boolean;
  color: string;
  line: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    // Not every environment has it (jsdom); the marker is simply faint then
    if (!element || typeof element.animate !== "function") return;
    const fade = element.animate([{ opacity: 1 }, { opacity: MARKER_FAINT }], {
      duration: MARKER_FADE_MS,
      easing: "ease-out",
    });
    return () => fade.cancel();
  }, []);
  return (
    <div
      ref={ref}
      // Only the place it would land in is THE drop line; the rest say where
      // else it could go.
      {...(chosen
        ? { "data-val-component-drop": "" }
        : { "data-val-component-slot": "" })}
      style={{
        position: "absolute",
        ...(horizontal
          ? { width: chosen ? 4 : 2 }
          : { height: chosen ? 4 : 2 }),
        ...line,
        background: color,
        opacity: chosen ? 1 : MARKER_FAINT,
        transition: "opacity 150ms",
        borderRadius: 2,
        pointerEvents: "none",
      }}
    />
  );
}
