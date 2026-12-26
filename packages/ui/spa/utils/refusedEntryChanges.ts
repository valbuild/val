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
  deepClone,
  JSONOps,
  type JSONValue,
  type Patch,
} from "@valbuild/core/patch";
import {
  hasKey,
  inside,
  isKeyed,
  placedAt,
  valueAt,
  variantOf,
  type Placed,
} from "./placedSchema";

/**
 * An entry a patch would add to, delete from, or move within, a list that does
 * not take it.
 */
export type RefusedEntryChange = {
  action: "add" | "delete" | "move";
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
 * A list inside something read-only is read-only too, whatever it says itself,
 * and a read-only list is not reordered either: `.allow()` never says that.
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
      (action === "move" ||
        (action === "add"
          ? mayAddEntries(at.schema)
          : mayDeleteEntries(at.schema)));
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
  for (const given of patch) {
    // Bytes for a file; the entry they belong to is another op.
    if (given.op === "file" || given.op === "test") continue;
    // Applying an op puts its own value in the document, where the ops after
    // it would change it, and the caller still has the patch to make.
    const op =
      given.op === "add" || given.op === "replace"
        ? { ...given, value: deepClone(given.value) }
        : given;
    if (op.op === "replace") {
      replaced(schema, current, op.path, op.value, report);
    } else if (op.op === "add") {
      added(schema, current, op.path, op.value, report);
    } else if (op.op === "remove") {
      removed(schema, current, op.path, report);
    } else {
      // Whatever it is: `null`, `0` and "" are entries like any other.
      const value = valueAt(current, op.from);
      const parent = placedAt(schema, current, parentOf(op.path));
      const isReordering =
        op.op === "move" &&
        parent?.schema.type === "array" &&
        samePath(parentOf(op.from), parentOf(op.path));
      if (isReordering) {
        const list = listOf(parent);
        if (list !== null) report("move", parentOf(op.path), list);
      } else if (value !== undefined && !samePath(op.from, op.path)) {
        let destination = current;
        if (op.op === "move") {
          removed(schema, current, op.from, report);
          // The path is where it lands once it is gone from where it was,
          // which in an array has moved everything after it.
          const without = applyPatch(deepClone(current), ops, [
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
      : action === "delete"
        ? `entries may not be deleted from ${path}`
        : `${path} is read-only, so it may not be reordered`;
  });
  return `The person you are working for may not make this change, so neither may you: ${each.join("; ")}. Renaming a key takes both adding and deleting. A list you replaced as a whole is compared with the one that was there entry by entry, in order: if that is not what you meant, send only the entries you add, remove and change. Changing the entries that are there, and reordering a list with "move", may still be allowed. Do not look for another way to do it: tell them.`;
}

type ListSchema = Extract<SerializedSchema, { type: "array" | "record" }>;
type Report = (
  action: RefusedEntryChange["action"],
  list: string[],
  at: Placed<ListSchema>,
) => void;

function added(
  schema: SerializedSchema,
  source: Json,
  path: string[],
  value: Json,
  report: Report,
): void {
  const listPath = parentOf(path);
  const parent = path.length === 0 ? null : placedAt(schema, source, listPath);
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
  source: Json,
  path: string[],
  report: Report,
): void {
  const listPath = parentOf(path);
  const parent = path.length === 0 ? null : placedAt(schema, source, listPath);
  const list = parent === null ? null : listOf(parent);
  if (list !== null) {
    report("delete", listPath, list);
  } else {
    replaced(schema, source, path, null, report);
  }
}

function replaced(
  schema: SerializedSchema,
  source: Json,
  path: string[],
  value: Json,
  report: Report,
): void {
  const before = placedAt(schema, source, path);
  if (before !== null) {
    compare(before, before.source, value, path, report);
  }
}

/** What became of the lists in a value that was replaced by another. */
function compare(
  placed: Placed,
  before: Json | undefined,
  after: Json | undefined,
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
  had: Json[],
  has: Json[],
): [index: number, value: Json][] {
  const unchanged = new Map<string, number>();
  for (const item of had) {
    const key = JSON.stringify(item);
    unchanged.set(key, (unchanged.get(key) ?? 0) + 1);
  }
  const arrived = has.filter((item) => !takeOne(unchanged, item));
  // What is left in `unchanged` are the items that are no longer there.
  const changed: [number, Json][] = [];
  had.forEach((item, index) => {
    if (changed.length < arrived.length && takeOne(unchanged, item)) {
      changed.push([index, arrived[changed.length]]);
    }
  });
  return changed;
}

function takeOne(counts: Map<string, number>, item: Json): boolean {
  const key = JSON.stringify(item);
  const count = counts.get(key) ?? 0;
  if (count === 0) return false;
  counts.set(key, count - 1);
  return true;
}

function listOf({ schema, readonly }: Placed): Placed<ListSchema> | null {
  return schema.type === "array" || schema.type === "record"
    ? { schema, readonly }
    : null;
}

function parentOf(path: string[]): string[] {
  return path.slice(0, -1);
}

function samePath(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((part, index) => part === b[index]);
}
