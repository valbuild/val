import { useState } from "react";
import {
  Check,
  ChevronRight,
  MessageSquarePlus,
  Pencil,
  X,
} from "lucide-react";
import { Button } from "../designSystem/button";
import { useValPortal } from "../ValPortalProvider";
import {
  commentTargetKey,
  commentTargetName,
  MAX_COMMENTS,
  type AssistantComment,
  type CommentTarget,
} from "./assistantComments";
import {
  useCommentDrafts,
  useCommentModeOn,
  useComments,
} from "./CommentsContext";
import { flashCommentTarget } from "./CommentMode";
import { COMMENT_VIOLET } from "./CommentPin";

/**
 * The composer's comment button: turns comment mode on and off. Shown only
 * where the Studio's shell provides comments.
 */
export function CommentModeButton({
  disabled,
  onTurnOn,
}: {
  disabled?: boolean;
  /** After turning on: the shell may stop the Select, or move panes. */
  onTurnOn?: () => void;
}) {
  const comments = useComments();
  const on = useCommentModeOn();
  if (comments === null) return null;
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={disabled}
      aria-pressed={on}
      aria-label="Comment for the assistant"
      title={
        on
          ? "Stop commenting (Esc)"
          : "Comment for the assistant — sent with your next message. Click what you want changed. On a phone, a long-press on it starts this too."
      }
      onClick={() => {
        comments.mode.set(!on);
        if (!on) onTurnOn?.();
      }}
      style={on ? { background: COMMENT_VIOLET, color: "#fff" } : undefined}
    >
      <MessageSquarePlus className="h-4 w-4" />
    </Button>
  );
}

/**
 * The drafts, above the composer: each can be edited, removed, or gone to.
 * Survives navigation and a reload (the store keeps them).
 */
export function CommentTray({
  onGoTo,
}: {
  /** Navigate to a target, before it is flashed. */
  onGoTo?: (target: CommentTarget) => void;
}) {
  const comments = useComments();
  const drafts = useCommentDrafts();
  const portal = useValPortal();
  if (comments === null || drafts.length === 0) return null;
  const goTo = (target: CommentTarget) => {
    onGoTo?.(target);
    if (portal !== null) {
      flashCommentTarget(portal.getRootNode(), commentTargetKey(target));
    }
  };
  return (
    <div
      data-val-comment-ui=""
      className="mb-2 rounded-lg border border-border-primary bg-bg-primary text-sm"
    >
      <div className="flex items-center gap-2 border-b border-border-primary px-3 py-1.5 text-xs text-fg-secondary">
        <MessageSquarePlus
          className="h-3.5 w-3.5"
          style={{ color: COMMENT_VIOLET }}
        />
        <span className="flex-1">
          {drafts.length === 1 ? "1 comment" : `${drafts.length} comments`}
          {drafts.length >= MAX_COMMENTS &&
            ` — the most one message takes. Send these, then go on.`}
        </span>
        <button
          type="button"
          onClick={() => comments.store.clear()}
          className="hover:text-fg-primary"
        >
          Clear
        </button>
      </div>
      <ul className="max-h-48 overflow-y-auto">
        {drafts.map((comment) => (
          <CommentRow
            key={comment.n}
            comment={comment}
            onEdit={(text) => comments.store.edit(comment.n, text)}
            onRemove={() => comments.store.remove(comment.n)}
            onGoTo={() => goTo(comment.targets[0])}
          />
        ))}
      </ul>
    </div>
  );
}

function CommentRow({
  comment,
  onEdit,
  onRemove,
  onGoTo,
}: {
  comment: AssistantComment;
  onEdit: (text: string) => void;
  onRemove: () => void;
  onGoTo: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const on = comment.targets.map(commentTargetName).join(", ");
  return (
    <li className="flex items-center gap-2 border-b border-border-primary px-3 py-1.5 last:border-b-0">
      <CommentNumber n={comment.n} />
      {editing !== null ? (
        <input
          autoFocus
          value={editing}
          onChange={(e) => setEditing(e.target.value)}
          onKeyDown={(e) => {
            // Not the Enter that picks an input method's candidate.
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && editing.trim() !== "") {
              onEdit(editing.trim());
              setEditing(null);
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(null);
            }
          }}
          className="min-w-0 flex-1 rounded border border-border-primary bg-bg-primary px-1.5 py-0.5"
        />
      ) : (
        <button
          type="button"
          onClick={onGoTo}
          className="min-w-0 flex-1 text-left"
          title="Go to it"
        >
          <div className="truncate text-fg-primary">{comment.text}</div>
          <div className="truncate text-xs text-fg-secondary">{on}</div>
        </button>
      )}
      {editing !== null ? (
        <button
          type="button"
          aria-label="Save"
          onClick={() => {
            if (editing.trim() === "") return;
            onEdit(editing.trim());
            setEditing(null);
          }}
          className="text-fg-secondary hover:text-fg-primary"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      ) : (
        <button
          type="button"
          aria-label={`Edit comment ${comment.n}`}
          onClick={() => setEditing(comment.text)}
          className="text-fg-secondary hover:text-fg-primary"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}
      <button
        type="button"
        aria-label={`Remove comment ${comment.n}`}
        onClick={onRemove}
        className="text-fg-secondary hover:text-fg-primary"
      >
        <X className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        aria-label={`Go to comment ${comment.n}`}
        onClick={onGoTo}
        className="text-fg-secondary hover:text-fg-primary"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}

export function CommentNumber({ n }: { n: number }) {
  return (
    <span
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-full rounded-bl-none text-[11px] font-semibold"
      style={{ background: COMMENT_VIOLET, color: "#fff" }}
    >
      {n}
    </span>
  );
}

/** Under a sent message: the comments it carried. */
export function SentComments({
  comments,
}: {
  comments: readonly AssistantComment[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1.5 text-xs">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded bg-bg-primary px-1.5 py-0.5 text-fg-secondary hover:text-fg-primary"
      >
        <MessageSquarePlus
          className="h-3 w-3"
          style={{ color: COMMENT_VIOLET }}
        />
        {comments.length === 1 ? "1 comment" : `${comments.length} comments`}
      </button>
      {open && (
        <ul className="mt-1 flex flex-col gap-1">
          {comments.map((comment) => (
            <li key={comment.n} className="flex items-start gap-1.5">
              <CommentNumber n={comment.n} />
              <span>
                {comment.text}
                <span className="text-fg-secondary">
                  {" "}
                  — {comment.targets.map(commentTargetName).join(", ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * How many comments wait to be sent, for the phone's Assistant tab: there
 * while comment mode is on or off, so drafts left behind are not forgotten.
 */
export function CommentCountBadge() {
  const count = useCommentDrafts().length;
  if (count === 0) return null;
  return (
    <span
      aria-label={
        count === 1 ? "1 comment waiting" : `${count} comments waiting`
      }
      className="absolute right-2 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold leading-none"
      style={{ background: COMMENT_VIOLET, color: "#fff" }}
    >
      {count}
    </span>
  );
}
