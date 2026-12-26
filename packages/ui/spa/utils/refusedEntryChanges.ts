import {
  Internal,
  mayAddEntries,
  mayDeleteEntries,
  type Json,
  type ModuleFilePath,
  type SerializedSchema,
} from "@valbuild/core";
import { result } from "@valbuild/core/fp";
import {
  applyPatch,
  JSONOps,
  type JSONValue,
  type Patch,
} from "@valbuild/core/patch";
import { resolvePatchPath } from "../resolvePatchPath";

/** An entry a patch would add to, or delete from, a list that does not take it. */
export type RefusedEntryChange = {
  action: "add" | "delete";
  /** The patch path of the list. */
  list: string[];
};

const ops = new JSONOps();

/**
 * What a patch would add or delete that `.allow()` or `.readonly()` on the
 * list says this person may not.
 *
 * For the writers that make a patch of their own rather than from a button
 * the Studio could leave out: the assistant, and an edit asked for on the
 * page. `schema` is the module's as the person sees it.
 *
 * An op is judged by what it does to a list, not by its name: `replace` of a
 * whole record with one that lacks a key deletes that entry. Moving an item
 * within its array is a change, and so is anything done to what is AROUND a
 * list: a whole entry goes with the lists in it, if the entry may go.
 */
export function refusedEntryChanges(
  source: Json,
  schema: SerializedSchema,
  patch: Patch,
): RefusedEntryChange[] {
  const refused: RefusedEntryChange[] = [];
  const report: Report = (action, list, listSchema) => {
    const allowed =
      action === "add"
        ? mayAddEntries(listSchema)
        : mayDeleteEntries(listSchema);
    if (
      !allowed &&
      !refused.some(
        (other) => other.action === action && samePath(other.list, list),
      )
    ) {
      refused.push({ action, list });
    }
  };
  // A copy, which the ops below are applied to
  let current: JSONValue = JSON.parse(JSON.stringify(source));
  for (const op of patch) {
    // Bytes for a file; the entry they belong to is another op.
    if (op.op === "file" || op.op === "test") continue;
    if (op.op === "replace") {
      replaced(schema, current, op.path, op.value, report);
    } else if (op.op === "add") {
      added(schema, current, op.path, op.value, report);
    } else if (op.op === "remove") {
      removed(schema, current, op.path, report);
    } else {
      const from = at(schema, current, op.from);
      const sameArray =
        op.op === "move" &&
        samePath(parentOf(op.from), parentOf(op.path)) &&
        at(schema, current, parentOf(op.path))?.schema.type === "array";
      if (from !== null && !sameArray) {
        if (op.op === "move") removed(schema, current, op.from, report);
        added(schema, current, op.path, from.source, report);
      }
    }
    const next = applyPatch(current, ops, [op]);
    // Not a patch that can be made at all, which its writer is told anyway.
    if (result.isErr(next)) break;
    current = next.value;
  }
  return refused;
}

/** {@link refusedEntryChanges} as the assistant is told it. */
export function refusedEntryChangesMessage(
  moduleFilePath: ModuleFilePath,
  refused: readonly RefusedEntryChange[],
): string {
  const each = refused.map(({ action, list }) => {
    const path = Internal.joinModuleFilePathAndModulePath(
      moduleFilePath,
      Internal.patchPathToModulePath(list),
    );
    return action === "add"
      ? `entries may not be added to ${path}`
      : `entries may not be deleted from ${path}`;
  });
  return `The person you are working for may not make this change, so neither may you: ${each.join("; ")}. Renaming a key takes both adding and deleting. Changing the entries that are there, and reordering a list with "move", may still be allowed. Do not look for another way to do it: tell them.`;
}

type ListSchema = Extract<SerializedSchema, { type: "array" | "record" }>;
type Report = (
  action: "add" | "delete",
  list: string[],
  schema: ListSchema,
) => void;

