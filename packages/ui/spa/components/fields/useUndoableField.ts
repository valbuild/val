import { useEffect, useRef } from "react";
import type { Json, SourcePath } from "@valbuild/core";
import { useValSystem } from "../../stores/react/SystemContext";

/**
 * Marks the element a field's text is typed in, so the undo shortcut is the
 * Studio's there rather than the browser's. See `useUndoShortcut`.
 */
export const UNDOABLE_TEXT = { "data-val-undoable": "" };

/**
 * For a field that keeps what is typed in state of its own: take part in the
 * Studio's undo (`UndoStack`).
 *
 * `flush` writes what is typed and not written; `restore` shows a value an
 * undo put back, which source alone cannot tell the field about -- see
 * `UndoStack.restoreFields`.
 */
export function useUndoableField(
  path: SourcePath,
  field: { flush: () => void; restore: (value: Json) => void },
): void {
  const val = useValSystem();
  const latest = useRef(field);
  latest.current = field;
  useEffect(() => {
    if (val === null) return;
    return val.system.undoStack.register({
      path,
      flush: () => latest.current.flush(),
      restore: (value) => latest.current.restore(value),
    });
  }, [val, path]);
}
