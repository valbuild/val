import {
  Internal,
  mayAddEntries,
  mayDeleteEntries,
  type ModuleFilePath,
  type SerializedSchema,
  type Source,
  type SourcePath,
} from "@valbuild/core";
import { resolvePatchPath } from "../../../resolvePatchPath";

/**
 * What the page is told of the lists of components on it (`listLimits` in the
 * canvas protocol): the ones this person may not add to, or remove from.
 */
export type CanvasListLimits = {
  noAdd: SourcePath[];
  noRemove: SourcePath[];
};

export const NO_CANVAS_LIST_LIMITS: CanvasListLimits = {
  noAdd: [],
  noRemove: [],
};

/** `schemas` as the person sees them (`AccessView.asSeenAll`). */
export function canvasListLimits(
  lists: readonly SourcePath[],
  sources: Record<ModuleFilePath, Source>,
  schemas: Record<ModuleFilePath, SerializedSchema>,
): CanvasListLimits {
  const limits: CanvasListLimits = { noAdd: [], noRemove: [] };
  for (const path of lists) {
    const [moduleFilePath, modulePath] =
      Internal.splitModuleFilePathAndModulePath(path);
    const root = schemas[moduleFilePath];
    const resolved = modulePath
      ? resolvePatchPath(
          Internal.splitModulePath(modulePath),
          root,
          sources[moduleFilePath],
        )
      : null;
    const schema =
      resolved === null ? root : resolved.success ? resolved.schema : undefined;
    // A page ahead of or behind this Studio's schemas: refused when it asks.
    if (schema?.type !== "array") continue;
    // A list inside something read-only is read-only too.
    const readonly =
      resolved?.success === true &&
      resolved.allResolved.some((part) => part.schema.readonly === true);
    if (readonly || !mayAddEntries(schema)) limits.noAdd.push(path);
    if (readonly || !mayDeleteEntries(schema)) limits.noRemove.push(path);
  }
  return limits;
}
