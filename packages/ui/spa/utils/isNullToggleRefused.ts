import {
  mayAddEntries,
  mayDeleteEntries,
  type SerializedSchema,
} from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";

/**
 * Whether a nullable list may not be turned off, or on, by this person.
 *
 * Off is `null`, which deletes every entry it has. On is an empty list, which
 * adds none - except where the keys are part of the schema
 * (`s.record(s.enum(...), ...)`): it then starts with one entry for each.
 *
 * `source` may be a shallow one: only how many entries there are is asked.
 */
export function isNullToggleRefused(
  schema: SerializedSchema | undefined,
  source: unknown,
  emptyOf: (schema: SerializedSchema) => JSONValue,
): boolean {
  if (schema?.type !== "array" && schema?.type !== "record") {
    return false;
  }
  if (source === null) {
    return !mayAddEntries(schema) && hasEntries(emptyOf(schema));
  }
  return !mayDeleteEntries(schema) && hasEntries(source);
}

function hasEntries(value: unknown): boolean {
  return (
    typeof value === "object" && value !== null && Object.keys(value).length > 0
  );
}
