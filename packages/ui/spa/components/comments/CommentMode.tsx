import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SourcePath } from "@valbuild/core";
import { X } from "lucide-react";
import { useValPortal } from "../ValPortalProvider";
import { useValSystem } from "../../stores/react/SystemContext";
import { useAssistantPage } from "../shell/canvas/AssistantPage";
import { Button } from "../designSystem/button";
import {
  clipExcerpt,
  commentTargetName,
  MAX_COMMENTS,
  MAX_TARGETS,
  type CommentTarget,
} from "./assistantComments";
import {
  useCommentDrafts,
  useCommentModeOn,
  useComments,
} from "./CommentsContext";
import { COMMENT_VIOLET } from "./CommentPin";
import { commentBarBottom } from "../shell/workspace/phoneTrack";
import { useVisualViewport } from "../shell/useVisualViewport";

/**
 * Comment mode, mounted once by the shell. Nothing that can take a comment
 * reads whether the mode is on; this does it all:
 *
 * - the hover outline is a style rule, there only while the mode is on, so
 *   no component renders for it;
 * - one listener on the window, in the capture phase, catches a press on
 *   anything marked with `commentTargetAttributes` before its own handlers
 *   do, and opens the comment box instead. Alt lets it through, so the
 *   thing acts as it normally does; Shift adds it to the comment being
 *   written, so one comment covers several things;
 * - Esc closes the box, or ends the mode, before anything else hears it.
 */
export function CommentMode({
  phone = false,
  phoneFullScreen = false,
  onOpenAssistant,
}: {
  phone?: boolean;
  /** The phone's pane bar is smaller in full screen, so the bar sits lower. */
  phoneFullScreen?: boolean;
  /**
   * Bring the assistant to the front. On a phone the bar's Send asks the
   * assistant to send and goes there, since the composer is on another
   * pane.
   */
  onOpenAssistant?: () => void;
}) {
  const comments = useComments();
  const on = useCommentModeOn();
  const portal = useValPortal();
  const assistantPage = useAssistantPage();
  /*
   * The comment being written. Here rather than in the mode, so a
   * long-press can turn the mode on with its box already open.
   */
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    if (!on) setDraft(null);
  }, [on]);
  if (comments === null || portal === null) return null;
  if (!on) {
    return phone ? (
      <LongPressToComment
        onLongPress={(target, element) => {
          // One way of pointing at a time: this one, now.
          assistantPage?.setSelecting(false);
          comments.mode.set(true);
          setDraft({
            targets: [{ target, element }],
            anchor: element.getBoundingClientRect(),
            text: "",
            picking: false,
          });
        }}
      />
    ) : null;
  }
  return createPortal(
    <CommentModeOn
      phone={phone}
      phoneFullScreen={phoneFullScreen}
      draft={draft}
      setDraft={setDraft}
      onOpenAssistant={onOpenAssistant}
    />,
    portal,
  );
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 10;

/** Where a long-press keeps its usual meaning: selecting and pasting text. */
function isEditable(event: Event): boolean {
  for (const node of event.composedPath()) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.hasAttribute("data-val-comment-target")) return false;
    if (
      node instanceof HTMLInputElement ||
      node instanceof HTMLTextAreaElement ||
      node.isContentEditable
    ) {
      return true;
    }
  }
  return false;
}

/**
 * A phone's shortcut into comment mode: a long-press on something that can
 * take a comment turns the mode on with the box open for it. Not inside a
 * text input, where a long-press selects and pastes; on the field's label
 * and frame it works.
 */
function LongPressToComment({
  onLongPress,
}: {
  onLongPress: (target: CommentTarget, element: HTMLElement) => void;
}) {
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;
  useEffect(() => {
    let pending: {
      timer: number;
      x: number;
      y: number;
    } | null = null;
    const cancel = () => {
      if (pending !== null) window.clearTimeout(pending.timer);
      pending = null;
    };
    /** The press that turned the mode on must not also act as a tap. */
    const swallowOnce = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onDown = (event: PointerEvent) => {
      cancel();
      if (event.pointerType === "mouse" || isEditable(event)) return;
      const element = targetOf(event);
      if (element === null) return;
      const target = readTarget(element);
      if (target === null) return;
      pending = {
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          pending = null;
          window.addEventListener("click", swallowOnce, {
            capture: true,
            once: true,
          });
          // A click may never come (the finger moved off): do not keep
          // the swallow for the next, unrelated tap.
          window.setTimeout(
            () => window.removeEventListener("click", swallowOnce, true),
            800,
          );
          navigator.vibrate?.(10);
          onLongPressRef.current(target, element);
        }, LONG_PRESS_MS),
      };
    };
    const onMove = (event: PointerEvent) => {
      if (pending === null) return;
      const dx = event.clientX - pending.x;
      const dy = event.clientY - pending.y;
      if (dx * dx + dy * dy > LONG_PRESS_SLOP * LONG_PRESS_SLOP) cancel();
    };
    /** The long-press menu of a link or an image, on a target. */
    const onContextMenu = (event: Event) => {
      if (targetOf(event) !== null && !isEditable(event)) {
        event.preventDefault();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", cancel, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("contextmenu", onContextMenu, true);
    return () => {
      cancel();
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", cancel, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("contextmenu", onContextMenu, true);
    };
  }, []);
  return null;
}

