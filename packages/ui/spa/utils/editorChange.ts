import type {
  Json,
  SerializedObjectSchema,
  SerializedSchema,
} from "@valbuild/core";
import type { JSONValue, Patch } from "@valbuild/core/patch";
import {
  explainStructuralErrors,
  structuralErrorsOfRestore,
} from "../history/restoreValidity";
import { sameDeep } from "../stores/react/useStoreValue";
import { fixCapitalization } from "./fixCapitalization";

/**
 * What an editor component handed to `onChange`, as the patch that saves it.
 *
 * - Only the fields that differ are written, one op each, so two people who
 *   change different fields of one object both keep what they wrote.
 * - A value that does not FIT is refused: a field that is missing, unknown,
 *   or of another type. One that merely breaks a rule (too short, not a known
 *   key) is saved and shown as an error, as it is when typed in a field.
 * - A field someone may not change is refused even here, since the component
 *   was given the whole object. A field that is `.readonly()` for EVERYONE is
 *   not: that is how a schema says "the component writes this, not a person",
 *   for an id or a price that came from the service.
 */
export function patchOfEditorChange({
  schema,
  patchPath,
  current,
  next,
}: {
  /** The object's schema as this person sees it. */
  schema: SerializedObjectSchema;
  patchPath: string[];
  current: Json | undefined;
  next: unknown;
}): { status: "ok"; patch: Patch } | { status: "error"; message: string } {
  if (!isJson(next)) {
    return refuse("The value is not JSON, so it cannot be saved.");
  }
  if (next === null || !isObject(current)) {
    // The object itself comes or goes
    const misfit = misfitOf(schema, next, []);
    if (misfit !== null) return refuse(misfit);
    const locked = Object.entries(schema.items).find(([, item]) =>
      isLocked(item),
    );
    if (locked) return refuse(mayNot(locked[0]));
    return {
      status: "ok",
      patch: sameDeep(current, next)
        ? []
        : [{ op: "replace", path: patchPath, value: next }],
    };
  }
  if (!isObject(next)) {
    return refuse("Expected an object with the fields of this one.");
  }
  const unknown = Object.keys(next).find((key) => !(key in schema.items));
  if (unknown !== undefined) {
    return refuse(
      `The schema has no field called '${unknown}'. Its fields are: ${Object.keys(schema.items).join(", ")}.`,
    );
  }
  const patch: Patch = [];
  for (const [key, item] of Object.entries(schema.items)) {
    const value = next[key];
    if (sameDeep(current[key], value)) continue;
    if (value === undefined) {
      return refuse(
        `'${key}' is missing. Pass the whole object: { ...value, … }.`,
      );
    }
    if (isLocked(item)) return refuse(mayNot(key));
    const misfit = misfitOf(item, value, [key]);
    if (misfit !== null) return refuse(misfit);
    patch.push({
      // A field added to the schema after this content was written is not there
      op: key in current ? "replace" : "add",
      path: [...patchPath, key],
      value,
    });
  }
  return { status: "ok", patch };
}

function refuse(message: string): { status: "error"; message: string } {
  return { status: "error", message };
}

function mayNot(key: string): string {
  return `You may not change "${fixCapitalization(key)}". Ask someone who manages access in the settings.`;
}

/** Read-only, or not shown, because of WHO this is. */
function isLocked(schema: SerializedSchema): boolean {
  return (
    (schema.readonly === true && schema.readonlyUnless !== undefined) ||
    (schema.hidden === true && schema.hiddenUnless !== undefined)
  );
}

/** Why `value` cannot BE this field, or `null`. Looks inside objects too. */
function misfitOf(
  schema: SerializedSchema,
  value: JSONValue,
  at: string[],
): string | null {
  const errors = structuralErrorsOfRestore(schema, value);
  if (errors.length > 0) {
    const where = at.length > 0 ? `'${at.join(".")}': ` : "";
    return `${where}${explainStructuralErrors(errors)}`;
  }
  if (schema.type === "object" && isObject(value)) {
    for (const [key, item] of Object.entries(schema.items)) {
      const inner = value[key];
      // A missing one was reported above, as its object's
      const misfit =
        inner === undefined ? null : misfitOf(item, inner, [...at, key]);
      if (misfit !== null) return misfit;
    }
  }
  return null;
}

function isObject(value: unknown): value is Record<string, JSONValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** It crossed a `postMessage`, which carries dates, maps and `undefined` too. */
function isJson(value: unknown): value is JSONValue {
  if (value === null) return true;
  switch (typeof value) {
    case "string":
    case "boolean":
      return true;
    case "number":
      return Number.isFinite(value);
    case "object": {
      if (Array.isArray(value)) return value.every(isJson);
      const proto: unknown = Object.getPrototypeOf(value);
      return (
        (proto === Object.prototype || proto === null) &&
        // `undefined` for an optional field is how a component leaves it out:
        // reported as missing, by name, rather than as "not JSON"
        Object.values(value).every((v) => v === undefined || isJson(v))
      );
    }
    default:
      return false;
  }
}
