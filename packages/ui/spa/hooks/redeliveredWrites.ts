/**
 * A write sent again after a reload is not applied twice.
 *
 * Since valbuild/home#449 a reload detaches the running turn instead of
 * stopping it, and the Studio that comes back is sent the calls the turn
 * still waits on again, marked `redelivered`. The tab that went away may
 * already have run one: a read is safe to run again, a write is not. So each
 * write remembers, by tool call, the patch it made, in the tab's
 * sessionStorage (which a reload keeps), before it applies it; a redelivered
 * call whose patch is staged is answered as it was, and one whose patch never
 * reached the store is run.
 *
 * Storage is best effort, as everywhere in the Studio: none (a private
 * window, a blocked origin) or one that throws means the call is run, which
 * is what happened before redelivery existed.
 */

/** The part of `Storage` this needs: sessionStorage, or a fake. */
export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY_PREFIX = "val:ai-write:";

/** The tab's sessionStorage, or null where it cannot be had. */
export function tabStorage(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Remember the patch `toolCallId` is about to apply. */
export function rememberWrite(
  storage: StorageLike | null,
  toolCallId: string,
  patchId: string,
): void {
  try {
    storage?.setItem(KEY_PREFIX + toolCallId, patchId);
  } catch {
    // Full, or blocked: a redelivery of this call is then run again.
  }
}

/** What to do with a write tool call, sent again or for the first time. */
export function redeliveredWrite(
  storage: StorageLike | null,
  call: {
    toolCallId: string;
    redelivered: boolean;
    /** Whether the store has this patch, saved or still local. */
    isStaged: (patchId: string) => boolean;
  },
): { status: "run" } | { status: "written-before"; patchId: string } {
  if (!call.redelivered || storage === null) return { status: "run" };
  let patchId: string | null;
  try {
    patchId = storage.getItem(KEY_PREFIX + call.toolCallId);
  } catch {
    return { status: "run" };
  }
  if (patchId === null || !call.isStaged(patchId)) return { status: "run" };
  return { status: "written-before", patchId };
}

/**
 * The tools that change something, which a redelivery must not repeat. The
 * rest only read, and are run again.
 */
export const WRITE_TOOLS: ReadonlySet<string> = new Set([
  "create_patch",
  "add_session_image_to_gallery",
  "remove_image_gallery_entry",
  "duplicate_source",
  "empty_at_path",
  "write_files",
  "edit_file",
  "format_files",
]);

const ANSWER_PREFIX = "val:ai-answer:";

/**
 * Above this an answer is not kept: a redelivery of the call is then run
 * again, which the staged check (`redeliveredWrite`) still guards for a patch.
 */
const MAX_KEPT_ANSWER = 64_000;

type Answer = { result: unknown; isError: boolean };

/**
 * Keep what a write answered, by tool call, so a reloaded tab sends the same
 * answer for it again rather than run it again: the tab that ran it may have
 * gone away before the answer reached the content service.
 */
export function rememberAnswer(
  storage: StorageLike | null,
  toolName: string,
  toolCallId: string,
  answer: Answer,
): void {
  if (storage === null || !WRITE_TOOLS.has(toolName)) return;
  try {
    const text = JSON.stringify(answer);
    if (text.length > MAX_KEPT_ANSWER) return;
    storage.setItem(ANSWER_PREFIX + toolCallId, text);
  } catch {
    // Full, blocked, or not JSON: a redelivery is run again.
  }
}

/** What this tab answered for `toolCallId` before, when it was a write. */
export function answeredBefore(
  storage: StorageLike | null,
  toolCallId: string,
): Answer | null {
  if (storage === null) return null;
  try {
    const text = storage.getItem(ANSWER_PREFIX + toolCallId);
    if (text === null) return null;
    const parsed: unknown = JSON.parse(text);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("result" in parsed) ||
      !("isError" in parsed) ||
      typeof parsed.isError !== "boolean"
    ) {
      return null;
    }
    return { result: parsed.result, isError: parsed.isError };
  } catch {
    return null;
  }
}
