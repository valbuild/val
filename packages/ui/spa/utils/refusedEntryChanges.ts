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
 *
 * A list inside something read-only is read-only too, whatever it says itself.
 */
export function refusedEntryChanges(
  source: Json,
  schema: SerializedSchema,
  patch: Patch,
): RefusedEntryChange[] {
  const refused: RefusedEntryChange[] = [];
  const report: Report = (action, list, at) => {
    const allowed =
      !at.readonly &&
      (action === "add"
        ? mayAddEntries(at.schema)
        : mayDeleteEntries(at.schema));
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
  let current = deepCopy(source);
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
      // Whatever it is: `null`, `0` and "" are entries like any other.
      const value = valueAt(current, op.from);
      const staysInPlace =
        op.op === "move" &&
        (samePath(op.from, op.path) ||
          (samePath(parentOf(op.from), parentOf(op.path)) &&
            at(schema, current, parentOf(op.path))?.schema.type === "array"));
      if (value !== undefined && !staysInPlace) {
        let destination = current;
        if (op.op === "move") {
          removed(schema, current, op.from, report);
          // The path is where it lands once it is gone from where it was,
          // which in an array has moved everything after it.
          const without = applyPatch(deepCopy(current), ops, [
            { op: "remove", path: op.from },
          ]);
          if (result.isErr(without)) break;
          destination = without.value;
        }
        added(schema, destination, op.path, value, report);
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
  return `The person you are working for may not make this change, so neither may you: ${each.join("; ")}. Renaming a key takes both adding and deleting. A list you replaced as a whole is compared with the one that was there entry by entry, in order: if that is not what you meant, send only the entries you add, remove and change. Changing the entries that are there, and reordering a list with "move", may still be allowed. Do not look for another way to do it: tell them.`;
}

type ListSchema = Extract<SerializedSchema, { type: "array" | "record" }>;
/** A schema where it is used: `readonly` when it, or anything around it, is. */
type Placed<S extends SerializedSchema = SerializedSchema> = {
  schema: S;
  readonly: boolean;
};
type Report = (
  action: "add" | "delete",
  list: string[],
  at: Placed<ListSchema>,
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
  const list = parent === null ? null : listOf(parent);
  if (
    parent !== null &&
    list !== null &&
    (list.schema.type === "array" ||
      !hasKey(parent.source, path[path.length - 1]))
  ) {
    report("add", listPath, list);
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
  const list = parent === null ? null : listOf(parent);
  if (list !== null) {
    report("delete", listPath, list);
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
    compare(before, before.source, value, path, report);
  }
}

/** What became of the lists in a value that was replaced by another. */
function compare(
  placed: Placed,
  before: JSONValue | undefined,
  after: JSONValue | undefined,
  path: string[],
  report: Report,
): void {
  const { schema, readonly } = placed;
  if (schema.type === "array") {
    const list = { schema, readonly };
    const had = Array.isArray(before) ? before : [];
    const has = Array.isArray(after) ? after : [];
    if (has.length > had.length) report("add", path, list);
    if (has.length < had.length) report("delete", path, list);
    for (const [index, value] of changedItems(had, has)) {
      compare(
        inside(placed, schema.item),
        had[index],
        value,
        [...path, `${index}`],
        report,
      );
    }
  } else if (schema.type === "record") {
    const list = { schema, readonly };
    const had = isKeyed(before) ? before : {};
    const has = isKeyed(after) ? after : {};
    if (Object.keys(has).some((key) => !hasKey(had, key))) {
      report("add", path, list);
    }
    for (const key of Object.keys(had)) {
      if (hasKey(has, key)) {
        compare(
          inside(placed, schema.item),
          had[key],
          has[key],
          [...path, key],
          report,
        );
      } else {
        report("delete", path, list);
      }
    }
  } else if (!isKeyed(before) || !isKeyed(after)) {
    // All of it arrived or all of it went, and the lists in it with it.
    return;
  } else if (schema.type === "object") {
    for (const key of Object.keys(schema.items)) {
      compare(
        inside(placed, schema.items[key]),
        before[key],
        after[key],
        [...path, key],
        report,
      );
    }
  } else if (schema.type === "discriminated-union") {
    // Another variant is another value, as above.
    if (before[schema.key] !== after[schema.key]) return;
    const variant = variantOf(schema, before);
    if (variant !== undefined) {
      compare(inside(placed, variant), before, after, path, report);
    }
  }
}

/**
 * The items of an array that became something else: the index each had, and
 * what it is now.
 *
 * Nothing says which item is which once a list has been replaced. The ones
 * that are still there unchanged are themselves, wherever they are; the rest
 * are paired in order. Read that way the two lists differ by exactly the
 * changes reported and by whole items added or deleted, so a replacement that
 * is let through is always one that could have been made step by step.
 */
function changedItems(
  had: JSONValue[],
  has: JSONValue[],
): [index: number, value: JSONValue][] {
  const unchanged = new Map<string, number>();
  for (const item of had) {
    const key = JSON.stringify(item);
    unchanged.set(key, (unchanged.get(key) ?? 0) + 1);
  }
  const arrived = has.filter((item) => !takeOne(unchanged, item));
  // What is left in `unchanged` are the items that are no longer there.
  const changed: [number, JSONValue][] = [];
  had.forEach((item, index) => {
    if (changed.length < arrived.length && takeOne(unchanged, item)) {
      changed.push([index, arrived[changed.length]]);
    }
  });
  return changed;
}

function takeOne(counts: Map<string, number>, item: JSONValue): boolean {
  const key = JSON.stringify(item);
  const count = counts.get(key) ?? 0;
  if (count === 0) return false;
  counts.set(key, count - 1);
  return true;
}

/**
 * What is at a path, and the schema for it.
 *
 * Not `resolvePatchPath`, which reads an array item that is `null`, `false`,
 * `0` or "" as one that is not there.
 */
function at(
  schema: SerializedSchema,
  source: JSONValue,
  path: string[],
): (Placed & { source: JSONValue }) | null {
  let placed: Placed = { schema, readonly: schema.readonly === true };
  let value: JSONValue = source;
  for (const part of path) {
    const next = childSchema(placed.schema, value, part);
    const child = valueAt(value, [part]);
    if (next === undefined || child === undefined) return null;
    placed = inside(placed, next);
    value = child;
  }
  return { ...placed, source: value };
}

function childSchema(
  schema: SerializedSchema,
  source: JSONValue,
  key: string,
): SerializedSchema | undefined {
  if (schema.type === "array" || schema.type === "record") return schema.item;
  if (schema.type === "object") return schema.items[key];
  if (schema.type === "discriminated-union") {
    return variantOf(schema, source)?.items[key];
  }
  // Nothing else holds a list.
  return undefined;
}

function variantOf(
  schema: Extract<SerializedSchema, { type: "discriminated-union" }>,
  source: JSONValue,
) {
  const tag = isKeyed(source) ? source[schema.key] : undefined;
  return schema.items.find((item) => {
    const literal = item.items[schema.key];
    return literal?.type === "literal" && literal.value === tag;
  });
}

function inside(container: Placed, schema: SerializedSchema): Placed {
  return {
    schema,
    readonly: container.readonly || schema.readonly === true,
  };
}

function listOf({ schema, readonly }: Placed): Placed<ListSchema> | null {
  return schema.type === "array" || schema.type === "record"
    ? { schema, readonly }
    : null;
}

function deepCopy(value: Json | JSONValue): JSONValue {
  return JSON.parse(JSON.stringify(value));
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
