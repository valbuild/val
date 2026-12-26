import { mayDeleteEntries, type SerializedSchema } from "@valbuild/core";

/**
 * Whether this value is a list with entries in it that this person may not
 * delete, so it cannot be cleared to `null` either: that takes them all.
 *
 * `source` may be a shallow one: only how many entries there are is asked.
 */
export function keepsEntries(
  schema: SerializedSchema | undefined,
  source: unknown,
): boolean {
  if (schema === undefined) {
    return false;
  }
  if (schema.type !== "array" && schema.type !== "record") {
    return false;
  }
  return (
    typeof source === "object" &&
    source !== null &&
    Object.keys(source).length > 0 &&
    !mayDeleteEntries(schema)
  );
}
