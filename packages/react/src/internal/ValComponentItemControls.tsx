"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

/** A rectangle in the viewport: what `getBoundingClientRect` gives. */
export type ItemRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

/** How wide the outline around an item is. */
const OUTLINE_WIDTH = 2;

/**
 * The room between an item and its outline. The boxes around the fields in it
 * are drawn OUTSIDE the fields - up to 3px, when one is hovered or is the one
 * the Studio is on (`ValCanvasBridge`) - so a field that fills its component
 * reaches this far past the component's edge, and the outline goes around
 * that rather than through it.
 */
const OUTLINE_GAP = 3;

/** The sides of the window, in the same coordinates as the items. */
export type Bounds = {
  top: number;
  left: number;
  right: number;
  bottom: number;
};

/**
 * The box of an item's outline, its outer edge: around the item and the boxes
 * of the fields in it.
 *
 * A side that would be drawn outside the window is pulled back to the
 * window's edge, or a section as wide as the page would have no sides. Never
 * further in than the item's own edge: a section that is scrolled partly out
 * of view does not end where the window does.
 */
export function outlineRect(rect: ItemRect, bounds: Bounds): ItemRect {
  const grow = OUTLINE_GAP + OUTLINE_WIDTH;
  const right = rect.left + rect.width;
  const bottom = rect.top + rect.height;
  const outer = {
    top: Math.max(rect.top - grow, Math.min(rect.top, bounds.top)),
    left: Math.max(rect.left - grow, Math.min(rect.left, bounds.left)),
    right: Math.min(right + grow, Math.max(right, bounds.right)),
    bottom: Math.min(bottom + grow, Math.max(bottom, bounds.bottom)),
  };
  return {
    top: outer.top,
    left: outer.left,
    width: outer.right - outer.left,
    height: outer.bottom - outer.top,
  };
}

/**
 * How far in from an item's edge its outline can be grabbed to drag it. Wider
 * than the outline that is drawn, so it can be hit, and narrow enough to
 * leave what the component has near its edge clickable.
 */
const BORDER_GRAB = 8;

/** Marks the strips along an item's outline that start a drag. */
const VAL_COMPONENT_BORDER_ATTRIBUTE = "data-val-component-border";

/**
 * The four strips along an item's outline: from the outline's outer edge
 * (`outline`, see {@link outlineRect}) to {@link BORDER_GRAB} inside the item,
 * with no gap between them for the pointer to fall through. A side shorter
 * than twice the grab width is all strip.
 */
export function borderStrips(
  rect: ItemRect,
  outline: ItemRect,
): { edge: "top" | "right" | "bottom" | "left"; style: CSSProperties }[] {
  const grabX = Math.min(BORDER_GRAB, rect.width / 2);
  const grabY = Math.min(BORDER_GRAB, rect.height / 2);
  const right = outline.left + outline.width;
  const bottom = outline.top + outline.height;
  // What is left in the middle, inside all four strips
  const inner = {
    top: rect.top + grabY,
    left: rect.left + grabX,
    right: rect.left + rect.width - grabX,
    bottom: rect.top + rect.height - grabY,
  };
  const innerHeight = inner.bottom - inner.top;
  return [
    {
      edge: "top",
      style: {
        top: outline.top,
        left: outline.left,
        width: outline.width,
        height: inner.top - outline.top,
      },
    },
    {
      edge: "bottom",
      style: {
        top: inner.bottom,
        left: outline.left,
        width: outline.width,
        height: bottom - inner.bottom,
      },
    },
    {
      edge: "left",
      style: {
        top: inner.top,
        left: outline.left,
        width: inner.left - outline.left,
        height: innerHeight,
      },
    },
    {
      edge: "right",
      style: {
        top: inner.top,
        left: inner.right,
        width: right - inner.right,
        height: innerHeight,
      },
    },
  ];
}

export const CONTROL_FONT =
  '500 13px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * The toolbar's own colours. It is drawn on the customer's page, whose
 * colours are anyone's guess, so it is dark on all of them, with a hairline
 * around it that is what sets it apart from a page that is dark as well.
 */
const TOOLBAR_BACKGROUND = "#18181b";
const TOOLBAR_TEXT = "#fafafa";
const TOOLBAR_HAIRLINE = "rgba(255, 255, 255, 0.14)";
const BUTTON_HOVER = "rgba(255, 255, 255, 0.14)";

/** What removing looks like. */
const DANGER = "#dc2626";
const DANGER_HOVER = "#b91c1c";
/** Readable as an icon on the toolbar, which {@link DANGER} is not. */
const DANGER_ICON = "#fca5a5";
const DANGER_ICON_BACKGROUND = "rgba(248, 113, 113, 0.18)";
/** The bin, pointed at or with its question open. */
const BIN_ACTIVE: CSSProperties = {
  background: DANGER_ICON_BACKGROUND,
  color: DANGER_ICON,
};

