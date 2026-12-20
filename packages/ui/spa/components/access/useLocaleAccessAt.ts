import { useCallback } from "react";
import {
  Internal,
  localeLevel,
  type LocaleAccessLevel,
  type SourcePath,
} from "@valbuild/core";
import { localeScopeAt } from "@valbuild/shared/internal";
import { useAccess } from "../../hooks/useAccess";
import { useProjectLocales } from "../../hooks/useProjectLocales";
import { useValSystem } from "../../stores/react/SystemContext";
import { sameFields, useStoreValue } from "../../stores/react/useStoreValue";

export type LocaleAccessAt = {
  /** The language governing the path (`localeAt`), or `null` for none. */
  locale: string | null;
  /** What this person may do in it: `null` is nothing at all. */
  level: LocaleAccessLevel | null;
};

const UNSCOPED: LocaleAccessAt = { locale: null, level: "write" };
const NO_SUBSCRIPTION = () => () => {};

/**
 * What this person may do in the language a path is in
 * (`docs/plans/permissions.md`, "Locale scope").
 *
 * For the page an editor has navigated to, once — not per field. Only a
 * member whose entry names `locales` is scoped; for everyone else this answers
 * "write" without reading anything. Content in no language is readable and
 * not writable for a scoped member, which `localeLevel` already says.
 *
 * Read from the store's event and compared by its two fields, so a keystroke
 * renders nothing unless it moved the language — editing an object's own
 * `locale` field does.
 */
export function useLocaleAccessAt(path: SourcePath): LocaleAccessAt {
  const { access } = useAccess();
  const projectLocales = useProjectLocales();
  const val = useValSystem();
  const system = val?.system ?? null;
  const scoped =
    access.kind === "restricted" &&
    access.locales !== null &&
    projectLocales.length > 0;
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (system === null) return () => {};
      const offSources = system.sourceStore.events.on(
        "source:change",
        onChange,
      );
      const offSchemas = system.schemaStore.events.on("schema:init", onChange);
      return () => {
        offSources();
        offSchemas();
      };
    },
    [system],
  );
  const read = useCallback((): LocaleAccessAt => {
    if (!scoped || system === null) {
      return UNSCOPED;
    }
    const [moduleFilePath] = Internal.splitModuleFilePathAndModulePath(path);
    const schema = system.schemaStore.get(moduleFilePath);
    const source = system.sourceStore.moduleSource(moduleFilePath);
    const locale =
      schema === undefined || source === undefined
        ? null
        : (localeScopeAt(path, schema, source, projectLocales)?.locale ?? null);
    return { locale, level: localeLevel(access, locale) };
  }, [scoped, system, path, projectLocales, access]);
  return useStoreValue(scoped ? subscribe : NO_SUBSCRIPTION, read, {
    isSame: sameFields,
  });
}
