"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";

/** A rectangle in the viewport: what `getBoundingClientRect` gives. */
export type ItemRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

/**
 * How far in from an item's edge its outline can be grabbed to drag it. Wider
 * than the 2px outline that is drawn, so it can be hit, and narrow enough to
 * leave what the component has near its edge clickable.
 */
const BORDER_GRAB = 8;

/** Marks the strips along an item's outline that start a drag. */
const VAL_COMPONENT_BORDER_ATTRIBUTE = "data-val-component-border";

/**
 * The four strips along the inside of an item's outline. A side shorter than
 * twice the grab width is all strip, which is still only the item itself.
 */
export function borderStrips(
  rect: ItemRect,
): { edge: "top" | "right" | "bottom" | "left"; style: CSSProperties }[] {
  const grabX = Math.min(BORDER_GRAB, rect.width / 2);
  const grabY = Math.min(BORDER_GRAB, rect.height / 2);
  return [
    {
      edge: "top",
      style: {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: grabY,
      },
    },
    {
      edge: "bottom",
      style: {
        top: rect.top + rect.height - grabY,
        left: rect.left,
        width: rect.width,
        height: grabY,
      },
    },
    {
      edge: "left",
      style: {
        top: rect.top + grabY,
        left: rect.left,
        width: grabX,
        height: Math.max(rect.height - 2 * grabY, 0),
      },
    },
    {
      edge: "right",
      style: {
        top: rect.top + grabY,
        left: rect.left + rect.width - grabX,
        width: grabX,
        height: Math.max(rect.height - 2 * grabY, 0),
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

/** What removing looks like: the button, and the item that would go. */
const DANGER = "#dc2626";
const DANGER_HOVER = "#b91c1c";
/** Readable as an icon on the toolbar, which {@link DANGER} is not. */
const DANGER_ICON = "#fca5a5";
const DANGER_ICON_BACKGROUND = "rgba(248, 113, 113, 0.18)";

/**
 * How far from the window's left edge the toolbar's right edge must stay for
 * all of it to be in the window: a little more than its own width, with the
 * buttons in it and with the question.
 */
const TOOLBAR_ROOM = 208;
const CONFIRM_ROOM = 272;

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
  /** The item's place in its list, and how many there are. */
  index: number;
  count: number;
  /** The list runs across: see `isHorizontal`. */
  horizontal: boolean;
  /** The Studio's selection colour, as a CSS value. */
  color: string;
  onStartDrag: (event: ReactPointerEvent<HTMLElement>) => void;
  onInsert: (index: number) => void;
  onMove: (to: number) => void;
  onOpen: () => void;
  onOpenComponent: () => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const removeRef = useRef<HTMLButtonElement>(null);
  // The question takes the place of the button that asked it, and with it the
  // focus: on Cancel while it is asked, and back on the button after. Without
  // this the keyboard would be on nothing, twice.
  const asked = useRef(false);
  useEffect(() => {
    if (!confirming && asked.current) {
      removeRef.current?.focus({ preventScroll: true });
    }
    asked.current = confirming;
  }, [confirming]);
  // Escape is an answer to the question wherever the focus is. Heard on the
  // way down and kept, or the Studio would take it as its own: Escape on the
  // page is also what turns Select off.
  useEffect(() => {
    if (!confirming) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setConfirming(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [confirming]);

  return (
    <>
      <div
        style={{
          position: "absolute",
          ...rect,
          boxSizing: "border-box",
          border: `2px solid ${confirming ? DANGER : color}`,
          // What the question is about, marked where it is
          background: confirming ? "rgba(220, 38, 38, 0.08)" : "transparent",
          pointerEvents: "none",
        }}
      />
      {/* While the question is asked, answering it is all there is to do. */}
      {!confirming && (
        <>
          {/* The outline is a handle too: a strip along each edge, inside the
              item, that starts the same drag as the toolbar's grip. Before the
              add buttons and the toolbar, so those stay on top of it. */}
          {borderStrips(rect).map((strip) => (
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
          <AddButton
            title="Add a section before this one"
            color={color}
            style={
              horizontal
                ? { top: rect.top + rect.height / 2 - 12, left: rect.left - 12 }
                : { top: rect.top - 12, left: rect.left + rect.width / 2 - 12 }
            }
            onClick={() => onInsert(index)}
          />
          <AddButton
            title="Add a section after this one"
            color={color}
            style={
              horizontal
                ? {
                    top: rect.top + rect.height / 2 - 12,
                    left: rect.left + rect.width - 12,
                  }
                : {
                    top: rect.top + rect.height - 12,
                    left: rect.left + rect.width / 2 - 12,
                  }
            }
            onClick={() => onInsert(index + 1)}
          />
        </>
      )}
      <div
        data-val-component-toolbar=""
        role="group"
        aria-label={confirming ? "Remove this section?" : "Section controls"}
        style={{
          position: "absolute",
          boxSizing: "border-box",
          height: TOOLBAR_HEIGHT,
          // On top of the item's corner rather than in it, so a small
          // component is not covered by its own controls - and touching
          // it, so the pointer reaches them without crossing anything
          // else. Never off the top of the window: a section that starts
          // above it keeps its controls in reach, inside its corner.
          top: Math.max(rect.top - TOOLBAR_HEIGHT, 8),
          left: Math.max(
            rect.left + rect.width,
            confirming ? CONFIRM_ROOM : TOOLBAR_ROOM,
          ),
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
        {confirming ? (
          <ConfirmRemove
            onCancel={() => setConfirming(false)}
            onRemove={onRemove}
          />
        ) : (
          <>
            <ToolbarButton
              title="Drag to move"
              style={{ cursor: "grab", touchAction: "none" }}
              onPointerDown={onStartDrag}
            >
              <Icon name="grip" />
            </ToolbarButton>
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
            <ToolbarButton title="Edit the content" onClick={onOpen}>
              <Icon name="pencil" />
            </ToolbarButton>
            <ToolbarButton title="Open in Components" onClick={onOpenComponent}>
              <Icon name="blocks" />
            </ToolbarButton>
            <Divider />
            <ToolbarButton
              ref={removeRef}
              title="Remove this section"
              hoverStyle={{
                background: DANGER_ICON_BACKGROUND,
                color: DANGER_ICON,
              }}
              onClick={() => setConfirming(true)}
            >
              <Icon name="trash" />
            </ToolbarButton>
          </>
        )}
      </div>
    </>
  );
}

/** Asks before a section is removed, where the toolbar was. */
function ConfirmRemove({
  onCancel,
  onRemove,
}: {
  onCancel: () => void;
  onRemove: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The answer that loses nothing, for an Enter pressed once too often
    cancelRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <span style={{ padding: "0 8px" }}>Remove section?</span>
      <ToolbarButton
        ref={cancelRef}
        style={{
          padding: "0 9px",
          marginRight: 2,
          background: "rgba(255, 255, 255, 0.1)",
        }}
        hoverStyle={{ background: "rgba(255, 255, 255, 0.2)" }}
        onClick={onCancel}
      >
        Cancel
      </ToolbarButton>
      <ToolbarButton
        label="Remove this section"
        style={{ padding: "0 9px", background: DANGER, color: "#ffffff" }}
        hoverStyle={{ background: DANGER_HOVER }}
        onClick={(event) => {
          // This is where the bin was, so the second half of a double click
          // on it lands here. That is not an answer to a question nobody has
          // had time to read.
          if (event.detail > 1) return;
          onRemove();
        }}
      >
        Remove
      </ToolbarButton>
    </>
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
