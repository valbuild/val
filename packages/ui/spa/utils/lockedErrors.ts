import {
  Internal,
  type Json,
  type ModuleFilePath,
  type SerializedSchema,
  type SourcePath,
  type ValidationError,
} from "@valbuild/core";

/**
 * Why nobody here can fix an error: the field is hidden or read-only for
 * this person.
 *
 * - `schema`: plain `.hidden()` / `.readonly()`. Nobody can change it in the
 *   Studio; a developer changes it in code.
 * - `permission`: locked by `{ unless }`. Someone holding ALL of
 *   `permissions` can.
 */
export type LockedReason =
  | { kind: "schema" }
  | { kind: "permission"; permissions: string[] };

export type LockedError = {
  path: SourcePath;
  errors: ValidationError[];
  reason: LockedReason;
};

/**
 * Writing where you are: the site, a proposal, the settings. These make a
 * whole module read-only for someone, and an error there is one the person
 * who made the change can fix, so it still blocks: only a FIELD's own lock
 * makes its errors somebody else's. Shared with `AccessLock`, which names a
 * field's own lock and leaves these to the page's note for the same reason.
 */
export const WRITE_WHERE_YOU_ARE: ReadonlySet<string> = new Set([
  "val:main:write",
  "val:proposal:write",
  "val:settings:write",
]);

/**
 * The errors a publish waits for, and the ones it does not: errors in a
 * field this person cannot change (`docs/plans/permissions.md`, "Errors in
 * fields you cannot change").
 *
 * A field is locked when a node on its way from the module's root is hidden
 * or read-only in `schemas`, which are the schemas AS THIS PERSON SEES THEM
 * (`AccessView.asSeenAll`; the raw schemas for someone unrestricted, where
 * only plain `.hidden()` / `.readonly()` lock anything). The root's own
 * `hidden` does not count: on a module it means "not in the nav", and its
 * fields are as editable as any.
 *
 * Blocking on such an error refused a publish nobody at the keyboard could
 * unblock: the field is not on screen, or cannot be typed in. The error is
 * still shown, with who can fix it (`LockedErrors`).
 *
 * Nor does a plain lock on a field that a component for editors writes
 * ({@link isWrittenByEditor}): it is hidden because the component is how it is
 * changed, so whoever has the component in front of them can fix it.
 *
 * A path that cannot be resolved -- a schema that changed under it, an entry
 * not loaded -- is treated as editable, so it blocks as it always did.
 */
export function partitionLockedErrors<P extends SourcePath>(
  errors: Record<P, ValidationError[]>,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): {
  blocking: Record<SourcePath, ValidationError[]>;
  locked: LockedError[];
} {
  const blocking: Record<SourcePath, ValidationError[]> = {};
  const locked: LockedError[] = [];
  for (const path in errors) {
    const pathErrors = errors[path];
    const reason = lockedReasonAt(path, schemas, sources);
    if (reason === null) {
      blocking[path] = pathErrors;
    } else {
      locked.push({ path, errors: pathErrors, reason });
    }
  }
  return { blocking, locked };
}

/**
 * Whether what is in this object is written by its component for editors,
 * `.render({ as: "component", editor })`, which may write a field that is
 * hidden or read-only for everyone (`patchOfEditorChange`).
 */
export function isWrittenByEditor(schema: SerializedSchema): boolean {
  return schema.type === "object" && schema.editor?.shows === "editor";
}

/** Why the field at `path` is locked for this person, or `null` if it is not. */
export function lockedReasonAt(
  path: SourcePath,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): LockedReason | null {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const root = schemas[moduleFilePath];
  if (root === undefined) {
    return null;
  }
  const { along } = schemasAlong(
    root,
    sources[moduleFilePath],
    modulePath === "" ? [] : Internal.splitModulePath(modulePath),
  );
  let plain = false;
  let written = false;
  const permissions = new Set<string>();
  along.forEach((node, depth) => {
    written ||= depth > 0 && isWrittenByEditor(along[depth - 1]);
    if (node.hidden === true && depth > 0) {
      if (node.hiddenUnless === undefined) {
        plain ||= !written;
      } else {
        for (const p of node.hiddenUnless) permissions.add(p);
      }
    }
    if (node.readonly === true) {
      if (node.readonlyUnless === undefined) {
        plain ||= !written;
      } else {
        for (const p of node.readonlyUnless) {
          if (!WRITE_WHERE_YOU_ARE.has(p)) permissions.add(p);
        }
      }
    }
  });
  if (plain) {
    return { kind: "schema" };
  }
  if (permissions.size > 0) {
    return { kind: "permission", permissions: [...permissions].sort() };
  }
  return null;
}

