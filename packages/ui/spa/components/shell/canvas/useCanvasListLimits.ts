import { useCallback } from "react";
import type { SourcePath } from "@valbuild/core";
import { useValSystem } from "../../../stores/react/SystemContext";
import { useAccess } from "../../../hooks/useAccess";
import { useChainAndSources } from "../../../stores/react/useChainAndSources";
import { sameDeep, useStoreValue } from "../../../stores/react/useStoreValue";
import {
  canvasListLimits,
  NO_CANVAS_LIST_LIMITS,
  type CanvasListLimits,
} from "./canvasListLimits";

/**
 * {@link canvasListLimits} for the lists the page reported.
 *
 * The same object until what it SAYS is different: it is read in the shell,
 * and an edit almost never changes it (see `useCanvasTextFields`).
 */
export function useCanvasListLimits(
  lists: readonly SourcePath[],
): CanvasListLimits {
  const val = useValSystem();
  const { asSeenAll } = useAccess();
  const { subscribe, version } = useChainAndSources(val, true);
  const read = useCallback(
    () =>
      val === null || lists.length === 0
        ? NO_CANVAS_LIST_LIMITS
        : canvasListLimits(
            lists,
            val.system.sourceStore.allSources(),
            asSeenAll(val.system.schemaStore.all()),
          ),
    [val, lists, asSeenAll],
  );
  return useStoreValue(subscribe, read, { isSame: sameDeep, version });
}
