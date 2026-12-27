import type { ReactNode } from "react";
import { useCallback } from "react";
import { Redo2, Undo2 } from "lucide-react";
import { useValSystem } from "../../stores/react/SystemContext";
import { useStoreValue } from "../../stores/react/useStoreValue";
import { describeUndoStep } from "../../utils/describeUndoStep";
import { cn } from "../designSystem/cn";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../designSystem/tooltip";
import { useValPortal } from "../ValPortalProvider";
import { useUndo, type UndoDirection } from "../useUndo";
import { SheetRow } from "./PhoneSheet";

/**
 * Undo and Redo in the shell's chrome. One function for the life of the
 * page, because `Shell`'s frame renders whenever a prop of it moves, and what
 * may be undone moves with every write: each control reads that itself.
 */
export function renderUndoControls(
  placement: "top-bar" | "phone-bar" | "sheet",
  onDone?: () => void,
): ReactNode {
  switch (placement) {
    case "top-bar":
      return (
        <div className="flex shrink-0 items-center">
          <UndoButton direction="undo" />
          <UndoButton direction="redo" />
        </div>
      );
    case "phone-bar":
      return <UndoButton direction="undo" />;
    case "sheet":
      return <RedoRow onDone={onDone} />;
  }
}

/** The name of the edit this would take back, or `null` with none. */
function useNextStep(direction: UndoDirection): string | null {
  const val = useValSystem();
  const subscribe = useCallback(
    (onChange: () => void) =>
      val === null ? () => {} : val.system.undoStack.subscribe(onChange),
    [val],
  );
  const read = useCallback(() => {
    const path = val?.system.undoStack.next(direction) ?? null;
    return val === null || path === null
      ? null
      : describeUndoStep(val.system, path).field;
  }, [val, direction]);
  return useStoreValue(subscribe, read);
}

const WORDS = {
  undo: { label: "Undo", icon: Undo2, none: "Nothing to undo" },
  redo: { label: "Redo", icon: Redo2, none: "Nothing to redo" },
};

function UndoButton({ direction }: { direction: UndoDirection }) {
  const take = useUndo();
  const portalContainer = useValPortal();
  const field = useNextStep(direction);
  const { label, icon: Icon, none } = WORDS[direction];
  const off = field === null || take === null;
  const text = off ? none : `${label}: ${field}`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={text}
          // Not `disabled`, which would take the tooltip with it.
          aria-disabled={off || undefined}
          // The caret stays in the text being edited.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (!off) take(direction);
          }}
          className={cn(
            "grid h-8 w-8 shrink-0 place-items-center rounded-md text-fg-secondary",
            off
              ? "cursor-default opacity-40"
              : "hover:bg-bg-float-raised hover:text-fg-primary",
          )}
        >
          <Icon size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent
        container={portalContainer}
        className="flex items-center gap-2 text-xs"
      >
        <span className="max-w-64 truncate">{text}</span>
        <kbd className="shrink-0 font-sans text-fg-secondary-alt">
          {shortcut(direction)}
        </kbd>
      </TooltipContent>
    </Tooltip>
  );
}

function RedoRow({ onDone }: { onDone?: () => void }) {
  const take = useUndo();
  const field = useNextStep("redo");
  const off = field === null || take === null;
  return (
    <SheetRow
      icon={<Redo2 size={16} />}
      disabled={off}
      detail={off ? WORDS.redo.none : field}
      onClick={() => {
        if (off) return;
        onDone?.();
        take("redo");
      }}
    >
      Redo
    </SheetRow>
  );
}

function shortcut(direction: UndoDirection): string {
  const isApple = /Mac|iPhone|iPad/.test(navigator.platform);
  if (isApple) return direction === "undo" ? "⌘Z" : "⇧⌘Z";
  return direction === "undo" ? "Ctrl+Z" : "Ctrl+Shift+Z";
}