/**
 * What the containers ABOVE a path say about it: whether any of them is
 * read-only, and whether any is hidden (`"schema"` for a plain `.hidden()`,
 * `"access"` for one hidden from this person by a permission). The path's
 * own schema is not counted, nor the module root's `hidden`, which only
 * takes a module out of the nav.
 *
 * For a surface that draws a field on its own at a deep path -- a page
 * opened on a record's entry, a row of "On this page", an error on the
 * Validate page. Inside one editor a container hands its read-only to its
 * fields; across a navigation nothing did, and `schemaAsSeenBy` carries only
 * a PERMISSION's read-only down, so an entry of a `.readonly()` record was
 * editable once opened.
 */
export function lockAlong(
  path: SourcePath,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): { readonly: boolean; hidden: "schema" | "access" | null } {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const root = schemas[moduleFilePath];
  if (root === undefined) {
    return { readonly: false, hidden: null };
  }
  const parts = modulePath === "" ? [] : Internal.splitModulePath(modulePath);
  const { along, complete } = schemasAlong(
    root,
    sources[moduleFilePath],
    parts,
  );
  // Only the containers: the path's own node is the field's to say.
  const above = complete ? along.slice(0, -1) : along;
  let readonly = false;
  let hidden: "schema" | "access" | null = null;
  above.forEach((node, depth) => {
    readonly ||= node.readonly === true;
    if (depth > 0 && node.hidden === true && hidden !== "schema") {
      hidden = node.hiddenUnless === undefined ? "schema" : "access";
    }
  });
  return { readonly, hidden };
}

/**
 * Whether `path` is `parent` or inside it: the same module, and a module path
 * that is the parent's or continues it with another segment. Not a string
 * prefix: `"tag"` is not inside `"ta"`.
 */
export function isAtOrBelow(
  path: SourcePath,
  parent: SourcePath | ModuleFilePath,
): boolean {
  const [file, modulePath] = Internal.splitModuleFilePathAndModulePath(path);
  const [parentFile, parentModulePath] =
    Internal.splitModuleFilePathAndModulePath(parent);
  if (file !== parentFile) {
    return false;
  }
  if (parentModulePath === "") {
    return true;
  }
  const parts = modulePath === "" ? [] : Internal.splitModulePath(modulePath);
  const parentParts = Internal.splitModulePath(parentModulePath);
  return (
    parts.length >= parentParts.length &&
    parentParts.every((part, i) => parts[i] === part)
  );
}

/**
 * Whether the field at `path` is hidden, by its own schema or a container's.
 * A module root's `hidden` does not count (it is about the nav).
 */
export function isHiddenAt(
  path: SourcePath,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): boolean {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(path);
  const root = schemas[moduleFilePath];
  if (root === undefined) {
    return false;
  }
  const parts = modulePath === "" ? [] : Internal.splitModulePath(modulePath);
  const { along } = schemasAlong(root, sources[moduleFilePath], parts);
  return along.some((node, depth) => depth > 0 && node.hidden === true);
}

/**
 * The schema of every node from the module's root to `parts`, as far as
 * they resolve. A discriminated union is followed into the variant its
 * source names; media and rich text are leaves, so a path inside one stops
 * at it. `complete` when the last node is the one `parts` names.
 */
function schemasAlong(
  root: SerializedSchema,
  rootSource: Json | undefined,
  parts: string[],
): { along: SerializedSchema[]; complete: boolean } {
  const along: SerializedSchema[] = [root];
  let schema: SerializedSchema = root;
  let source: Json | undefined = rootSource;
  for (const part of parts) {
    let next: SerializedSchema | undefined;
    switch (schema.type) {
      case "object":
      case "settings":
        next = schema.items[part];
        break;
      case "array":
      case "record":
        next = schema.item;
        break;
      case "discriminated-union": {
        const union = schema;
        const tag = childOf(source, union.key);
        const variant = union.items.find((item) => {
          const literal = item.items[union.key];
          return literal?.type === "literal" && literal.value === tag;
        });
        next = variant?.items[part];
        if (variant !== undefined && next !== undefined) {
          // The variant shares the union's path, and can carry flags of its own.
          along.push(variant);
        }
        break;
      }
      default:
        return { along, complete: false };
    }
    if (next === undefined) {
      return { along, complete: false };
    }
    along.push(next);
    schema = next;
    source = childOf(source, part);
  }
  return { along, complete: true };
}

function childOf(source: Json | undefined, part: string): Json | undefined {
  if (typeof source !== "object" || source === null) {
    return undefined;
  }
  // `Reflect.get` because `Json`'s array is readonly, which `Array.isArray`
  // does not narrow; an array index is a string key all the same.
  const child: Json | undefined = Reflect.get(source, part);
  return child;
}