function added(
  schema: SerializedSchema,
  source: JSONValue,
  path: string[],
  value: JSONValue,
  report: Report,
): void {
  const listPath = parentOf(path);
  const parent = path.length === 0 ? null : at(schema, source, listPath);
  if (parent?.schema.type === "array") {
    report("add", listPath, parent.schema);
  } else if (
    parent?.schema.type === "record" &&
    !hasKey(parent.source, path[path.length - 1])
  ) {
    report("add", listPath, parent.schema);
  } else {
    // Over something that is there already, or a field of an object.
    replaced(schema, source, path, value, report);
  }
}

function removed(
  schema: SerializedSchema,
  source: JSONValue,
  path: string[],
  report: Report,
): void {
  const listPath = parentOf(path);
  const parent = path.length === 0 ? null : at(schema, source, listPath);
  if (parent?.schema.type === "array" || parent?.schema.type === "record") {
    report("delete", listPath, parent.schema);
  } else {
    replaced(schema, source, path, null, report);
  }
}

function replaced(
  schema: SerializedSchema,
  source: JSONValue,
  path: string[],
  value: JSONValue,
  report: Report,
): void {
  const before = at(schema, source, path);
  if (before !== null) {
    compare(before.schema, before.source, value, path, report);
  }
}

/** What became of the lists in a value that was replaced by another. */
function compare(
  schema: SerializedSchema,
  before: JSONValue | undefined,
  after: JSONValue | undefined,
  path: string[],
  report: Report,
): void {
  if (schema.type === "array") {
    const had = Array.isArray(before) ? before : [];
    const has = Array.isArray(after) ? after : [];
    if (has.length > had.length) report("add", path, schema);
    if (has.length < had.length) report("delete", path, schema);
    // With entries gone or arrived, an index is no longer the same entry.
    if (has.length === had.length) {
      had.forEach((item, index) =>
        compare(schema.item, item, has[index], [...path, `${index}`], report),
      );
    }
  } else if (schema.type === "record") {
    const had = isKeyed(before) ? before : {};
    const has = isKeyed(after) ? after : {};
    if (Object.keys(has).some((key) => !hasKey(had, key))) {
      report("add", path, schema);
    }
    for (const key of Object.keys(had)) {
      if (hasKey(has, key)) {
        compare(schema.item, had[key], has[key], [...path, key], report);
      } else {
        report("delete", path, schema);
      }
    }
  } else if (!isKeyed(before) || !isKeyed(after)) {
    // All of it arrived or all of it went, and the lists in it with it.
    return;
  } else if (schema.type === "object") {
    for (const key of Object.keys(schema.items)) {
      compare(
        schema.items[key],
        before[key],
        after[key],
        [...path, key],
        report,
      );
    }
  } else if (schema.type === "discriminated-union") {
    const tag = before[schema.key];
    // Another variant is another value, as above.
    if (tag !== after[schema.key]) return;
    const variant = schema.items.find((item) => {
      const literal = item.items[schema.key];
      return literal?.type === "literal" && literal.value === tag;
    });
    if (variant !== undefined) {
      compare(variant, before, after, path, report);
    }
  }
}

function at(
  schema: SerializedSchema,
  source: JSONValue,
  path: string[],
): { schema: SerializedSchema; source: JSONValue } | null {
  if (path.length === 0) {
    return { schema, source };
  }
  const resolved = resolvePatchPath(path, schema, source);
  const value = valueAt(source, path);
  return resolved.success && value !== undefined
    ? { schema: resolved.schema, source: value }
    : null;
}

function valueAt(source: JSONValue, path: string[]): JSONValue | undefined {
  let value: JSONValue | undefined = source;
  for (const part of path) {
    value = Array.isArray(value)
      ? value[Number(part)]
      : isKeyed(value) && hasKey(value, part)
        ? value[part]
        : undefined;
  }
  return value;
}

function parentOf(path: string[]): string[] {
  return path.slice(0, -1);
}

function samePath(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((part, index) => part === b[index]);
}

function isKeyed(
  value: JSONValue | undefined,
): value is { [key: string]: JSONValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasKey(value: JSONValue, key: string): boolean {
  return isKeyed(value) && Object.prototype.hasOwnProperty.call(value, key);
}