/**
 * Whose Esc it is. The comment box's own; or something with an Esc of its
 * own -- a text input, a menu, a popover, a dialog -- which is left to it;
 * or the page, where Esc ends the mode.
 */
function escapeTarget(event: Event): "box" | "elsewhere" | "page" {
  const path = event.composedPath();
  // First, over the whole path: the box's own text field is inside it.
  for (const node of path) {
    if (
      node instanceof HTMLElement &&
      node.hasAttribute("data-val-comment-box")
    ) {
      return "box";
    }
  }
  for (const node of path) {
    if (!(node instanceof HTMLElement)) continue;
    if (
      node instanceof HTMLInputElement ||
      node instanceof HTMLTextAreaElement ||
      node instanceof HTMLSelectElement ||
      node.isContentEditable ||
      node.hasAttribute("data-radix-popper-content-wrapper")
    ) {
      return "elsewhere";
    }
    const role = node.getAttribute("role");
    if (
      role === "dialog" ||
      role === "alertdialog" ||
      role === "menu" ||
      role === "listbox"
    ) {
      return "elsewhere";
    }
  }
  return "page";
}

/** The element a press landed on, through the shadow root. */
function targetOf(event: Event): HTMLElement | null {
  for (const node of event.composedPath()) {
    if (!(node instanceof HTMLElement)) continue;
    if (node.hasAttribute("data-val-comment-ui")) return null;
    if (node.hasAttribute("data-val-comment-target")) return node;
  }
  return null;
}

function readTarget(element: HTMLElement): CommentTarget | null {
  const raw = element.getAttribute("data-val-comment");
  if (raw === null) return null;
  try {
    // Written by `commentTargetAttributes`, from a `CommentTarget`.
    const parsed: CommentTarget = JSON.parse(raw);
    return parsed;
  } catch {
    return null;
  }
}

/** Every element marked as one of these keys, through the shadow root. */
function elementsOf(root: Node, key: string): HTMLElement[] {
  const container =
    root instanceof ShadowRoot || root instanceof Document ? root : document;
  // Compared, not put in a selector: a key is a source path, full of
  // characters a selector would need escaped.
  return Array.from(
    container.querySelectorAll<HTMLElement>("[data-val-comment-target]"),
  ).filter(
    (element) => element.getAttribute("data-val-comment-target") === key,
  );
}

/**
 * What an element's outline was before it flashed, and the timer that puts
 * it back. A second flash before that only restarts the timer, so the
 * outline it puts back is the element's own, never the flash.
 */
const flashing = new WeakMap<
  HTMLElement,
  { outline: string; outlineOffset: string; timer: number }
>();

function flash(element: HTMLElement) {
  const before = flashing.get(element);
  if (before !== undefined) window.clearTimeout(before.timer);
  const { outline, outlineOffset } = before ?? element.style;
  element.style.outline = `3px solid ${COMMENT_VIOLET}`;
  element.style.outlineOffset = "2px";
  const timer = window.setTimeout(() => {
    element.style.outline = outline;
    element.style.outlineOffset = outlineOffset;
    flashing.delete(element);
  }, 1200);
  flashing.set(element, { outline, outlineOffset, timer });
}

/**
 * Go to a comment's target and flash it: it may not be on screen yet, after
 * a navigation, so it is looked for for a while.
 */
export function flashCommentTarget(root: Node, key: string) {
  let tries = 0;
  const look = () => {
    const found = elementsOf(root, key)[0];
    if (found !== undefined) {
      found.scrollIntoView({ block: "center", behavior: "smooth" });
      // Inline, not a rule: it has to work with comment mode off too.
      flash(found);
      return;
    }
    if (++tries < 20) window.setTimeout(look, 100);
  };
  look();
}

