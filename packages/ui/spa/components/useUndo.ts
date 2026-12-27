import { useMemo, useRef } from "react";
import { Internal, type SourcePath } from "@valbuild/core";
import { setupBuildingNow } from "../hooks/setupMode";
import type { System } from "../stores/createSystem";
import { useValSystem } from "../stores/react/SystemContext";
import { describeUndoStep } from "../utils/describeUndoStep";
import { toast } from "./designSystem/sonner";
import { useNavigation } from "./ValRouter";

export type UndoDirection = "undo" | "redo";

/** One toast, replaced: pressing undo five times is not five of them. */
const UNDO_TOAST = "undo";

/**
 * Undo or redo, for the shortcut and the buttons alike. `null` without a
 * store system.
 *
 * What changes on screen speaks for itself. A toast says the rest: an edit
 * that is somewhere else, and one that somebody has written over.
 */
export function useUndo(): ((direction: UndoDirection) => void) | null {
  const val = useValSystem();
  const { navigate } = useNavigation();
  const latestNavigate = useRef(navigate);
  latestNavigate.current = navigate;
  return useMemo(() => {
    if (val === null) return null;
    const { system } = val;
    return (direction) => {
      // Nothing is written by hand while the first version is built.
      if (setupBuildingNow()) return;
      const outcome = system.undoStack[direction]();
      if (outcome.status === "empty") return;
      const { path } = outcome;
      const show = {
        label: "Show",
        onClick: () => latestNavigate.current(nearestExisting(system, path)),
      };
      const { field, within } = describeUndoStep(system, path);
      if (outcome.status === "conflict") {
        toast(`${field} was not changed back`, {
          id: UNDO_TOAST,
          description: "It has been changed again since your edit.",
          action: show,
        });
        return;
      }
      // Once the fields have drawn the change: it can add or remove one.
      requestAnimationFrame(() => {
        if (isOnScreen(path)) {
          // The last one was about an edit before this one.
          toast.dismiss(UNDO_TOAST);
          return;
        }
        toast(`${direction === "undo" ? "Undid" : "Redid"} change: ${field}`, {
          id: UNDO_TOAST,
          description: within ?? undefined,
          action: show,
        });
      });
    };
  }, [val]);
}

/** An undone "add" is a path with nothing at it: show what it was in. */
function nearestExisting(system: System, path: SourcePath): SourcePath {
  let at = path;
  while (system.sourceStore.peek(at).status === "absent") {
    const parent = Internal.parentOfSourcePath(at);
    if (parent === at) break;
    at = parent;
  }
  return at;
}

/** Whether the field at `path` is drawn, and some of it can be seen. */
function isOnScreen(path: SourcePath): boolean {
  const root =
    document.getElementById("val-shadow-root")?.shadowRoot ?? document;
  const field = root.getElementById(path);
  if (field === null) return false;
  const { top, bottom, left, right } = field.getBoundingClientRect();
  if (right <= left || bottom <= top) return false;
  // Seen, not only placed: a panel or a bar can be over it.
  const x = (Math.max(left, 0) + Math.min(right, window.innerWidth)) / 2;
  const from = Math.max(top, 0);
  const to = Math.min(bottom, window.innerHeight);
  if (to <= from) return false;
  return [0.1, 0.5, 0.9].some((part) => {
    const hit = root.elementFromPoint(x, from + (to - from) * part);
    return hit !== null && (field.contains(hit) || hit.contains(field));
  });
}
