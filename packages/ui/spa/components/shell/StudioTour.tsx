import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { SourcePath } from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";
import { Compass, Sparkles, X } from "lucide-react";
import { cn } from "../designSystem/cn";
import { isPathWithin } from "../../utils/sourcePath";
import { TourMoveOn, TourStep, TourStepEnd } from "./tourSteps";
import { ShellPanel } from "./types";
import { CLEAR_OF_BOTTOM_BARS } from "./MobileChrome";

/** Where the card is drawn, in shell coordinates. */
type Box = { top: number; left: number; width: number; height: number };

/**
 * How far the card sits from the thing it points at, in px: room for the
 * arrow, whose tip then reaches the ring (4-6px outside the target).
 */
const GAP = 14;
/** Never closer than this to the edge of the shell. */
const MARGIN = 12;
const CARD_WIDTH = 296;
/** Wider when the step shows code, so a line of a schema fits on one. */
const CARD_WIDTH_WITH_CODE = 380;
/**
 * Below this width the ring look's card is a sheet along the bottom rather
 * than a card beside its target: on a phone there is no beside, and a card
 * in the middle of the page covers the heading it is asking you to click.
 */
const SHEET_BELOW = 640;
/** How often an open step is measured again. See the layout effect. */
const REMEASURE_MS = 250;
/** The spotlight's dimming. */
const SCRIM = "rgb(0 0 0 / 0.55)";
/** The soft band just outside the line around a target, in both looks. */
const HALO =
  "color-mix(in srgb, var(--border-brand-secondary) 22%, transparent)";

function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height
  );
}

/**
 * The element this step is about, in coordinates relative to `root`.
 *
 * Relative, because the overlay is positioned inside the shell rather than in
 * the page: the Studio is a shadow root inside somebody else's document, and
 * viewport coordinates would be right only while nothing above it scrolled.
 *
 * Null whenever the target cannot be found, which is a normal outcome rather
 * than a fault — the rail is not drawn below 1200px, and three of the top
 * bar's controls move to the bottom bar on a phone. See `TourStep.target`.
 */
function measureTarget(
  root: HTMLElement,
  target?: string,
  field?: SourcePath,
): Box | null {
  if (!target && !field) return null;
  // `getRootNode()` rather than `document`: everything here lives inside the
  // Studio's shadow root, and a document-level query finds none of it.
  const scope = root.getRootNode();
  if (!(scope instanceof Document || scope instanceof ShadowRoot)) return null;
  /*
   * A field, wherever it is shown: the page's fields column marks each with
   * `data-canvas-field`, the module editor with `data-val-studio-path`. The
   * path goes into the selector as a CSS string, quotes and all -- a source
   * path has them (`?p="/"."title"`) and would otherwise end the selector.
   */
  if (field) {
    const value = JSON.stringify(field);
    const box = firstOnScreen(
      scope,
      `[data-canvas-field=${value}], [data-val-studio-path=${value}]`,
    );
    if (box) return relativeTo(root, box);
  }
  if (!target) return null;
  /*
   * The first one that is on screen, not the first in the tree: a control can
   * be drawn twice, once for wide screens and once for phones, with the other
   * hidden -- the language filter is -- and the hidden one may come first.
   *
   * A control that is in the tree but not on screen — `display:none` on a
   * hidden panel, a button that has not laid out yet — measures zero, and a
   * spotlight on a zero-sized box is a dot in the corner.
   */
  // `~=`: a control can stand in for several, the phone's menu button for
  // every destination the rail would have shown.
  const rect = firstOnScreen(scope, `[data-val-tour~="${target}"]`);
  return rect ? relativeTo(root, rect) : null;
}

/**
 * Whether a step's target is on the page at all, seen or not: laid out, and
 * not in a pane off to one side. A field that is scrolled away is rendered;
 * one on a page nobody has opened is not.
 */
export function isTargetRendered(
  root: HTMLElement,
  target?: string,
  field?: SourcePath,
): boolean {
  const scope = root.getRootNode();
  if (!(scope instanceof Document || scope instanceof ShadowRoot)) return false;
  const selector = [
    ...(field
      ? [
          `[data-canvas-field=${JSON.stringify(field)}]`,
          `[data-val-studio-path=${JSON.stringify(field)}]`,
        ]
      : []),
    ...(target ? [`[data-val-tour~="${target}"]`] : []),
  ].join(", ");
  if (!selector) return false;
  return [...scope.querySelectorAll(selector)].some((node) => {
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && !node.closest("[inert]");
  });
}

/**
 * Whether a step's target can be seen right now: what decides that a field
 * already on screen is left alone rather than opened. See `revealForTour`.
 */
export function isTargetOnScreen(
  root: HTMLElement,
  target?: string,
  field?: SourcePath,
): boolean {
  return measureTarget(root, target, field) !== null;
}

/**
 * The first element matching `selector` that has a box on screen AND can be
 * seen there.
 *
 * Having a box is not the same as being seen. On a phone a panel opens over
 * the whole Studio, and the menu button that opened it is still laid out
 * underneath: a ring drawn around it outlined a patch of the panel, and the
 * card pointed at nothing anybody could find.
 */
function firstOnScreen(
  scope: Document | ShadowRoot,
  selector: string,
): DOMRect | null {
  for (const node of scope.querySelectorAll(selector)) {
    if (!(node instanceof HTMLElement)) continue;
    const box = seenBox(scope, node);
    if (box) return box;
  }
  return null;
}

/**
 * Where `node` is on screen, if the person can see it there; null if not.
 *
 * The one test of "can be seen" for both drawing a ring and telling the
 * assistant what it can point at, so the two never disagree:
 *
 * - a box at all (`display: none` measures zero);
 * - not in a pane that is off to one side of a phone's strip (`inert`);
 * - inside the viewport -- a row scrolled out of its list still has a box,
 *   and the browser cannot say what is drawn over a point it does not show;
 * - nothing else drawn over its middle (`isCovered`).
 */
