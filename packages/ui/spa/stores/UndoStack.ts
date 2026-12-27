import {
  Internal,
  type Json,
  type ModuleFilePath,
  type SourcePath,
} from "@valbuild/core";
import {
  applyPatch,
  deepClone,
  deepEqual,
  isNotRoot,
  JSONOps,
  type Operation,
  type Patch,
} from "@valbuild/core/patch";
import { result } from "@valbuild/core/fp";
import { sourcePathOfChild } from "@valbuild/shared/internal";
import type { PatchStore } from "./PatchStore";
import type { SourceStore } from "./SourceStore";

/** How many steps back a session remembers. */
export const UNDO_LIMIT = 200;

/** A value in a module, or that there is none. */
type Lookup = { found: true; value: Json } | { found: false };

/** One edit, and what it takes to go either way across it. */
type UndoEntry = {
  moduleFilePath: ModuleFilePath;
  forward: Patch;
  backward: Patch;
  /** Everything the edit changed is at or below this patch path. */
  scope: string[];
  /** {@link scope}, as the path a person can be shown and taken to. */
  path: SourcePath;
  before: Lookup;
  after: Lookup;
};

/** A mounted field that holds what is typed in state of its own. */
export type UndoableField = {
  path: SourcePath;
  /** Write what is typed and not written yet. */
  flush(): void;
  /** Show this value, whatever the field holds now. */
  restore(value: Json): void;
};

/**
 * - `done`: a patch was written, for an edit at `path`.
 * - `empty`: there was nothing to undo.
 * - `conflict`: somebody else changed what is at `path` since. Nothing was
 *   written, and the step is forgotten.
 */
export type UndoOutcome =
  | { status: "done"; path: SourcePath }
  | { status: "empty" }
  | { status: "conflict"; path: SourcePath };

/**
 * Undo and redo for every edit made in this Studio, in the order they were
 * made, whichever field made them.
 *
 * The ONE history: a string field and a rich text field have none of their
 * own. A field with a private history can only go back in the order things
 * happened in that field, so undoing across two of them would go back in the
 * wrong order.
 *
 * An undo WRITES: it adds a patch that reverses the edit, rather than taking
 * the edit's patch out of the chain. Later patches were made on top of it (an
 * array index means what it meant then), and it may be saved or published.
 *
 * In memory, so a reload clears it. Edits come from `writePatch`, which is
 * what every field writes through; the assistant's do not.
 */
