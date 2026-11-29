/**
 * The value at `path` in a module's source, for `get_source`'s `path`: the
 * same path arrays `create_patch` takes, so a part of a module too big to
 * read whole can be read, and patched, by the one path. No path is the
 * whole source.
 */
export type ValueAtPath =
  | { status: "found"; value: unknown }
  | { status: "invalid"; message: string };

export function valueAtPath(source: unknown, path: unknown): ValueAtPath {
  if (path === undefined || path === null) {
    return { status: "found", value: source };
  }
  if (!Array.isArray(path) || !path.every((p) => typeof p === "string")) {
    return {
      status: "invalid",
      message:
        "path must be a list of keys and indexes as strings, as create_patch's path is, e.g. ['posts', '3', 'title'].",
    };
  }
  let value: unknown = source;
  for (let depth = 0; depth < path.length; depth++) {
    const segment: string = path[depth];
    const found = childOf(value, segment);
    if (found === undefined) {
      const there = path.slice(0, depth);
      return {
        status: "invalid",
        message:
          `There is nothing at ${JSON.stringify(path.slice(0, depth + 1))} in this module: ` +
          (there.length === 0
            ? "read it without a path to see its keys."
            : `read path ${JSON.stringify(there)} to see what is there.`),
      };
    }
    value = found.value;
  }
  return { status: "found", value };
}

/** One of `create_patch`'s operations, as far as its path goes. */
type PatchPathOp = {
  op: string;
  path: readonly string[];
  value?: unknown;
  from?: readonly string[];
};

/**
 * Why a patch's path is not there, for the assistant: the first operation
 * whose path leads nowhere, the step that is missing, and the keys that are
 * at that place instead. Null when every path is there.
 *
 * The patch engines answer such a patch with "Path refers to non-existing
 * object/array" and nothing else, which leaves a model to guess -- and the
 * guess that is most often wrong is a page module's: a record keyed by the
 * page's URL, whose key the model leaves out. With the keys in the answer it
 * can put it in without reading the module first.
 *
 * The operations are applied in order to a copy of the source, as the
 * engines apply them, so a path that an earlier operation made is there. An
 * `add` needs only its parent: the last step is what it adds. Past an
 * operation other than replace, add or remove (`move`, `copy`, `test`, which
 * read `from` or nothing) the copy is not followed, and there is no hint.
 */
export function patchPathHint(
  source: unknown,
  patch: readonly PatchPathOp[],
): string | null {
  let doc: unknown = source === undefined ? undefined : structuredClone(source);
  for (const operation of patch) {
    if (
      operation.op !== "replace" &&
      operation.op !== "add" &&
      operation.op !== "remove"
    ) {
      return null;
    }
    const path =
      operation.op === "add" ? operation.path.slice(0, -1) : operation.path;
    let value: unknown = doc;
    for (let depth = 0; depth < path.length; depth++) {
      const found = childOf(value, path[depth]);
      if (found === undefined) {
        const missing = JSON.stringify(path.slice(0, depth + 1));
        const there = keysOf(value);
        return (
          `There is nothing at ${missing} in this module` +
          (there === null
            ? "."
            : there.length === 0
              ? `: ${JSON.stringify(path.slice(0, depth))} is empty.`
              : `. The keys at ${JSON.stringify(path.slice(0, depth))} are ${there}.`)
        );
      }
      value = found.value;
    }
    doc = applied(doc, operation);
  }
  return null;
}

/**
 * `doc` with `operation` applied, where its path is known to be there: the
 * next operation is checked on it. In place, on the copy `patchPathHint`
 * made.
 */
function applied(doc: unknown, operation: PatchPathOp): unknown {
  if (operation.path.length === 0) {
    return operation.op === "remove" ? undefined : operation.value;
  }
  let parent: unknown = doc;
  for (const segment of operation.path.slice(0, -1)) {
    parent = childOf(parent, segment)?.value;
  }
  const key = operation.path[operation.path.length - 1];
  if (Array.isArray(parent)) {
    const index = key === "-" ? parent.length : Number(key);
    if (operation.op === "add") parent.splice(index, 0, operation.value);
    else if (operation.op === "remove") parent.splice(index, 1);
    else parent[index] = operation.value;
  } else if (isRecord(parent)) {
    if (operation.op === "remove") delete parent[key];
    else parent[key] = operation.value;
  }
  return doc;
}

/** What can be stepped into from `value`, as a path segment: at most 20. */
function keysOf(value: unknown): string | null {
  if (Array.isArray(value)) {
    return value.length === 0
      ? ""
      : `the indexes "0" to "${String(value.length - 1)}"`;
  }
  if (!isRecord(value)) return null;
  const keys = Object.keys(value);
  if (keys.length === 0) return "";
  const shown = keys.slice(0, 20).map((key) => JSON.stringify(key));
  return keys.length > 20
    ? `${shown.join(", ")} and ${String(keys.length - 20)} more`
    : shown.join(", ");
}

function childOf(
  value: unknown,
  segment: string,
): { value: unknown } | undefined {
  if (Array.isArray(value)) {
    // Only a canonical index: "", "1.0" and " 1" are numbers to `Number`,
    // and would read an item nobody named.
    if (!/^(0|[1-9][0-9]*)$/.test(segment)) return undefined;
    const index = Number(segment);
    if (index >= value.length) return undefined;
    return { value: value[index] };
  }
  if (isRecord(value) && Object.prototype.hasOwnProperty.call(value, segment)) {
    return { value: value[segment] };
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