const STYLE = `
[data-val-comment-target] { cursor: crosshair; }
[data-val-comment-target]:hover {
  outline: 2px solid ${COMMENT_VIOLET};
  outline-offset: 2px;
  border-radius: 4px;
}
`;

const SELECTED_STYLE = `
[data-val-comment-selected] {
  outline: 2px solid ${COMMENT_VIOLET};
  outline-offset: 2px;
  border-radius: 4px;
}
`;

type Draft = {
  targets: { target: CommentTarget; element: HTMLElement }[];
  anchor: DOMRect;
  /** What was written before "Add more" folded the sheet away. */
  text: string;
  /**
   * On a phone, after "Add more": the sheet is folded into the bar and a
   * tap adds or removes a target, as Shift-click does on a desktop.
   */
  picking: boolean;
};

function CommentModeOn({
  phone,
  phoneFullScreen,
  draft,
  setDraft,
  onOpenAssistant,
}: {
  phone: boolean;
  phoneFullScreen: boolean;
  draft: Draft | null;
  setDraft: (draft: Draft | null) => void;
  onOpenAssistant?: () => void;
}) {
  const comments = useComments();
  const system = useValSystem();
  const drafts = useCommentDrafts();
  const full = drafts.length >= MAX_COMMENTS;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** On a phone, Browse stands in for Alt: taps act as they normally do. */
  const [browsing, setBrowsing] = useState(false);
  const browsingRef = useRef(browsing);
  browsingRef.current = browsing;

  const stop = useCallback(() => comments?.mode.set(false), [comments]);

  /**
   * One way of pointing at a time: the Assistant's Select, turned on while
   * this is, ends this. Only when it turns on: what turned this on turned
   * Select off already, and may not have been rendered yet.
   */
  const selecting = useAssistantPage()?.selecting === true;
  const wasSelectingRef = useRef(selecting);
  useEffect(() => {
    const turnedOn = selecting && !wasSelectingRef.current;
    wasSelectingRef.current = selecting;
    if (turnedOn) stop();
  }, [selecting, stop]);

  /** Mark what is in the comment being written, without rendering it. */
  useEffect(() => {
    const elements = draft?.targets.map((t) => t.element) ?? [];
    for (const element of elements) {
      element.setAttribute("data-val-comment-selected", "");
    }
    return () => {
      for (const element of elements) {
        element.removeAttribute("data-val-comment-selected");
      }
    };
  }, [draft]);

  useEffect(() => {
    const swallow = (event: Event) => {
      if (browsingRef.current) return;
      if (event instanceof MouseEvent && event.altKey) return;
      if (targetOf(event) === null) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onClick = (event: MouseEvent) => {
      if (event.altKey || browsingRef.current) return;
      const element = targetOf(event);
      if (element === null) return;
      event.preventDefault();
      event.stopPropagation();
      const target = readTarget(element);
      if (target === null) return;
      const current = draftRef.current;
      if (current !== null && (event.shiftKey || current.picking)) {
        const without = current.targets.filter((t) => t.element !== element);
        const targets =
          without.length < current.targets.length
            ? without
            : [...current.targets, { target, element }].slice(0, MAX_TARGETS);
        setDraft(targets.length === 0 ? null : { ...current, targets });
        return;
      }
      setDraft({
        targets: [{ target, element }],
        anchor: element.getBoundingClientRect(),
        text: "",
        picking: false,
      });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const where = escapeTarget(event);
      // Someone else's Esc: a field being typed in, a menu, a popover.
      if (where === "elsewhere") return;
      event.stopPropagation();
      event.preventDefault();
      if (draftRef.current !== null) setDraft(null);
      else if (where === "page") stop();
    };
    window.addEventListener("pointerdown", swallow, true);
    window.addEventListener("mousedown", swallow, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", swallow, true);
      window.removeEventListener("mousedown", swallow, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [stop, setDraft]);

  const save = useCallback(
    (text: string) => {
      if (comments === null || draft === null) return;
      const targets = draft.targets.map(({ target }): CommentTarget => {
        if (target.kind !== "field" || system === null) return target;
        return { ...target, excerpt: excerptAt(system, target.path) };
      });
      comments.store.add(text, targets);
      setDraft(null);
    },
    [comments, draft, system, setDraft],
  );

  const send = useCallback(() => {
    if (comments === null) return;
    comments.sendRequested.set(true);
    onOpenAssistant?.();
  }, [comments, onOpenAssistant]);

  return (
    <>
      <style>{browsing ? SELECTED_STYLE : STYLE + SELECTED_STYLE}</style>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-[60]"
        style={{ boxShadow: `inset 0 0 0 3px ${COMMENT_VIOLET}` }}
      />
      {!phone && (
        <div
          data-val-comment-ui=""
          role="status"
          className="fixed left-1/2 top-2 z-[61] flex -translate-x-1/2 items-center gap-3 rounded-full px-4 py-1.5 text-sm shadow-lg"
          style={{ background: COMMENT_VIOLET, color: "#fff" }}
        >
          <span>
            {full
              ? `${MAX_COMMENTS} comments is the most one message takes. Send these, then go on.`
              : "Comment mode — click what you want changed. Alt-click to use it, Shift-click to add more."}
          </span>
          <button
            type="button"
            onClick={stop}
            className="rounded-full px-2 py-0.5 text-xs font-medium"
            style={{ background: "rgba(0,0,0,.25)" }}
          >
            Done
          </button>
        </div>
      )}
      {phone && (
        <PhoneCommentBar
          bottom={commentBarBottom(phoneFullScreen)}
          count={drafts.length}
          full={full}
          browsing={browsing}
          onBrowsingChange={(next) => {
            setBrowsing(next);
            if (next) setDraft(null);
          }}
          picking={draft?.picking === true ? draft.targets.length : null}
          onWrite={() => {
            if (draft !== null) setDraft({ ...draft, picking: false });
          }}
          onSend={onOpenAssistant ? send : undefined}
          onDone={stop}
        />
      )}
      {draft !== null && !draft.picking && (
        <CommentBox
          key={draft.anchor.top + ":" + draft.anchor.left}
          draft={draft}
          full={full}
          phone={phone}
          onSave={save}
          onCancel={() => setDraft(null)}
          onAddMore={(text) => setDraft({ ...draft, text, picking: true })}
        />
      )}
    </>
  );
}

/**
 * A phone's comment mode: a violet bar above the tab bar, on every pane, so
 * the person can move between Content and the Preview while commenting.
 * Comment / Browse, how many are waiting, Send and Done. After "Add more"
 * it says how many are ticked and brings the sheet back.
 */
function PhoneCommentBar({
  bottom,
  count,
  full,
  browsing,
  onBrowsingChange,
  picking,
  onWrite,
  onSend,
  onDone,
}: {
  /** Just above the pane bar. */
  bottom: string;
  count: number;
  full: boolean;
  browsing: boolean;
  onBrowsingChange: (browsing: boolean) => void;
  /** How many targets are ticked after "Add more", or null when not. */
  picking: number | null;
  onWrite: () => void;
  /** Absent where there is no assistant to send to. */
  onSend?: () => void;
  onDone: () => void;
}) {
  const segment = (active: boolean) => ({
    background: active ? "#fff" : "transparent",
    color: active ? COMMENT_VIOLET : "#fff",
  });
  return (
    <div
      data-val-comment-ui=""
      role="toolbar"
      aria-label="Comment mode"
      className="fixed inset-x-3 z-[61] flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm shadow-lg"
      style={{
        background: COMMENT_VIOLET,
        color: "#fff",
        bottom,
      }}
    >
      {picking !== null ? (
        <>
          <span className="flex-1 px-1">
            {picking === 1 ? "1 picked" : `${picking} picked`} — tap more
          </span>
          <button
            type="button"
            onClick={onWrite}
            className="rounded-lg px-3 py-1.5 font-medium"
            style={segment(true)}
          >
            Write comment
          </button>
        </>
      ) : (
        <>
          <div
            className="flex shrink-0 rounded-lg p-0.5"
            style={{ background: "rgba(0,0,0,.2)" }}
          >
            <button
              type="button"
              aria-pressed={!browsing}
              onClick={() => onBrowsingChange(false)}
              className="rounded-md px-2 py-1 text-xs font-medium"
              style={segment(!browsing)}
            >
              Comment
            </button>
            <button
              type="button"
              aria-pressed={browsing}
              onClick={() => onBrowsingChange(true)}
              className="rounded-md px-2 py-1 text-xs font-medium"
              style={segment(browsing)}
            >
              Browse
            </button>
          </div>
          <span className="min-w-0 flex-1 truncate text-xs" role="status">
            {full
              ? `${MAX_COMMENTS} is the most. Send these first.`
              : count === 0
                ? browsing
                  ? "Taps act normally"
                  : "Tap what to change"
                : count === 1
                  ? "1 comment"
                  : `${count} comments`}
          </span>
          {onSend && (
            <button
              type="button"
              onClick={onSend}
              disabled={count === 0}
              className="rounded-lg px-2.5 py-1 text-xs font-medium disabled:opacity-50"
              style={segment(true)}
            >
              Send
            </button>
          )}
          <button
            type="button"
            onClick={onDone}
            className="rounded-lg px-2.5 py-1 text-xs font-medium"
            style={{ background: "rgba(0,0,0,.25)" }}
          >
            Done
          </button>
        </>
      )}
    </div>
  );
}

function CommentBox({
  draft,
  full,
  phone,
  onSave,
  onCancel,
  onAddMore,
}: {
  draft: Draft;
  full: boolean;
  phone: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
  /** A phone's Shift-click: fold the sheet away and tap more targets. */
  onAddMore: (text: string) => void;
}) {
  const [text, setText] = useState(draft.text);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  // On iOS the keyboard shrinks the visual viewport and not the layout one,
  // which `fixed` is measured against: the sheet sits on the keyboard.
  const viewport = useVisualViewport(phone);
  const width = 320;
  const position = phone
    ? { left: 0, right: 0, bottom: viewport.keyboardInset }
    : {
        left: Math.max(
          8,
          Math.min(draft.anchor.left, window.innerWidth - width - 8),
        ),
        top:
          draft.anchor.bottom + 200 < window.innerHeight
            ? draft.anchor.bottom + 8
            : Math.max(8, draft.anchor.top - 208),
        width,
      };
  const submit = () => {
    const trimmed = text.trim();
    if (trimmed !== "") onSave(trimmed);
  };
  return (
    <div
      data-val-comment-ui=""
      data-val-comment-box=""
      role="dialog"
      aria-label="Comment for the assistant"
      className={
        phone
          ? "fixed z-[62] flex flex-col gap-2 rounded-t-2xl border-t border-border-primary bg-bg-primary p-4 pb-6 text-fg-primary shadow-2xl"
          : "fixed z-[62] flex flex-col gap-2 rounded-lg border border-border-primary bg-bg-primary p-3 text-fg-primary shadow-xl"
      }
      style={position}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <span className="flex-1">Comment for the assistant</span>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-fg-secondary hover:text-fg-primary"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {draft.targets.map(({ target }, i) => (
          <span
            key={i}
            className="max-w-full truncate rounded bg-bg-secondary px-1.5 py-0.5 text-xs text-fg-secondary"
          >
            {commentTargetName(target)}
          </span>
        ))}
      </div>
      {full ? (
        <p className="text-sm text-fg-secondary">
          {MAX_COMMENTS} comments is the most one message takes. Send these from
          the assistant, then go on commenting.
        </p>
      ) : (
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Not the Enter that picks an input method's candidate.
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={3}
          placeholder="What should change here?"
          className="w-full resize-none rounded-md border border-border-primary bg-bg-primary px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-border-focus"
        />
      )}
      <div className="flex items-center gap-2">
        <span className="flex-1 text-xs text-fg-tertiary">
          {phone
            ? "Sent with your next message. Only you see it until then."
            : "Shift-click to add more. Sent with your next message."}
        </span>
        {phone && !full && draft.targets.length < MAX_TARGETS && (
          <Button size="sm" variant="ghost" onClick={() => onAddMore(text)}>
            Add more
          </Button>
        )}
        {!full && (
          <Button size="sm" onClick={submit} disabled={text.trim() === ""}>
            Comment
          </Button>
        )}
      </div>
    </div>
  );
}

/** A field's value now, as text, clipped; null when it is not text. */
function excerptAt(
  system: NonNullable<ReturnType<typeof useValSystem>>,
  path: SourcePath,
): string | null {
  const peeked = system.system.sourceStore.peek(path);
  if (peeked.status !== "ready") return null;
  const text = textOf(peeked.data);
  return text === null || text.trim() === "" ? null : clipExcerpt(text);
}

/** The text in a value: a string, a number, or the words of rich text. */
function textOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map(textOf).filter((t): t is string => t !== null);
    return parts.length > 0 ? parts.join(" ") : null;
  }
  if (typeof value === "object" && value !== null && "children" in value) {
    return textOf(value.children);
  }
  return null;
}