export class UndoStack {
  private undos: UndoEntry[] = [];
  private redos: UndoEntry[] = [];
  private readonly fields = new Set<UndoableField>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly patchStore: Pick<PatchStore, "createPatch">,
    private readonly sourceStore: Pick<SourceStore, "peek">,
  ) {}

  /** Hear about it when {@link next} may have another answer. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Where the edit is that this would go back (or forward) across. */
  next(direction: "undo" | "redo"): SourcePath | null {
    const steps = direction === "undo" ? this.undos : this.redos;
    return steps.at(-1)?.path ?? null;
  }

  /** Tell the stack about a mounted field. Returns how to take it back. */
  register(field: UndoableField): () => void {
    this.fields.add(field);
    return () => {
      this.fields.delete(field);
    };
  }

  /**
   * Start recording an edit: call before its patch is created, and the
   * returned function once the patch has been applied.
   */
  begin(moduleFilePath: ModuleFilePath, patch: Patch): () => void {
    const before = this.moduleSource(moduleFilePath);
    const reversed = before === undefined ? null : reversePatch(before, patch);
    return () => {
      const source = this.moduleSource(moduleFilePath);
      if (before === undefined || source === undefined || reversed === null) {
        return;
      }
      const entry: UndoEntry = {
        moduleFilePath,
        forward: patch,
        backward: reversed.patch,
        scope: reversed.scope,
        path: sourcePathOf(moduleFilePath, before, reversed.scope),
        before: lookup(before, reversed.scope),
        after: lookup(source, reversed.scope),
      };
      // Not applied, or it changed nothing: a step nobody would see happen.
      if (sameLookup(entry.before, entry.after)) return;
      this.undos = [...this.undos, entry].slice(-UNDO_LIMIT);
      this.redos = [];
      this.changed();
    };
  }

  undo(): UndoOutcome {
    return this.step("undo");
  }

  redo(): UndoOutcome {
    return this.step("redo");
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private step(direction: "undo" | "redo"): UndoOutcome {
    const outcome = this.take(direction);
    this.changed();
    return outcome;
  }

  private take(direction: "undo" | "redo"): UndoOutcome {
    // What is typed and unwritten is the newest edit there is.
    for (const field of [...this.fields]) field.flush();
    const [from, to] =
      direction === "undo"
        ? [this.undos, this.redos]
        : [this.redos, this.undos];
    for (;;) {
      const entry = from.pop();
      if (entry === undefined) return { status: "empty" };
      const { path } = entry;
      const [expected, target, patch] =
        direction === "undo"
          ? [entry.after, entry.before, entry.backward]
          : [entry.before, entry.after, entry.forward];
      const source = this.moduleSource(entry.moduleFilePath);
      if (source === undefined) return { status: "conflict", path };
      const current = lookup(source, entry.scope);
      // Already there, because the edit was discarded in Review.
      if (sameLookup(current, target)) continue;
      if (!sameLookup(current, expected)) return { status: "conflict", path };
      // Applied before this returns: only a patch with files waits.
      void this.patchStore.createPatch(entry.moduleFilePath, patch);
      to.push(entry);
      this.restoreFields(entry.moduleFilePath);
      return { status: "done", path };
    }
  }

  /**
   * Hand the fields of a module their values.
   *
   * Waking them is not enough. A text field is not woken by its own edits, so
   * the last value it READ is the one from before them -- which is what an
   * undo puts back, and React sees nothing to render.
   */
  private restoreFields(moduleFilePath: ModuleFilePath): void {
    for (const field of [...this.fields]) {
      const [fieldModule] = Internal.splitModuleFilePathAndModulePath(
        field.path,
      );
      if (fieldModule !== moduleFilePath) continue;
      const peek = this.sourceStore.peek(field.path);
      if (peek.status === "ready") field.restore(peek.data);
    }
  }

  private moduleSource(moduleFilePath: ModuleFilePath): Json | undefined {
    const [, root] = Internal.splitModuleFilePathAndModulePath(moduleFilePath);
    const peek = this.sourceStore.peek(
      Internal.joinModuleFilePathAndModulePath(moduleFilePath, root),
    );
    return peek.status === "ready" ? peek.data : undefined;
  }
}

const ops = new JSONOps();

/**
 * The patch that takes `patch` back, given what the module was before it, or
 * `null` for one that cannot be taken back this way: one that carries files,
 * or that removes a `.jsonValues()` entry nobody has loaded.
 */
export function reversePatch(
  before: Json,
  patch: Patch,
): { patch: Patch; scope: string[] } | null {
  const reversed: Operation[] = [];
  let scope: string[] | null = null;
  let doc = before;
  for (const [index, op] of patch.entries()) {
    const one = reverseOp(doc, op);
    if (one === null) return null;
    reversed.unshift(...one.ops);
    if (one.scope !== null) {
      scope = scope === null ? one.scope : commonPrefix(scope, one.scope);
    }
    // Copied only for a patch of several ops: typing is one, and a copy of
    // the module per write is what a keystroke cannot wait for.
    if (index < patch.length - 1) {
      const next = applyPatch(deepClone(doc), ops, [
        // Its own copy of the value: the ops after it change it in place.
        "value" in op ? { ...op, value: deepClone(op.value) } : op,
      ]);
      if (result.isErr(next)) return null;
      doc = next.value;
    }
  }
  return scope === null ? null : { patch: reversed, scope };
}