/**
 * How far from the window's left edge the toolbar's right edge must stay for
 * all of it to be in the window: a little more than its own width. The
 * question under it is narrower.
 */
const TOOLBAR_ROOM = 208;

/** The toolbar's height: its buttons, and the padding around them. */
const TOOLBAR_HEIGHT = 32;

/**
 * What is drawn over the one item the pointer is on: its outline, the
 * buttons that add one on either side of it, and its toolbar.
 *
 * Only how it looks and what is asked for: where the item is and what
 * happens next are `ListControls`' (`ValComponentEditorChrome.tsx`), so this
 * can be shown on its own - in Storybook - without a canvas around it. Every
 * style is inline, since it is drawn in the customer's page, which has none
 * of the Studio's CSS.
 */
export function ItemControls({
  rect,
  bounds,
  index,
  count,
  horizontal,
  color,
  onStartDrag,
  onInsert,
  onMove,
  onOpen,
  onOpenComponent,
  onRemove,
}: {
  rect: ItemRect;
  /** The window, which the outline is kept inside. */
  bounds: Bounds;
  /** The item's place in its list, and how many there are. */
  index: number;
  count: number;
  /** The list runs across: see `isHorizontal`. */
  horizontal: boolean;
  /** The Studio's selection colour, as a CSS value. */
  color: string;
  /** Absent, as `onMove` is, when this person may not reorder the list. */
  onStartDrag?: (event: ReactPointerEvent<HTMLElement>) => void;
  /** Absent when the list takes no more items from this person. */
  onInsert?: (index: number) => void;
  onMove?: (to: number) => void;
  onOpen: () => void;
  onOpenComponent: () => void;
  /** Absent when this person may not remove an item from the list. */
  onRemove?: () => void;
}) {
  const outline = outlineRect(rect, bounds);
  const [confirming, setConfirming] = useState(false);
  const binRef = useRef<HTMLButtonElement>(null);
  const cancel = () => {
    setConfirming(false);
    // The focus was in the question, which is gone
    binRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div
        data-val-component-outline=""
        style={{
          position: "absolute",
          ...outline,
          boxSizing: "border-box",
          border: `${OUTLINE_WIDTH}px solid ${color}`,
          pointerEvents: "none",
        }}
      />
      {/* The outline is a handle too: a strip along each edge, that
              starts the same drag as the toolbar's grip. Before the
              add buttons and the toolbar, so those stay on top of it. */}
      {onStartDrag &&
        borderStrips(rect, outline).map((strip) => (
          <div
            key={strip.edge}
            {...{ [VAL_COMPONENT_BORDER_ATTRIBUTE]: strip.edge }}
            onPointerDown={onStartDrag}
            style={{
              position: "absolute",
              ...strip.style,
              cursor: "grab",
              touchAction: "none",
            }}
          />
        ))}
      {onInsert && (
        <>
          <AddButton
            title="Add a section before this one"
            color={color}
            style={
              horizontal
                ? {
                    top: outline.top + outline.height / 2 - 12,
                    left: outline.left - 12,
                  }
                : {
                    top: outline.top - 12,
                    left: outline.left + outline.width / 2 - 12,
                  }
            }
            onClick={() => onInsert(index)}
          />
          <AddButton
            title="Add a section after this one"
            color={color}
            style={
              horizontal
                ? {
                    top: outline.top + outline.height / 2 - 12,
                    left: outline.left + outline.width - 12,
                  }
                : {
                    top: outline.top + outline.height - 12,
                    left: outline.left + outline.width / 2 - 12,
                  }
            }
            onClick={() => onInsert(index + 1)}
          />
        </>
      )}
      <div
        data-val-component-toolbar=""
        role="group"
        aria-label="Section controls"
        style={{
          position: "absolute",
          boxSizing: "border-box",
          height: TOOLBAR_HEIGHT,
          // On top of the item's corner rather than in it, so a small
          // component is not covered by its own controls - and touching
          // it, so the pointer reaches them without crossing anything
          // else. Never off the top of the window: a section that starts
          // above it keeps its controls in reach, inside its corner.
          top: Math.max(outline.top - TOOLBAR_HEIGHT, 8),
          left: Math.max(outline.left + outline.width, TOOLBAR_ROOM),
          transform: "translateX(-100%)",
          display: "flex",
          alignItems: "center",
          gap: 2,
          padding: 3,
          borderRadius: 8,
          background: TOOLBAR_BACKGROUND,
          color: TOOLBAR_TEXT,
          boxShadow: `0 0 0 1px ${TOOLBAR_HAIRLINE}, 0 4px 14px rgba(0, 0, 0, 0.28)`,
          font: CONTROL_FONT,
          whiteSpace: "nowrap",
        }}
      >
        {onStartDrag && (
          <ToolbarButton
            title="Drag to move"
            style={{ cursor: "grab", touchAction: "none" }}
            onPointerDown={onStartDrag}
          >
            <Icon name="grip" />
          </ToolbarButton>
        )}
        {onMove && (
          <>
            <ToolbarButton
              title="Move up"
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
            >
              <Icon name={horizontal ? "left" : "up"} />
            </ToolbarButton>
            <ToolbarButton
              title="Move down"
              disabled={index === count - 1}
              onClick={() => onMove(index + 1)}
            >
              <Icon name={horizontal ? "right" : "down"} />
            </ToolbarButton>
            <Divider />
          </>
        )}
        <ToolbarButton title="Edit the content" onClick={onOpen}>
          <Icon name="pencil" />
        </ToolbarButton>
        <ToolbarButton title="Open in Components" onClick={onOpenComponent}>
          <Icon name="blocks" />
        </ToolbarButton>
        {onRemove && (
          <>
            <Divider />
            <ToolbarButton
              ref={binRef}
              // Pressed again it takes the question back, and says so
              title={confirming ? "Keep this section" : "Remove this section"}
              style={confirming ? BIN_ACTIVE : undefined}
              hoverStyle={BIN_ACTIVE}
              onClick={(event) => {
                // The second half of a double click would close what the
                // first half opened
                if (event.detail > 1) return;
                if (confirming) cancel();
                else setConfirming(true);
              }}
            >
              <Icon name="trash" />
            </ToolbarButton>
            {confirming && (
              <ConfirmRemove
                binRef={binRef}
                onCancel={cancel}
                onDismiss={() => setConfirming(false)}
                onRemove={onRemove}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}

/** Between the toolbar and the question under it. */
const CONFIRM_GAP = 6;
const CONFIRM_FADE_MS = 120;

/**
 * Asks before a section is removed, in a box under the bin. The toolbar stays
 * as it was: nothing that was under the pointer has become something else.
 */
function ConfirmRemove({
  binRef,
  onCancel,
  onDismiss,
  onRemove,
}: {
  binRef: RefObject<HTMLButtonElement | null>;
  /** Answered no: the focus goes back to where it came from. */
  onCancel: () => void;
  /** Clicked somewhere else, which is where the focus belongs now. */
  onDismiss: () => void;
  onRemove: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  // Under the toolbar, unless that is below the window and there is room over
  // it. Asked again on every render, which is what a scroll or a resize that
  // moves the toolbar is here; and of the toolbar rather than of the box, or
  // the answer would depend on the one before it.
  const [above, setAbove] = useState(false);
  useLayoutEffect(() => {
    const height = ref.current?.offsetHeight;
    const toolbar = ref.current?.parentElement?.getBoundingClientRect();
    if (height === undefined || toolbar === undefined) return;
    setAbove(
      toolbar.bottom + height > window.innerHeight && toolbar.top >= height,
    );
  });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    // The answer that loses nothing, for an Enter pressed once too often
    cancelRef.current?.focus({ preventScroll: true });
    // Not every environment has it (jsdom); the box is simply there then
    if (typeof element.animate !== "function") return;
    const fade = element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: CONFIRM_FADE_MS,
      easing: "ease-out",
    });
    return () => fade.cancel();
  }, []);
  useEffect(() => {
    // Escape is an answer wherever the focus is. Heard on the way down and
    // kept, or the Studio would take it as its own: Escape on the page is
    // also what turns Select off.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      // The bin closes it itself, when it is clicked
      if (ref.current?.contains(target) || binRef.current?.contains(target)) {
        return;
      }
      onDismiss();
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [binRef, onCancel, onDismiss]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Remove this section?"
      style={{
        position: "absolute",
        right: 0,
        // The gap is part of the box, so the pointer crosses from the bin to
        // the answers without being over another section on the way, which
        // would take the controls there.
        ...(above
          ? { bottom: "100%", paddingBottom: CONFIRM_GAP }
          : { top: "100%", paddingTop: CONFIRM_GAP }),
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 12,
          borderRadius: 10,
          background: TOOLBAR_BACKGROUND,
          boxShadow: `0 0 0 1px ${TOOLBAR_HAIRLINE}, 0 8px 24px rgba(0, 0, 0, 0.3)`,
        }}
      >
        <span>Remove this section?</span>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
          <ToolbarButton
            ref={cancelRef}
            style={{
              padding: "0 11px",
              background: "rgba(255, 255, 255, 0.1)",
            }}
            hoverStyle={{ background: "rgba(255, 255, 255, 0.2)" }}
            onClick={onCancel}
          >
            Cancel
          </ToolbarButton>
          <ToolbarButton
            label="Remove this section"
            style={{ padding: "0 11px", background: DANGER, color: "#ffffff" }}
            hoverStyle={{ background: DANGER_HOVER }}
            onClick={onRemove}
          >
            Remove
          </ToolbarButton>
        </div>
      </div>
    </div>
  );
}

function Divider() {
  return (
    <div
      aria-hidden="true"
      style={{
        width: 1,
        height: 16,
        margin: "0 3px",
        background: TOOLBAR_HAIRLINE,
      }}
    />
  );
}

/**
 * Whether a button is pointed at, and whether it has the keyboard's focus.
 * Kept in React because an inline style cannot say `:hover`, and a stylesheet
 * in the customer's page is what these controls do without.
 */
function useButtonState() {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  return {
    hovered,
    focused,
    handlers: {
      onPointerEnter: () => setHovered(true),
      onPointerLeave: () => setHovered(false),
      onFocus: (event: ReactFocusEvent<HTMLButtonElement>) =>
        setFocused(event.currentTarget.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    },
  };
}

function ToolbarButton({
  ref,
  title,
  label = title,
  disabled = false,
  style,
  hoverStyle = { background: BUTTON_HOVER },
  onClick,
  onPointerDown,
  children,
}: {
  ref?: Ref<HTMLButtonElement>;
  /** The tooltip, for a button that is only an icon. */
  title?: string;
  /** What it is called, when neither its tooltip nor its text says it. */
  label?: string;
  disabled?: boolean;
  style?: CSSProperties;
  hoverStyle?: CSSProperties;
  onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  const { hovered, focused, handlers } = useButtonState();
  return (
    <button
      ref={ref}
      type="button"
      title={title}
      aria-label={label}
      {...handlers}
      disabled={disabled}
      onClick={onClick}
      onPointerDown={onPointerDown}
      style={{
        all: "unset",
        boxSizing: "border-box",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minWidth: 26,
        height: 26,
        borderRadius: 5,
        transition: "background-color 120ms, color 120ms",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.35 : 1,
        ...style,
        ...(hovered && !disabled ? hoverStyle : {}),
        ...(focused
          ? { outline: `2px solid ${TOOLBAR_TEXT}`, outlineOffset: -2 }
          : {}),
      }}
    >
      {children}
    </button>
  );
}

function AddButton({
  title,
  color,
  style,
  onClick,
}: {
  title: string;
  color: string;
  style: CSSProperties;
  onClick: () => void;
}) {
  const { hovered, focused, handlers } = useButtonState();
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      {...handlers}
      data-val-component-add=""
      onClick={onClick}
      style={{
        all: "unset",
        boxSizing: "border-box",
        position: "absolute",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 24,
        height: 24,
        borderRadius: 12,
        background: color,
        color: "#ffffff",
        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.25)",
        cursor: "pointer",
        transition: "transform 120ms",
        ...(hovered ? { transform: "scale(1.12)" } : {}),
        ...(focused
          ? { outline: `2px solid ${TOOLBAR_BACKGROUND}`, outlineOffset: 2 }
          : {}),
        ...style,
      }}
    >
      <Icon name="plus" />
    </button>
  );
}

type IconName =
  | "grip"
  | "up"
  | "down"
  | "left"
  | "right"
  | "pencil"
  | "trash"
  | "plus"
  | "blocks";

/**
 * A function, and not a table of elements: a table is built when this file
 * is imported, and this file is imported wherever `val.config.ts` is - the
 * CLI and the language server included, which evaluate it with no React to
 * build an element with. Nothing here may run before a component renders.
 */
function iconPaths(name: IconName): ReactNode {
  switch (name) {
    case "grip":
      return (
        <>
          <circle cx="9" cy="6" r="1" />
          <circle cx="9" cy="12" r="1" />
          <circle cx="9" cy="18" r="1" />
          <circle cx="15" cy="6" r="1" />
          <circle cx="15" cy="12" r="1" />
          <circle cx="15" cy="18" r="1" />
        </>
      );
    case "up":
      return <path d="M12 19V5M5 12l7-7 7 7" />;
    case "down":
      return <path d="M12 5v14M19 12l-7 7-7-7" />;
    case "left":
      return <path d="M19 12H5M12 19l-7-7 7-7" />;
    case "right":
      return <path d="M5 12h14M12 5l7 7-7 7" />;
    case "pencil":
      return (
        <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5ZM15 5l4 4" />
      );
    case "trash":
      return (
        <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" />
      );
    case "plus":
      return <path d="M5 12h14M12 5v14" />;
    case "blocks":
      return (
        <>
          <rect width="7" height="7" x="14" y="3" rx="1" />
          <path d="M10 21V8a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H3" />
        </>
      );
  }
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths(name)}
    </svg>
  );
}