function seenBox(scope: Document | ShadowRoot, node: Element): DOMRect | null {
  const box = node.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return null;
  if (node.closest("[inert]")) return null;
  if (!inViewport(box)) return null;
  if (middleClipped(node, box)) return null;
  if (isCovered(scope, node, box)) return null;
  return box;
}

/**
 * Whether the middle of `node` is outside something it scrolls in: a row or
 * a heading scrolled out of its column. The browser reports the column
 * itself at that point, which `isCovered` takes for the target (a parent of
 * it), so this has to be asked separately.
 */
const CLIPS = /^(hidden|auto|scroll|clip|overlay)$/;
function middleClipped(node: Element, box: DOMRect): boolean {
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  for (let up = node.parentElement; up !== null; up = up.parentElement) {
    const style = getComputedStyle(up);
    // Only what clips: `visible` does not, and neither does the empty value
    // an engine with no layout reports.
    if (!CLIPS.test(style.overflowX) && !CLIPS.test(style.overflowY)) {
      continue;
    }
    const clip = up.getBoundingClientRect();
    if (clip.width === 0 && clip.height === 0) continue;
    if (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom) {
      return true;
    }
  }
  return false;
}

function inViewport(box: DOMRect): boolean {
  const middleX = box.left + box.width / 2;
  const middleY = box.top + box.height / 2;
  return (
    middleX >= 0 &&
    middleY >= 0 &&
    middleX <= window.innerWidth &&
    middleY <= window.innerHeight
  );
}

/**
 * Scroll a step's target into view when it is there but cannot be seen
 * whole: a row further down Pages than the phone shows, or the language
 * filter in a page's heading under the floating top bar. Only what is laid
 * out and reachable -- not in a pane off to one side -- and only once per
 * step, so the tour does not fight someone scrolling. False while there is
 * nothing to judge yet: the panel it is in may not have mounted, or what is
 * over it may be on its way out.
 */
function revealTarget(
  root: HTMLElement,
  target?: string,
  field?: SourcePath,
): boolean {
  const scope = root.getRootNode();
  if (!(scope instanceof Document || scope instanceof ShadowRoot)) return false;
  const selectors = [
    ...(field
      ? [
          `[data-canvas-field=${JSON.stringify(field)}], [data-val-studio-path=${JSON.stringify(field)}]`,
        ]
      : []),
    ...(target ? [`[data-val-tour~="${target}"]`] : []),
  ];
  for (const selector of selectors) {
    for (const node of scope.querySelectorAll(selector)) {
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (node.closest("[inert]")) continue;
      if (inViewport(box) && !middleClipped(node, box)) {
        // In sight. Covered by something is not a thing scrolling mends --
        // and is often a sheet the last step opened, closing as this runs --
        // so it is judged again on the next measure rather than settled now.
        return !isCovered(scope, node, box);
      }
      /*
       * Into the middle of what it scrolls in: out of sight below a list, or
       * clipped under the top of its column -- the language filter in a
       * page's heading, once the editor has scrolled to a field below it.
       */
      node.scrollIntoView({ block: "center", inline: "nearest" });
      return true;
    }
  }
  return false;
}

/**
 * Every tour target the person can see right now, by name: what the
 * assistant can point a guide at. The same test the tour draws with, so a
 * name listed here is one a step can ring.
 */
export function tourTargetsOnScreen(root: Element): string[] {
  const scope = root.getRootNode();
  if (!(scope instanceof Document || scope instanceof ShadowRoot)) return [];
  const names = new Set<string>();
  for (const node of root.querySelectorAll("[data-val-tour]")) {
    if (seenBox(scope, node) === null) continue;
    for (const name of (node.getAttribute("data-val-tour") ?? "").split(
      /\s+/,
    )) {
      if (name !== "") names.add(name);
    }
  }
  return [...names];
}

/** Where `isCovered` looks: the middle, and a point in each quarter. */
type SamplePoints = readonly (readonly [number, number])[];
const SAMPLE_POINTS: SamplePoints = [
  [0.5, 0.5],
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
];
const MIDDLE: SamplePoints = [[0.5, 0.5]];
/** From this many square px a target is a region rather than a control. */
const LARGE_AREA = 200 * 200;

/**
 * Whether something other than the tour is drawn over the middle of `node`.
 *
 * The tour's own layers are skipped: the spotlight's sheet is over everything
 * on purpose. Anything else on top that is not `node`, inside it or around it
 * is in the way. Where the browser cannot say -- the point is off screen, or
 * there is no `elementsFromPoint`, as in jsdom -- it is not covered: a ring
 * that might be hidden is better than none.
 */
export function isCovered(
  scope: Pick<Document | ShadowRoot, "elementsFromPoint">,
  node: Element,
  box: { left: number; top: number; width: number; height: number },
  points?: SamplePoints,
): boolean {
  if (typeof scope.elementsFromPoint !== "function") return false;
  /*
   * A control is covered when its middle is: half a button under a popover
   * is not a button anybody can find and press. A large region -- the page in
   * the preview, a panel -- is covered only if it is covered everywhere it is
   * looked at, its middle and a point in each quarter: the assistant's column
   * covers half the preview on a tablet, and the half that shows is still
   * the page.
   */
  const looks =
    points ?? (box.width * box.height >= LARGE_AREA ? SAMPLE_POINTS : MIDDLE);
  return looks.every(([x, y]) => {
    const hits = scope.elementsFromPoint(
      box.left + box.width * x,
      box.top + box.height * y,
    );
    const top = hits.find((hit) => !hit.closest("[data-val-tour-layer]"));
    if (!top) return false;
    return !(top === node || node.contains(top) || top.contains(node));
  });
}