function reverseOp(
  doc: Json,
  op: Operation,
): { ops: Operation[]; scope: string[] | null } | null {
  switch (op.op) {
    case "test":
      return { ops: [], scope: null };
    case "file":
      return null;
    case "replace": {
      const old = lookup(doc, op.path);
      if (!old.found || holdsUnloaded(old.value)) return null;
      return {
        ops: [{ op: "replace", path: op.path, value: deepClone(old.value) }],
        scope: op.path,
      };
    }
    case "remove": {
      const old = lookup(doc, op.path);
      if (!old.found || holdsUnloaded(old.value)) return null;
      return {
        ops: [{ op: "add", path: op.path, value: deepClone(old.value) }],
        scope: scopeOf(doc, op.path),
      };
    }
    case "add":
    case "copy": {
      const { path } = op;
      if (!isNotRoot(path)) return null;
      const list = lookup(doc, path.slice(0, -1));
      if (list.found && Array.isArray(list.value)) {
        const at = path[path.length - 1];
        const index = at === "-" ? String(list.value.length) : at;
        const [first, ...rest] = [...path.slice(0, -1), index];
        return {
          ops: [{ op: "remove", path: [first, ...rest] }],
          scope: path.slice(0, -1),
        };
      }
      const old = lookup(doc, path);
      if (old.found && holdsUnloaded(old.value)) return null;
      return {
        ops: old.found
          ? [{ op: "replace", path, value: deepClone(old.value) }]
          : [{ op: "remove", path }],
        scope: path,
      };
    }
    case "move": {
      const { path } = op;
      if (!isNotRoot(path) || path[path.length - 1] === "-") return null;
      const into = lookup(doc, path.slice(0, -1));
      const isList = into.found && Array.isArray(into.value);
      // Over a key that is taken, which would have to be put back too.
      if (!isList && lookup(doc, path).found) return null;
      return {
        ops: [{ op: "move", from: path, path: op.from }],
        scope: commonPrefix(scopeOf(doc, op.from), scopeOf(doc, path)),
      };
    }
  }
}

/** What an op at `path` changes: the whole list for an item, since it shifts. */
function scopeOf(doc: Json, path: string[]): string[] {
  const parent = lookup(doc, path.slice(0, -1));
  return parent.found && Array.isArray(parent.value) ? path.slice(0, -1) : path;
}

function commonPrefix(a: string[], b: string[]): string[] {
  let length = 0;
  while (length < a.length && length < b.length && a[length] === b[length]) {
    length++;
  }
  return a.slice(0, length);
}

/**
 * Quoted by what holds each key rather than by how the key looks: a record's
 * key can be `"0"`, and an index cannot.
 */
function sourcePathOf(
  moduleFilePath: ModuleFilePath,
  doc: Json,
  path: string[],
): SourcePath {
  const [, root] = Internal.splitModuleFilePathAndModulePath(moduleFilePath);
  let at = Internal.joinModuleFilePathAndModulePath(moduleFilePath, root);
  for (const [index, key] of path.entries()) {
    const parent = lookup(doc, path.slice(0, index));
    at = sourcePathOfChild(
      at,
      parent.found && Array.isArray(parent.value) ? Number(key) : key,
    );
  }
  return at;
}

function lookup(doc: Json, path: string[]): Lookup {
  let value: Json = doc;
  for (const key of path) {
    if (value === null || typeof value !== "object") return { found: false };
    const child: PropertyDescriptor | undefined =
      Object.getOwnPropertyDescriptor(value, key);
    if (child === undefined || child.value === undefined) {
      return { found: false };
    }
    value = child.value;
  }
  return { found: true, value };
}

function sameLookup(a: Lookup, b: Lookup): boolean {
  if (!a.found || !b.found) return a.found === b.found;
  return (
    a.value === b.value ||
    deepEqual(withoutPatchIds(a.value), withoutPatchIds(b.value))
  );
}

/** A file's `patch_id` goes when it is published, which is not an edit. */
function withoutPatchIds(value: Json): Json {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(withoutPatchIds);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== "patch_id")
      .map(([key, child]) => [key, withoutPatchIds(child)]),
  );
}

/** A `.jsonValues()` entry that is still a marker, here or further in. */
function holdsUnloaded(value: Json): boolean {
  if (value === null || typeof value !== "object") return false;
  if (Internal.isJson(value)) return true;
  return Object.values(value).some((child) => holdsUnloaded(child));
}
