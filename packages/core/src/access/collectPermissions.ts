import type { SerializedSchema } from "../schema";
import { accessFlagOf } from "./accessFlag";
import { ALLOW_ACTIONS } from "./allow";
import { hasValPrefix, isValPermission } from "./permissions";

/** One place a schema asks for a permission. */
export type PermissionUse = {
  moduleFilePath: string;
  /** Field names from the module root; `"*"` for any record entry or array item. */
  schemaPath: string[];
  /** `add` and `delete` are `.allow()`'s, on a list. */
  annotation: "hidden" | "readonly" | "add" | "delete";
};

export type CollectedPermissions = {
  /**
   * The permissions the project invented, each with where it is asked for.
   *
   * There is no registry of them: a permission exists because a schema asks
   * for it, in an `unless` or an `.allow()`. The Access panel's "This project"
   * group and the "nothing grants this" / "nothing asks for this" warnings all
   * read this one map, so they cannot disagree about which permissions exist.
   */
  project: Map<string, PermissionUse[]>;
  /**
   * `val:` permissions Val does not define, where they are asked for. Only Val
   * may give one a meaning, so each is an error in the schema that names it.
   */
  undefinedVal: Map<string, PermissionUse[]>;
};

/**
 * Every permission the project's schemas ask for, and where.
 *
 * Walks schemas, not source: an `unless` on an empty record still declares its
 * permission. Modules are walked in sorted order, so the same schemas give the
 * same answer, uses included, every time. A view is a pointer to another
 * module, which is walked as itself; nothing is followed through it.
 */
export function collectPermissions(
  schemas: Readonly<Record<string, SerializedSchema | undefined>>,
): CollectedPermissions {
  const collected: CollectedPermissions = {
    project: new Map(),
    undefinedVal: new Map(),
  };
  for (const moduleFilePath of Object.keys(schemas).sort()) {
    const schema = schemas[moduleFilePath];
    if (schema) {
      visit(schema, moduleFilePath, [], collected);
    }
  }
  return collected;
}

function visit(
  schema: SerializedSchema,
  moduleFilePath: string,
  schemaPath: string[],
  collected: CollectedPermissions,
): void {
  function use(
    permission: string,
    annotation: PermissionUse["annotation"],
  ): void {
    if (isValPermission(permission)) {
      return;
    }
    const into = hasValPrefix(permission)
      ? collected.undefinedVal
      : collected.project;
    const uses = into.get(permission) ?? [];
    uses.push({ moduleFilePath, schemaPath, annotation });
    into.set(permission, uses);
  }
  for (const annotation of ["hidden", "readonly"] satisfies Array<
    PermissionUse["annotation"]
  >) {
    const flag = accessFlagOf(schema, annotation);
    if (typeof flag !== "object") {
      continue;
    }
    for (const permission of flag.unless) {
      use(permission, annotation);
    }
  }
  if (schema.type === "array" || schema.type === "record") {
    for (const action of ALLOW_ACTIONS) {
      const permission = schema.allow?.[action];
      if (typeof permission === "string") {
        use(permission, action);
      }
    }
  }
  switch (schema.type) {
    case "object":
    case "settings":
      for (const [key, child] of Object.entries(schema.items)) {
        visit(child, moduleFilePath, [...schemaPath, key], collected);
      }
      return;
    case "array":
    case "record":
      visit(schema.item, moduleFilePath, [...schemaPath, "*"], collected);
      return;
    case "discriminated-union":
      // The variants share the union's path: the tag picks one, and its
      // fields are the fields being edited.
      for (const variant of schema.items) {
        visit(variant, moduleFilePath, schemaPath, collected);
      }
      return;
    default:
      return;
  }
}
