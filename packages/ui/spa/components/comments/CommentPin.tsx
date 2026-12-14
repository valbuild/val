import { useCallback, useSyncExternalStore } from "react";
import type { CommentTarget } from "./assistantComments";
import { commentTargetKey } from "./assistantComments";
import { useComments } from "./CommentsContext";

/** Comment mode's colour: the border, the outline, the pins. */
export const COMMENT_VIOLET = "#8b5cf6";

const EMPTY: readonly number[] = [];
const noSubscribe = () => () => {};

/**
 * What marks an element as something a comment can be on. A target does not
 * read whether comment mode is on -- turning it on must not render every
 * field -- it only says what it is, and `CommentMode` does the rest.
 */
export function commentTargetAttributes(target: CommentTarget): {
  "data-val-comment-target": string;
  "data-val-comment": string;
} {
  return {
    "data-val-comment-target": commentTargetKey(target),
    "data-val-comment": JSON.stringify(target),
  };
}

/**
 * The numbers of the comments on one target. The one thing in a target that
 * reads the comments, and it reads only its own: a comment added elsewhere
 * does not render it. Nothing at all until a comment is on it.
 */
export function CommentPin({
  target,
  size = "md",
}: {
  target: CommentTarget;
  size?: "sm" | "md";
}) {
  const comments = useComments();
  const key = commentTargetKey(target);
  const subscribe = useCallback(
    (onChange: () => void) =>
      comments === null
        ? noSubscribe()
        : comments.store.subscribeAt(key, onChange),
    [comments, key],
  );
  const read = useCallback(
    () => (comments === null ? EMPTY : comments.store.numbersAt(key)),
    [comments, key],
  );
  const numbers = useSyncExternalStore(subscribe, read, read);
  if (numbers.length === 0) return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-0.5"
      title={`Comment ${numbers.join(", ")} for the assistant`}
    >
      {numbers.map((n) => (
        <span
          key={n}
          className={
            size === "sm"
              ? "inline-flex size-4 items-center justify-center rounded-full rounded-bl-none text-[10px] font-semibold"
              : "inline-flex size-5 items-center justify-center rounded-full rounded-bl-none text-[11px] font-semibold"
          }
          style={{ background: COMMENT_VIOLET, color: "#fff" }}
        >
          {n}
        </span>
      ))}
    </span>
  );
}