function relativeTo(root: HTMLElement, rect: DOMRect): Box {
  const rootRect = root.getBoundingClientRect();
  return {
    top: rect.top - rootRect.top,
    left: rect.left - rootRect.left,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * The open panel, if there is one, in the same coordinates.
 *
 * A step that opens a panel is a step ABOUT that panel, and the card was
 * landing on top of it: the spotlight is on a 32px rail icon at the left edge,
 * "below the target" is directly over the panel that just slid out, and the
 * reader was told to look at something the tour was covering.
 *
 * Whichever panel is on screen rather than the one this step asked for — a
 * panel left open from before is just as much in the way.
 */
function measureAvoid(root: HTMLElement): Box | null {
  const scope = root.getRootNode();
  if (!(scope instanceof Document || scope instanceof ShadowRoot)) return null;
  const rootRect = root.getBoundingClientRect();
  for (const node of scope.querySelectorAll("[data-val-tour-surface]")) {
    if (!(node instanceof HTMLElement)) continue;
    const rect = node.getBoundingClientRect();
    // A panel rendered but hidden — the assistant, which is never unmounted —
    // measures zero and is not in anybody's way.
    if (rect.width === 0 || rect.height === 0) continue;
    return {
      top: rect.top - rootRect.top,
      left: rect.left - rootRect.left,
      width: rect.width,
      height: rect.height,
    };
  }
  return null;
}

/** Whether two boxes share any pixels. */
function overlaps(a: Box, b: Box): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/**
 * Where to put the card, given what it is pointing at and how much room there
 * is.
 *
 * Below the target when it fits, above it when it does not, and centred when
 * there is no target at all. Always clamped inside the shell: a card that
 * hangs off the edge is a card with its buttons off the edge.
 */
export function placeCard(
  target: Box | null,
  shell: { width: number; height: number },
  card: { width: number; height: number },
  /** A region the card must not cover, when it can be helped. See `measureAvoid`. */
  avoid?: Box | null,
): { top: number; left: number } {
  if (!target) {
    return {
      top: Math.max(MARGIN, (shell.height - card.height) / 2),
      left: Math.max(MARGIN, (shell.width - card.width) / 2),
    };
  }
  const below = target.top + target.height + GAP;
  const above = target.top - card.height - GAP;
  const fitsBelow = below + card.height + MARGIN <= shell.height;
  const fitsAbove = above >= MARGIN;
  if (!fitsBelow && !fitsAbove) {
    /*
     * A target as tall as the shell -- the page, on a laptop -- leaves no
     * room above or below it, and the middle of the shell is the middle of the
     * TARGET: the card landed on the very heading it was asking someone to
     * click, and took the click. Beside it, on whichever side there is room,
     * level with its top; the middle only when there is room on neither.
     */
    const beside =
      target.left + target.width + GAP + card.width + MARGIN <= shell.width
        ? target.left + target.width + GAP
        : target.left - GAP - card.width >= MARGIN
          ? target.left - GAP - card.width
          : null;
    if (beside !== null) {
      return {
        top: Math.min(
          Math.max(MARGIN, target.top),
          Math.max(MARGIN, shell.height - card.height - MARGIN),
        ),
        left: beside,
      };
    }
  }
  const top = fitsBelow
    ? below
    : fitsAbove
      ? above
      : Math.max(MARGIN, (shell.height - card.height) / 2);
  // Aligned to the target's left edge, so the card reads as belonging to it,
  // then pulled back inside the shell.
  const clamp = (value: number) =>
    Math.min(
      Math.max(MARGIN, value),
      Math.max(MARGIN, shell.width - card.width - MARGIN),
    );
  const left = clamp(target.left);
  if (!avoid || !overlaps({ top, left, ...card }, avoid)) {
    return { top, left };
  }
  // Beside the panel rather than over it, on whichever side it fits. If it
  // fits on neither — a phone, where a sheet is most of the screen — the
  // original placement stands: a card half off the screen is worse than a
  // card over a panel.
  const beyond = avoid.left + avoid.width + GAP;
  const before = avoid.left - GAP - card.width;
  if (beyond + card.width + MARGIN <= shell.width) {
    return { top, left: beyond };
  }
  if (before >= MARGIN) {
    return { top, left: before };
  }
  return { top, left };
}

/**
 * How far above the bottom of the shell a sheet's lower edge sits, in px: the
 * bottom bars and their margin (`CLEAR_OF_BOTTOM_BARS`, without the safe area,
 * which only moves it further up and so only makes the estimate cautious).
 */
const SHEET_CLEARANCE = 76;
/** And how far below the top a sheet at the top starts: under the top bar. */
const SHEET_TOP = 56;

/**
 * Which edge a phone's sheet goes along: the bottom, unless that would cover
 * what the step is about.
 *
 * The bottom first because it is where a thumb is, and because the top bar is
 * where most targets are. But a field low on the screen is exactly where a
 * sheet along the bottom lands, so the sheet moves to the top for that one --
 * the bars at the bottom are never covered, since the sheet sits above them.
 */
export function sheetSide(
  target: Box | null,
  shell: { height: number },
  cardHeight: number,
): "top" | "bottom" {
  if (!target) return "bottom";
  const bottom = {
    top: shell.height - SHEET_CLEARANCE - cardHeight,
    left: 0,
    width: Number.MAX_SAFE_INTEGER,
    height: cardHeight,
  };
  if (!overlaps(target, bottom)) return "bottom";
  const top = { ...bottom, top: SHEET_TOP };
  // Covered either way -- a target taller than what is left -- the bottom,
  // where the buttons are easiest to reach.
  return overlaps(target, top) ? "bottom" : "top";
}

/**
 * The card's arrow: which of its edges faces the target, and how far along
 * that edge the arrow sits, in px from the edge's start (its left, or its top).
 */
export type CardArrow = {
  side: "top" | "bottom" | "left" | "right";
  offset: number;
};

/** The arrow keeps this far from the card's corners, which are rounded. */
const ARROW_INSET = 16;

/**
 * Where the card's arrow goes, from where the card ended up rather than from
 * which rule put it there: `placeCard` clamps, and steps aside for panels.
 *
 * The edge facing the target, aimed at the middle of what the two share along
 * that edge. Null when they share nothing -- a card moved beside a panel, or
 * centred because there is no target -- since an arrow pointing past the
 * thing it is about is worse than none.
 */
export function pointArrow(target: Box | null, card: Box): CardArrow | null {
  if (!target) return null;
  const along = (
    cardStart: number,
    cardSize: number,
    targetStart: number,
    targetSize: number,
  ): number | null => {
    const from = Math.max(cardStart, targetStart);
    const to = Math.min(cardStart + cardSize, targetStart + targetSize);
    if (to <= from || cardSize < ARROW_INSET * 2) return null;
    const middle = (from + to) / 2 - cardStart;
    return Math.min(Math.max(middle, ARROW_INSET), cardSize - ARROW_INSET);
  };
  const side: CardArrow["side"] | null =
    card.top >= target.top + target.height
      ? "top"
      : card.top + card.height <= target.top
        ? "bottom"
        : card.left >= target.left + target.width
          ? "left"
          : card.left + card.width <= target.left
            ? "right"
            : null;
  if (side === null) return null;
  const offset =
    side === "top" || side === "bottom"
      ? along(card.left, card.width, target.left, target.width)
      : along(card.top, card.height, target.top, target.height);
  return offset === null ? null : { side, offset };
}

/**
 * The arrow itself: a small square turned 45 degrees, half over the card's
 * edge, with the card's fill and its border on the two sides that show, so
 * it reads as part of the card rather than something stuck to it.
 */
const ARROW_EDGE: Record<CardArrow["side"], string> = {
  top: "-top-[6px] border-l border-t",
  bottom: "-bottom-[6px] border-b border-r",
  left: "-left-[6px] border-b border-l",
  right: "-right-[6px] border-r border-t",
};

/**
 * What the Studio is doing, as far as a step that moves on by itself cares.
 * See `TourMoveOn`.
 */
export type TourObserved = {
  /** The field that is open, if any: the canvas's selection. */
  selectedPath: SourcePath | null;
  /** How many changes Review counts. */
  reviewCount: number;
  openPanel: ShellPanel | null;
  /** The language shown, where the project has more than one. */
  locale: string | null;
  /**
   * The source path of every page there is, where the Studio knows them:
   * what tells a "page added" step that it was THAT page. See `hasMovedOn`.
   */
  pages?: ReadonlySet<string>;
};

/**
 * How a step's "Do it for me" is done: the same calls the Studio makes when
 * the visitor does it themselves, so what it does is what they would have.
 * One that is absent is not offered.
 */
export type TourActions = {
  openPath?: (path: SourcePath) => void;
  write?: (path: SourcePath, value: JSONValue, add: boolean) => void;
  addPage?: (path: SourcePath) => void;
  nextLocale?: () => void;
};

/**
 * Whether the visitor has done what this step asks, judged against how things
 * were when the step began. An edit or a language change has to happen DURING
 * the step: one made before it is not the visitor answering it.
 */
export function hasMovedOn(
  moveOn: TourMoveOn,
  now: TourObserved,
  atStart: TourObserved,
): boolean {
  switch (moveOn.type) {
    case "open":
      return (
        now.selectedPath !== null && isPathWithin(now.selectedPath, moveOn.path)
      );
    case "newPage":
      // Without the pages, any change counts, as for an edit.
      if (now.pages === undefined) {
        return now.reviewCount > atStart.reviewCount;
      }
      // There already: "Do it for me" opens it rather than add over it, and
      // opening it is the step done.
      if (atStart.pages?.has(moveOn.path)) {
        return (
          now.selectedPath !== null &&
          isPathWithin(now.selectedPath, moveOn.path)
        );
      }
      // That page, and not another one or an edit elsewhere.
      return now.pages.has(moveOn.path);
    case "edit":
      return now.reviewCount > atStart.reviewCount;
    case "panel":
      return now.openPanel === moveOn.panel;
    case "locale":
      return now.locale !== atStart.locale;
  }
}

/** Whether this step's "Do it for me" can be done here. */
export function canDoItForMe(
  moveOn: TourMoveOn,
  act: TourActions,
  canOpenPanel: boolean,
): boolean {
  switch (moveOn.type) {
    case "open":
      return act.openPath !== undefined;
    case "edit":
      return moveOn.write !== undefined && act.write !== undefined;
    case "newPage":
      return act.addPage !== undefined;
    case "panel":
      return canOpenPanel;
    case "locale":
      return act.nextLocale !== undefined;
  }
}

/**
 * How long a step that has been done stays up before the next one: long
 * enough to see that it worked, short enough not to wait for.
 */
const MOVE_ON_DELAY_MS = 700;

const NOT_OBSERVED: TourObserved = {
  selectedPath: null,
  reviewCount: 0,
  openPanel: null,
  locale: null,
};

export type StudioTourProps = {
  steps: TourStep[];
  /**
   * Leaves the tour, however it was left.
   *
   * One callback rather than a finished/abandoned pair, because the caller
   * treats the two the same — see `closeTour` in `Shell`.
   */
  onClose: () => void;
  /**
   * The last step was done, rather than the tour left part way. Called
   * before `onClose`. The demo script ticks a tour off with it.
   */
  onFinish?: () => void;
  /**
   * Open (or close, with `null`) a panel, so the step's subject is on screen
   * behind the card. The tour drives the real navigation rather than drawing
   * a picture of it: what someone has to recognise again tomorrow is the
   * panel, not an illustration of one.
   */
  onOpenPanel: (panel: TourStep["panel"] | null) => void;
  /**
   * How it looks.
   *
   * `spotlight`, the Studio's own tour: everything but the target dimmed, and
   * the card holding focus.
   *
   * `ring`, the demo's: nothing dimmed, a ring around the target, and the
   * Studio usable underneath -- because the demo's steps ask the visitor to
   * DO things there, and a step that moves on when you click the page cannot
   * sit behind a sheet that catches the click. Focus stays where the visitor
   * is working; each step is announced instead.
   */
  look?: "spotlight" | "ring";
  /** What the Studio is doing, for steps with `moveOn`. */
  observed?: TourObserved;
  /** How "Do it for me" is done. */
  act?: TourActions;
  /** Outline a place on the page (a step's `page`), or nothing. */
  onHighlightPage?: (path: SourcePath | null) => void;
  /** A step was left, and how. See `TourRun.onStepEnd`. */
  onStepEnd?: (index: number, how: TourStepEnd) => void;
  /** The step shown changed: on every step, the first included. */
  onStepChange?: (index: number) => void;
  /** Written by the assistant: the card says so. See `TourRun.from`. */
  from?: "assistant";
  /** The step it opens at. See `TourRun.startAt`. */
  startAt?: number;
  /** An "End tour" button beside Back and Next. See `TourRun.endButton`. */
  endButton?: boolean;
  /**
   * Leave the tour for the conversation. Offered on a phone, where the
   * conversation is a pane of its own and the person cannot see it from here.
   */
  onBackToChat?: () => void;
  /**
   * Open whatever this step's target is inside -- a menu, a panel, a folder,
   * the page a field is on -- so it can be seen. Called as each step begins,
   * after `onOpenPanel`. See `tourReveal.ts`.
   */
  onReveal?: (step: TourStep) => void;
};

/**
 * The guided tour: a spotlight, a card, and Back/Next.
 *
 * Deliberately not a modal dialog from the design system. It has to sit ABOVE
 * the panels it opens (`z-overlay`, the one layer above `z-full`) while those
 * panels keep working underneath, and a dialog would both trap focus inside
 * itself and close the moment the tour opened a panel behind it.
 */
export function StudioTour({
  steps,
  onClose,
  onFinish,
  onOpenPanel,
  look = "spotlight",
  observed = NOT_OBSERVED,
  act = {},
  onHighlightPage,
  onStepEnd,
  onStepChange,
  from,
  startAt = 0,
  endButton = false,
  onBackToChat,
  onReveal,
}: StudioTourProps) {
  const ring = look === "ring";
  const [index, setIndex] = useState(() => Math.max(0, startAt));
  // Unique per mount: the Studio is one shadow root, and a duplicate id would
  // point another dialog's label at this card's heading.
  const titleId = useId();
  const bodyId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  /**
   * Never past the end, however the list got shorter.
   *
   * The steps are built from the project's destinations, and those arrive after
   * mount: while the navigation loads, `availableDestinations` offers all three
   * so the rail does not grow icons as data lands. A tour started in that
   * window can be on step 5 of 9 when the real project turns out to have 6 —
   * and an index past the end rendered NOTHING while the shell still believed
   * the tour was open, so there was no card, no X and no way out.
   *
   * Clamped rather than closed: losing your place is better than being thrown
   * out of something you are halfway through, and the last step is a real step.
   */
  const stepIndex = Math.min(index, Math.max(0, steps.length - 1));
  const [target, setTarget] = useState<Box | null>(null);
  const [placement, setPlacement] = useState<{
    top: number;
    left: number;
  } | null>(null);
  /**
   * The step whose target was scrolled into view, and the field it was about
   * then: another field is another target. See `revealTarget`.
   */
  const revealed = useRef<{ index: number; field?: SourcePath } | null>(null);
  /** On a phone, the edge the card is a sheet along. See `sheetSide`. */
  const [sheet, setSheet] = useState<"top" | "bottom" | null>(null);
  const [arrow, setArrow] = useState<CardArrow | null>(null);
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  /**
   * The assistant's guide of one step is a pointer -- "Publish is here" --
   * not a tour: no count of one, and "Got it" rather than "Done". Only the
   * assistant's: the demo's short tours are tours, and say so.
   */
  const single = from === "assistant" && steps.length === 1;
  useEffect(() => {
    onStepChange?.(stepIndex);
  }, [stepIndex, onStepChange]);

  // The panel this step wants, before anything is measured: the rail button it
  // spotlights does not move, but the panel opening is what the step is FOR.
  const panel = step?.panel;
  // When the step's panel changes, not on every step: a panel the person
  // opened while a step asked them to stays open for the next. One the tour
  // opened to show a target is closed by whoever opened it (`onReveal`).
  useEffect(() => {
    onOpenPanel(panel ?? null);
  }, [panel, onOpenPanel]);
  /*
   * Then what the target is inside, once per step -- and again when the
   * field it is about changes under it: the editing tour's steps follow the
   * preview, which can name the page's heading after the step about its field
   * has opened (`TourRun.liveSteps`). Declared after the
   * panel's effect, so a step that closes the last step's panels does that
   * first. Through refs, so a new callback or a new steps array is not a new
   * step.
   */
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  const stepRef = useRef(step);
  stepRef.current = step;
  const stepId = step?.id;
  const stepField = step?.field;
  useEffect(() => {
    const current = stepRef.current;
    if (current) onRevealRef.current?.(current);
  }, [stepIndex, stepId, stepField]);

  // The place on the page this step is about, outlined by the page itself;
  // cleared when the tour closes, so the outline does not outlive the card.
  const page = step?.page ?? null;
  useEffect(() => {
    onHighlightPage?.(page);
  }, [page, onHighlightPage]);
  useEffect(() => () => onHighlightPage?.(null), [onHighlightPage]);

  /*
   * How things were when this step began, which an edit or a language change
   * is measured against. Taken during render, on the render that shows the
   * step, so it is in place before the effect below first looks: taken in an
   * effect, the effect judging the step could run first and compare against
   * the previous step's start.
   */
  const startedAt = useRef<{ index: number; observed: TourObserved } | null>(
    null,
  );
  if (startedAt.current?.index !== stepIndex) {
    startedAt.current = { index: stepIndex, observed };
  }
  const moveOn = step?.moveOn;
  const done =
    moveOn !== undefined &&
    hasMovedOn(moveOn, observed, startedAt.current.observed);
  /*
   * Whether "Do it for me" was pressed during this step. What it does is
   * what the person would have, so the step moves on the same way either
   * way -- and the assistant asked to be told which it was.
   */
  const doneForThem = useRef<number | null>(null);
  const advance = (how: TourStepEnd) => {
    onStepEnd?.(stepIndex, how);
    if (!isLast) {
      setIndex(stepIndex + 1);
      return;
    }
    onFinish?.();
    onClose();
  };
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(
      () =>
        advanceRef.current(
          doneForThem.current === stepIndex ? "done-for-them" : "did-it",
        ),
      MOVE_ON_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [done, stepIndex]);
  const doItForMe = () => {
    if (!moveOn) return;
    doneForThem.current = stepIndex;
    switch (moveOn.type) {
      case "open":
        act.openPath?.(moveOn.path);
        return;
      case "edit":
        if (moveOn.write) {
          const { path, value, add } = moveOn.write;
          act.write?.(path, value, add === true);
        }
        return;
      case "newPage":
        act.addPage?.(moveOn.path);
        return;
      case "panel":
        onOpenPanel(moveOn.panel);
        return;
      case "locale":
        act.nextLocale?.();
        return;
    }
  };
  const offerDoItForMe =
    moveOn !== undefined && canDoItForMe(moveOn, act, true);

  /**
   * Measure after layout, not after paint: the card is positioned from its own
   * height, so measuring in `useEffect` would show it in the wrong place for
   * one frame and then move it.
   */
  useLayoutEffect(() => {
    const measure = () => {
      const root = rootRef.current;
      const card = cardRef.current;
      if (!root || !card) return;
      // Once per step, as soon as the target exists: the panel it is in
      // may not have mounted on the first measure.
      if (
        (revealed.current?.index !== stepIndex ||
          revealed.current.field !== step?.field) &&
        revealTarget(root, step?.target, step?.field)
      ) {
        revealed.current = { index: stepIndex, field: step?.field };
      }
      let box = measureTarget(root, step?.target, step?.field);
      let avoid = measureAvoid(root);
      /*
       * A step that opens a panel is ABOUT that panel. When the control it
       * points at cannot be seen -- on a phone the panel opens over it -- the
       * panel itself is what to show, and there is nothing left to keep
       * clear of.
       */
      if (!box && step?.panel && avoid) {
        box = avoid;
        avoid = null;
      }
      const rootRect = root.getBoundingClientRect();
      const size = { width: card.offsetWidth, height: card.offsetHeight };
      /*
       * On a phone the card is a sheet, in both looks: there is no room
       * BESIDE anything, and a card placed above or below its target
       * covered the panel the step had just opened to explain.
       */
      const side =
        rootRect.width < SHEET_BELOW
          ? sheetSide(box, { height: rootRect.height }, size.height)
          : null;
      const at = placeCard(
        box,
        { width: rootRect.width, height: rootRect.height },
        size,
        avoid,
      );
      // Only when something moved: this runs on a timer while the tour is
      // open, and a new object every time would render the tour every time.
      setTarget((current) => (sameBox(current, box) ? current : box));
      setSheet(side);
      setPlacement((current) =>
        current && current.top === at.top && current.left === at.left
          ? current
          : at,
      );
      // A sheet is not beside anything, so it points at nothing; the ring or
      // the spotlight does that.
      const nextArrow = side ? null : pointArrow(box, { ...at, ...size });
      setArrow((current) =>
        current?.side === nextArrow?.side &&
        current?.offset === nextArrow?.offset
          ? current
          : nextArrow,
      );
    };
    measure();
    /*
     * A panel sliding in, a phone rotating, the browser resizing: all of them
     * move what is being pointed at, or what has to be kept clear.
     *
     * And measured again, a few times a second, for as long as the step is
     * up. The panel a step opens is mounted by an effect of its own and then
     * slides in, the phone's panes slide sideways, a list loads under a
     * field: nothing announces any of it, and two passes at fixed times
     * (which is what this was) left the ring wherever the slide had got to.
     * A measure is a few lookups and nothing renders unless something moved.
     */
    const frames = [
      requestAnimationFrame(measure),
      window.setInterval(measure, REMEASURE_MS),
    ];
    window.addEventListener("resize", measure);
    /*
     * And any scroll inside the Studio: a ring around a field in a column that
     * scrolls is left behind otherwise. On the Studio's root, capturing --
     * scroll does not bubble, and it does not leave a shadow root, so a
     * listener on `window` never hears one from in here.
     */
    const scope = rootRef.current?.getRootNode();
    const scrolls =
      scope instanceof Document || scope instanceof ShadowRoot ? scope : null;
    scrolls?.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frames[0]);
      window.clearInterval(frames[1]);
      window.removeEventListener("resize", measure);
      scrolls?.removeEventListener("scroll", measure, true);
    };
  }, [stepIndex, step?.target, step?.field, step?.panel]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  /**
   * Focus moves into the card, and back out again when the tour closes.
   *
   * Without it the keyboard was left on whatever started the tour — a button
   * now underneath the overlay, and one that is sometimes unmounted by the step
   * that follows — so Next and the X were reachable only by tabbing blindly
   * through a shell the reader cannot see.
   *
   * On every step, not only on open: the card's heading is the step, so moving
   * focus is also what announces it. The card itself takes focus rather than a
   * button in it, so a screen reader reads the step before its controls.
   *
   * Not a focus TRAP. `aria-modal="false"` is the honest description of this
   * overlay — the panel behind it is the thing being explained, and it stays in
   * the accessibility tree — so tabbing out of the card is allowed to work.
   */
  useEffect(() => {
    // Captured BEFORE the effect below moves focus into the card — effects run
    // in declaration order, and declared the other way round this recorded the
    // card it had just been handed and "restored" focus to a removed element.
    //
    // The shadow root's active element, not the document's: the document sees
    // the Studio's host element and nothing inside it.
    // The ring takes no focus, so it has none to give back.
    if (ring) return;
    const scope = rootRef.current?.getRootNode();
    const previous =
      scope instanceof Document || scope instanceof ShadowRoot
        ? scope.activeElement
        : null;
    const root = rootRef.current;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
        return;
      }
      /*
       * What started the tour is sometimes gone by the time it ends: from Quick
       * actions, the welcome step closes that panel and unmounts the very
       * button that was pressed. Landing the keyboard on `<body>` after that
       * means tabbing back in from the top of the host page.
       *
       * Quick actions is the tour's permanent home and the control the last
       * step points at, so its button is where focus goes instead. Absent on a
       * phone, where the top bar does not carry it; there is nothing better to
       * offer there, and no harm in leaving it.
       */
      const scope = root?.getRootNode();
      const fallback =
        scope instanceof Document || scope instanceof ShadowRoot
          ? scope.querySelector('[data-val-tour="utility"]')
          : null;
      if (fallback instanceof HTMLElement) {
        fallback.focus();
      }
    };
  }, [ring]);
  useEffect(() => {
    if (ring) return;
    cardRef.current?.focus();
  }, [stepIndex, ring]);

  if (!step) return null;

  return (
    <div
      ref={rootRef}
      // What `isCovered` looks past: the tour is over everything on purpose.
      data-val-tour-layer=""
      // In the ring look the overlay lets every click through but the card's:
      // the visitor is being asked to do things in the Studio behind it.
      className={cn(
        "absolute inset-0 z-overlay",
        ring && "pointer-events-none",
      )}
    >
      {!ring && (
        /*
         * A transparent sheet over the whole shell, so a stray click lands on
         * the tour rather than on the editor underneath. It does NOT dismiss:
         * the dimmed half of the screen is the part someone is being asked to
         * look at, and losing your place in a tour by clicking at it is worse
         * than having to find the X. Escape and the X are the ways out.
         */
        <div className="absolute inset-0" aria-hidden />
      )}
      {ring ? (
        target && (
          /*
           * The ring: a 2px line just outside the target, following its
           * corners, with a soft halo -- and nothing dimmed. Its own layer
           * rather than an `outline` on the element, so a parent's
           * `overflow: hidden` cannot clip it. It glides from one target to the
           * next, and pulses once when it lands (keyed on the step, so the
           * pulse runs again for each); with reduced motion it jumps there and
           * does not pulse.
           */
          <div
            aria-hidden
            // Drawn only round a target the person can see (`seenBox`): what
            // the e2e suite's `tourReveal.spec.ts` waits for, step by step.
            data-val-tour-ring=""
            className="pointer-events-none absolute rounded-md transition-[top,left,width,height] duration-300 ease-out motion-reduce:transition-none"
            style={{
              top: target.top - 4,
              left: target.left - 4,
              width: target.width + 8,
              height: target.height + 8,
              outline: "2px solid var(--border-brand-secondary)",
              boxShadow: `0 0 0 6px ${HALO}`,
            }}
          >
            <div
              key={step.id}
              className="absolute inset-0 rounded-md motion-safe:animate-tour-arrive"
            />
          </div>
        )
      ) : (
        /*
         * The dimming and the spotlight are one element: a box the size of the
         * target with a shadow big enough to cover everything else. Two
         * elements — a scrim with a hole punched in it — cannot be done
         * without either a mask or four separate strips, and both drift out of
         * alignment the moment the target moves. With nothing to point at it
         * collapses to a plain scrim over everything.
         *
         * `pointer-events-none` because it is the sheet above that catches
         * clicks; a box shadow catches none of its own.
         */
        <div
          aria-hidden
          data-val-tour-dim={target ? "spotlight" : "all"}
          className={cn(
            "absolute pointer-events-none transition-[top,left,width,height] duration-200",
            target ? "rounded-md" : "inset-0 rounded-none",
          )}
          /*
           * With nothing to point at, the scrim is the element's own FILL.
           * It was the same shadow as the spotlight's, and the shadow of a box
           * as big as the shell falls entirely outside the shell: nothing was
           * dimmed at all, on any screen.
           *
           * With a target, the line around it is an OUTLINE, not Tailwind's
           * `ring-2`. A ring is a box-shadow, and the scrim is a box-shadow on
           * the same element: the inline one replaced the ring's, so the
           * spotlight never drew its line at all. On a dark Studio the only
           * sign of the target was a hole in a scrim over a near-black
           * screen, which is to say nothing. The halo is the ring look's.
           */
          style={
            target
              ? {
                  top: target.top - 4,
                  left: target.left - 4,
                  width: target.width + 8,
                  height: target.height + 8,
                  outline: "2px solid var(--border-brand-secondary)",
                  boxShadow: `0 0 0 6px ${HALO}, 0 0 0 9999px ${SCRIM}`,
                }
              : { background: SCRIM }
          }
        />
      )}
      {ring && (
        /*
         * What a screen reader hears of each step, since the ring does not move
         * focus to say it. Polite: the visitor is in the middle of something.
         */
        <p className="sr-only" aria-live="polite">
          {step.title}. {step.body}
        </p>
      )}
      {/*
       * The dialog is the CARD, not the sheet around it.
       *
       * It is what focus is moved to on every step, and naming it after the
       * STEP is the difference between a screen reader announcing "Studio tour"
       * nine times and announcing what this stop is about. `aria-modal` is
       * false because it is not one: the panel behind is the thing being
       * explained, and it stays in the accessibility tree.
       */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        // A stable hook for the screenshot script, which used to find this by
        // its accessible name — now the step's title, and so not a constant.
        data-val-tour-card=""
        data-val-tour-step={step.id}
        // Focusable only programmatically: it is a container, and a tab stop of
        // its own would put an extra empty stop before the buttons.
        tabIndex={-1}
        data-val-tour-sheet={sheet ?? undefined}
        style={
          sheet
            ? undefined
            : {
                width: step.code ? CARD_WIDTH_WITH_CODE : CARD_WIDTH,
                maxWidth: "calc(100% - 24px)",
                // Off screen until it has been measured, so the first frame of
                // a step is never the card in the top left corner.
                ...(placement ?? { top: -9999, left: 0 }),
              }
        }
        className={cn(
          "absolute rounded-lg border border-border-float bg-bg-float p-3.5 shadow-lg focus-visible:outline-none",
          ring &&
            "pointer-events-auto transition-[top,left] duration-300 ease-out motion-reduce:transition-none",
          // Along the bottom, above the bars there, or under the top bar when
          // the bottom would cover the target: the full width less a margin.
          sheet && "left-3 right-3",
          sheet === "bottom" && CLEAR_OF_BOTTOM_BARS,
          sheet === "top" && "top-14",
        )}
      >
        {arrow && (
          <div
            aria-hidden
            data-val-tour-arrow={arrow.side}
            className={cn(
              "pointer-events-none absolute h-[10px] w-[10px] rotate-45 border-border-float bg-bg-float",
              ARROW_EDGE[arrow.side],
            )}
            style={
              arrow.side === "top" || arrow.side === "bottom"
                ? { left: arrow.offset - 5 }
                : { top: arrow.offset - 5 }
            }
          />
        )}
        {from === "assistant" && (
          /*
           * Whose words these are. The Studio's own tour speaks for the
           * Studio; this one was written a moment ago by the assistant, for
           * this person, and should not be mistaken for the product's.
           */
          <div className="mb-2 flex items-center gap-1.5 text-[0.625rem] font-semibold uppercase tracking-wider text-border-brand-secondary">
            <Sparkles size={11} className="shrink-0" />
            <span>From the assistant</span>
            {onBackToChat && (
              <button
                type="button"
                onClick={onBackToChat}
                className="ml-auto rounded px-1.5 py-0.5 text-[0.6875rem] font-medium normal-case tracking-normal text-fg-secondary underline underline-offset-2 hover:bg-bg-float-raised hover:text-fg-primary"
              >
                Back to chat
              </button>
            )}
          </div>
        )}
        <div className="flex items-start gap-2">
          {/*
           * The same green as the spotlight ring, which is the tour's colour.
           * NOT `text-fg-brand-secondary`: that token is the foreground FOR a
           * filled `bg-bg-brand-secondary` surface — in dark mode it is
           * near-black — and on an unfilled card it disappeared.
           */}
          <Compass
            size={15}
            className="mt-0.5 shrink-0 text-border-brand-secondary"
          />
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="text-[0.8125rem] font-semibold tracking-tight"
            >
              {step.title}
            </h2>
            <p
              id={bodyId}
              className="mt-1.5 text-xs leading-relaxed text-fg-secondary"
            >
              {step.body}
            </p>
            {step.code && (
              /*
               * Under the words rather than beside the field: what a
               * developer is shown is the one line that made the field, and
               * the card is already next to it. Scrolls sideways rather than
               * wrapping -- a wrapped line of code reads as two.
               */
              <figure className="mt-2.5 overflow-hidden rounded-md border border-border-float bg-bg-secondary">
                <figcaption className="truncate border-b border-border-float px-2 py-1 font-mono text-[0.625rem] text-fg-secondary-alt">
                  {step.code.file}
                </figcaption>
                <pre className="overflow-x-auto px-2 py-1.5 font-mono text-[0.6875rem] leading-relaxed text-fg-primary">
                  <code>{step.code.text}</code>
                </pre>
              </figure>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the tour"
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
          >
            <X size={14} />
          </button>
        </div>
        <div className="mt-3.5 flex items-center gap-2">
          {!single && (
            <span className="text-[0.6875rem] tabular-nums text-fg-secondary-alt">
              {stepIndex + 1} / {steps.length}
            </span>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {moveOn ? (
              /*
               * A step that moves on when it has been done has no Next: doing
               * it is the way on. Skip is there for anyone who would rather
               * not, and Do it for me for anyone who would rather watch --
               * offered only where it can be done, because a button that does
               * nothing is worse than none.
               */
              <>
                <button
                  type="button"
                  onClick={() => advance("skipped")}
                  className="inline-flex h-7 items-center rounded-md px-2 text-xs text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
                >
                  Skip
                </button>
                {offerDoItForMe && (
                  <button
                    type="button"
                    onClick={doItForMe}
                    disabled={done}
                    className="inline-flex h-7 items-center rounded-md border border-border-brand-primary bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover disabled:opacity-60"
                  >
                    Do it for me
                  </button>
                )}
              </>
            ) : (
              <>
                {endButton && !isLast && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-7 items-center rounded-md px-2 text-xs text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
                  >
                    End tour
                  </button>
                )}
                {stepIndex > 0 && (
                  <button
                    type="button"
                    onClick={() => setIndex(stepIndex - 1)}
                    className="inline-flex h-7 items-center rounded-md border border-border-float px-2.5 text-xs text-fg-secondary hover:bg-bg-float-raised hover:text-fg-primary"
                  >
                    Back
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => advance("read")}
                  className="inline-flex h-7 items-center rounded-md border border-border-brand-primary bg-bg-brand-primary px-2.5 text-xs font-medium text-fg-brand-primary hover:bg-bg-brand-primary-hover"
                >
                  {single ? "Got it" : isLast ? "Done" : "Next"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The "Take a tour" button.
 *
 * It lives in exactly two places: the empty editor — the first thing anybody
 * sees, at `/val/~` — and Quick actions. Deliberately NOT in the top bar: that
 * row is the controls for shipping a change, and a permanent onboarding button
 * among Review, Preview and Publish is clutter for everyone who has already
 * read it once.
 *
 * Glowing rather than popping up. A tour that opens itself is the single most
 * annoying thing an editor can be given on their second visit, and the feedback
 * that produced this asked for help finding things — not for a dialog to
 * dismiss. So the offer is a button that catches the eye and can be completely
 * ignored, and it stops glowing for good once the tour has been taken.
 *
 * The halo is behind `motion-safe:`, so a browser that has been told to reduce
 * motion gets a still button in brand colours.
 */
export function TourLauncher({
  onStart,
  className,
  /** Just the icon, for the bars where a word does not fit. */
  compact,
  /** Whether this is still an offer. Quiet, but present, once it is not. */
  glow = true,
}: {
  onStart: () => void;
  className?: string;
  compact?: boolean;
  glow?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onStart}
      aria-label="Take a tour of the Studio"
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border text-xs font-medium hover:bg-bg-float-raised",
        // The label is `fg-primary`, not `fg-brand-secondary`: that token is the
        // foreground for a FILLED brand surface and is near-black in dark mode,
        // so on an outlined button it was unreadable. The green is the border
        // and the glow, which is where it does the work.
        glow
          ? "border-border-brand-secondary text-fg-primary motion-safe:animate-tour-glow"
          : "border-border-float text-fg-secondary hover:text-fg-primary",
        compact ? "w-8 justify-center" : "px-2.5",
        className,
      )}
    >
      <Compass size={14} className="shrink-0" />
      {!compact && <span>Take a tour</span>}
    </button>
  );
}
