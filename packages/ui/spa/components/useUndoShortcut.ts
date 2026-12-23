import { useEffect } from "react";
import { setupBuildingNow } from "../hooks/setupMode";
import { useValSystem } from "../stores/react/SystemContext";

/**
 * Ctrl/Cmd+Z undoes the last edit made in the Studio, whichever field made
 * it. Ctrl/Cmd+Shift+Z and Ctrl+Y redo.
 *
 * Text that is not a field's (a search box, the assistant) keeps the
 * browser's own undo.
 */
export function useUndoShortcut(): void {
  const val = useValSystem();
  useEffect(() => {
    if (val === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const direction = undoDirection(event);
      if (direction === null || !isUndoTarget(event)) return;
      // Always taken: half of the browser's own history is worse than none.
      event.preventDefault();
      event.stopPropagation();
      if (setupBuildingNow()) return;
      val.system.undoStack[direction]();
    };
    // Captured, so an editor inside cannot take the key first.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [val]);
}

function undoDirection(event: KeyboardEvent): "undo" | "redo" | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && event.ctrlKey && !event.shiftKey ? "redo" : null;
}

const TEXT = "input, textarea, [contenteditable]:not([contenteditable=false])";

function isUndoTarget(event: KeyboardEvent): boolean {
  // Not `event.target`: outside the shadow root that is the host element.
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return true;
  return (
    target.closest("[data-val-undoable]") !== null ||
    target.closest(TEXT) === null
  );
}
