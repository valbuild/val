import {
  Internal,
  mayAddEntries,
  mayDeleteEntries,
  type ModuleFilePath,
  type SerializedSchema,
  type Source,
  type SourcePath,
} from "@valbuild/core";
import { placedAt } from "../../../utils/placedSchema";

/**
 * What the page is told of the lists of components on it (`listLimits` in the
 * canvas protocol): the ones this person may not add to, remove from or
 * reorder.
 */
export type CanvasListLimits = {
  noAdd: SourcePath[];
  noRemove: SourcePath[];
  noMove: SourcePath[];
};

export const NO_CANVAS_LIST_LIMITS: CanvasListLimits = {
  noAdd: [],
  noRemove: [],
  noMove: [],
};

/** `schemas` as the person sees them (`AccessView.asSeenAll`). */
export function canvasListLimits(
  lists: readonly SourcePath[],
  sources: Record<ModuleFilePath, Source>,
  schemas: Record<ModuleFilePath, SerializedSchema>,
): CanvasListLimits {
  const limits: CanvasListLimits = { noAdd: [], noRemove: [], noMove: [] };
  for (const path of lists) {
    const [moduleFilePath, modulePath] =
      Internal.splitModuleFilePathAndModulePath(path);
    const root = schemas[moduleFilePath];
    const source = sources[moduleFilePath];
    // A page ahead of or behind this Studio's schemas: refused when it asks.
    if (root === undefined || source === undefined) continue;
    const list = placedAt(
      root,
      source,
      modulePath ? Internal.splitModulePath(modulePath) : [],
    );
    if (list?.schema.type !== "array") continue;
    if (list.readonly || !mayAddEntries(list.schema)) limits.noAdd.push(path);
    if (list.readonly || !mayDeleteEntries(list.schema)) {
      limits.noRemove.push(path);
    }
    if (list.readonly) limits.noMove.push(path);
  }
  return limits;
}
