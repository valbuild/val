import {
  Internal,
  localeLevel,
  type Json,
  type ModuleFilePath,
  type ResolvedAccess,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import { localeScopeAt } from "@valbuild/shared/internal";

/**
 * Whether this person may write at a path, as far as the language it is in
 * goes (`docs/plans/permissions.md`, "Locale scope") — or `null` when they
 * are not scoped, so a caller with many paths can skip asking at all.
 *
 * The one place the rule is applied to a path that is not the page an editor
 * has navigated to (`useLocaleAccessAt` is that one): text edited on the
 * canvas, and the assistant's writes. Both are a single field at a time, so
 * each is asked for its own path rather than inheriting the answer for the
 * page around it — which, for a record keyed by language, is every language
 * at once and so none of them.
 */
export function localeWriteCheck(
  access: ResolvedAccess,
  projectLocales: readonly string[],
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): ((path: SourcePath) => boolean) | null {
  if (
    access.kind !== "restricted" ||
    access.locales === null ||
    projectLocales.length === 0
  ) {
    return null;
  }
  return (path) => {
    const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(path);
    const schema = schemas[moduleFilePath];
    const source = sources[moduleFilePath];
    const locale =
      schema === undefined || source === undefined
        ? null
        : (localeScopeAt(path, schema, source, projectLocales)?.locale ?? null);
    return localeLevel(access, locale) === "write";
  };
}
