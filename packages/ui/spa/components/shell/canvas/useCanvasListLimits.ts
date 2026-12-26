import { useCallback, useMemo } from "react";
import { Internal, type SourcePath } from "@valbuild/core";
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
 *
 * The schemas are heard as well as the content: `.allow()` changed in the code
 * moves the answer, and no content with it.
 */
export function useCanvasListLimits(
  lists: readonly SourcePath[],
): CanvasListLimits {
  const val = useValSystem();
  const { asSeenAll } = useAccess();
  const content = useChainAndSources(val, true);
  const modules = useMemo(
    () => [
      ...new Set(
        lists.map((path) => Internal.splitModuleFilePathAndModulePath(path)[0]),
      ),
    ],
    [lists],
  );
  const subscribe = useCallback(
    (onChange: () => void) => {
      const offContent = content.subscribe(onChange);
      const offSchemas = val?.system.schemaStore.events.on(
        "schema:init",
        onChange,
      );
      return () => {
        offContent();
        offSchemas?.();
      };
    },
    [val, content.subscribe],
  );
  const version = useCallback(
    () =>
      [
        content.version(),
        ...modules.map((path) => val?.system.schemaStore.version(path) ?? 0),
      ].join(":"),
    [val, modules, content.version],
  );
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
