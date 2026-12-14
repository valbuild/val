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
export function CommentMode({ phone = false }: { phone?: boolean }) {
  const comments = useComments();
  const on = useCommentModeOn();
  const portal = useValPortal();
  if (comments === null || !on || portal === null) return null;
  return createPortal(<CommentModeOn phone={phone} />, portal);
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
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      `[data-val-comment-target="${CSS.escape(key)}"]`,
    ),
  );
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
      const { outline, outlineOffset } = found.style;
      found.style.outline = `3px solid ${COMMENT_VIOLET}`;
      found.style.outlineOffset = "2px";
      window.setTimeout(() => {
        found.style.outline = outline;
        found.style.outlineOffset = outlineOffset;
      }, 1200);
      return;
    }
    if (++tries < 20) window.setTimeout(look, 100);
  };
  look();
}

const STYLE = `
[data-val-comment-target] { cursor: crosshair; }
[data-val-comment-target]:hover,
[data-val-comment-selected] {
  outline: 2px solid ${COMMENT_VIOLET};
  outline-offset: 2px;
  border-radius: 4px;
}
`;

type Draft = {
  targets: { target: CommentTarget; element: HTMLElement }[];
  anchor: DOMRect;
};

function CommentModeOn({ phone }: { phone: boolean }) {
  const comments = useComments();
  const system = useValSystem();
  const drafts = useCommentDrafts();
  const full = drafts.length >= MAX_COMMENTS;
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const stop = useCallback(() => comments?.mode.set(false), [comments]);

  /** One way of pointing at a time: the Assistant's Select ends this. */
  const selecting = useAssistantPage()?.selecting === true;
  useEffect(() => {
    if (selecting) stop();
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
      if (event instanceof MouseEvent && event.altKey) return;
      if (targetOf(event) === null) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onClick = (event: MouseEvent) => {
      if (event.altKey) return;
      const element = targetOf(event);
      if (element === null) return;
      event.preventDefault();
      event.stopPropagation();
      const target = readTarget(element);
      if (target === null) return;
      const current = draftRef.current;
      if (event.shiftKey && current !== null) {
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
      });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      if (draftRef.current !== null) setDraft(null);
      else stop();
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
  }, [stop]);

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
    [comments, draft, system],
  );

  return (
    <>
      <style>{STYLE}</style>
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
      {draft !== null && (
        <CommentBox
          key={draft.anchor.top + ":" + draft.anchor.left}
          draft={draft}
          full={full}
          phone={phone}
          onSave={save}
          onCancel={() => setDraft(null)}
        />
      )}
    </>
  );
}

function CommentBox({
  draft,
  full,
  phone,
  onSave,
  onCancel,
}: {
  draft: Draft;
  full: boolean;
  phone: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const width = 320;
  const position = phone
    ? { left: 0, right: 0, bottom: 0 }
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
