import type { ModuleFilePath, SerializedSchema } from "@valbuild/core";
import { sharedLabelMessage, type ExternalRegistry } from "./externalRegistry";

/**
 * Is every `.external(label, access)` module actually bound to an adapter, under
 * a label of its own?
 *
 * The compiler asks the same question at the entry points
 * (`ExternalOptionFor`), but only of what it can see: a JavaScript project, a
 * `val.modules.ts` annotated as plain `ValModules` and a registry annotated as
 * plain `ExternalRecords` all pass it with nothing bound. This is the answer
 * for all three, at startup, as a module error naming the label.
 *
 * Without it an unbound external record would read as EMPTY, and empty is a
 * legitimate state for a record, so nothing would say why the content is
 * missing.
 */
export function findExternalSetupErrors(
  schemas: ReadonlyMap<ModuleFilePath, SerializedSchema>,
  registry: ExternalRegistry | null,
): { path: ModuleFilePath; message: string }[] {
  const errors: { path: ModuleFilePath; message: string }[] = [];
  const labels = new Map<string, ModuleFilePath>();
  for (const [path, schema] of schemas) {
    if (schema.type !== "record" || schema.external === undefined) {
      continue;
    }
    const label = schema.external;
    // Said even when neither is bound: the type check is per label, so it
    // takes one adapter as the answer for both.
    const first = labels.get(label);
    if (first !== undefined) {
      errors.push({ path, message: sharedLabelMessage(label, first, path) });
      continue;
    }
    labels.set(label, path);
    if (registry === null) {
      errors.push({
        path,
        message: `'${path}' is .external("${label}"), but initValServer and the content readers were not given an \`external\` option. Pass the value modules([entry(...)]) returns, from defineExternal, as \`external\` to both.`,
      });
      continue;
    }
    if (!registry.byModule.has(path)) {
      errors.push({
        path,
        message: `'${path}' is .external("${label}"), but the \`external\` option binds no adapter for it. Add entry(<this module>, { keys, get, ... }) to the modules([ ... ]) you pass as \`external\`.`,
      });
    }
  }
  return errors;
}

/**
 * Bindings for modules this project does not register: an adapter that would
 * never be called. Not an error -- a module can be left out of
 * `val.modules.ts` on purpose for a while -- so the caller warns.
 */
export function unusedExternalBindings(
  schemas: ReadonlyMap<ModuleFilePath, SerializedSchema>,
  registry: ExternalRegistry | null,
): string[] {
  if (registry === null) {
    return [];
  }
  const unused: string[] = [];
  for (const [path, binding] of registry.byModule) {
    if (!schemas.has(path)) {
      unused.push(binding.label);
    }
  }
  return unused;
}
