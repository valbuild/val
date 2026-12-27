import {
  Internal,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import type { System } from "../stores/createSystem";
import { describePath } from "./describePath";

/**
 * What an undo step is called: the field that was edited, and what it is in.
 *
 * Without previews: a preview is the content, so it would name a heading
 * after the text the undo is about to change.
 */
export function describeUndoStep(
  system: Pick<System, "schemaStore">,
  path: SourcePath,
): { field: string; within: string | null } {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const [, root] = Internal.splitModuleFilePathAndModulePath(moduleFilePath);
  const modulePathOf = Internal.joinModuleFilePathAndModulePath(
    moduleFilePath,
    root,
  );
  let schema = system.schemaStore.get(moduleFilePath);
  const module = describePath({ path: modulePathOf, schema }).title;
  const segments = modulePath ? Internal.splitModulePath(modulePath) : [];
  let field: string | null = null;
  let page: string | null = null;
  for (const segment of segments) {
    const described = describePath({
      path: Internal.joinModuleFilePathAndModulePath(
        moduleFilePath,
        Internal.patchPathToModulePath([segment]),
      ),
      parentSchema: schema,
    });
    page ??= described.url;
    // "#2" names nothing on its own: the list it is in does.
    field =
      schema?.type === "array" && field !== null
        ? `${field} ${described.title}`
        : described.title;
    schema = childSchema(schema, segment);
  }
  if (field === null) return { field: module, within: null };
  const within = page ?? module;
  return { field, within: within === field ? null : within };
}

function childSchema(
  schema: SerializedSchema | undefined,
  key: string,
): SerializedSchema | undefined {
  switch (schema?.type) {
    case "array":
    case "record":
      return schema.item;
    case "object":
      return schema.items[key];
    case "discriminated-union":
      return schema.items.find((variant) => key in variant.items)?.items[key];
    default:
      return undefined;
  }
}
