import type { SerializedSchema } from "../schema";
import { accessFlagApplies, accessFlagOf } from "./accessFlag";
import { ALLOW_ACTIONS, type SerializedAllow } from "./allow";
import type { ValPermission } from "./permissions";
import type { ResolvedAccess } from "./resolveAccess";

/**
 * A module's schema as one person sees it: `hidden` and `readonly` already
 * decided for them, so a reader tests the two booleans it always has and is
 * right without knowing that access exists.
 *
 * What it decides, and nothing else:
 *
 * - A `{ unless }` the person does not satisfy becomes `true`. One they do
 *   satisfy stays `false`. `hiddenUnless` / `readonlyUnless` stay on the node,
 *   so a reader can still tell "hidden by a permission" from "hidden by the
 *   schema" (`hidden: true` with no `hiddenUnless`).
 * - **A restriction from a permission reaches everything inside it.** A field
 *   inside a container that is read-only for you is read-only for you, with
 *   the container's permissions in its own `readonlyUnless` — the restricted
 *   ancestor wins, and nothing below it can opt out. Only restrictions that
 *   come from `unless` travel: a plain `.readonly()` already reaches its
 *   fields through the field tree, and a plain `.hidden()` on a module root
 *   means "not in the nav" and must not blank the module's fields.
 * - **Hidden from you is read-only for you.** Where such a field is drawn at
 *   all — reached by a link, or shown because it has an unpublished change in
 *   it — it is there to be looked at, not typed into, and so is everything
 *   inside it.
 * - **A module root's own `hidden` only takes it out of the nav.** The module
 *   is still reached from a view, a search hit or a link, and renders there.
 * - **Writing where you are needs its permission** (see `where`): without it,
 *   everything is read-only, which is the same restriction from the root.
 * - **An `.allow()` permission the person does not hold becomes `false`**, on
 *   that list and no other: it says who may add to and delete from this one,
 *   and a list inside an entry is its own.
 *
 * Unchanged subtrees are handed back as the same objects, so a project that
 * never writes `unless` gets its own schemas back, and a reader comparing by
 * identity sees nothing move.
 */
export function schemaAsSeenBy(
  schema: SerializedSchema,
  access: ResolvedAccess,
  /**
   * Where the edits would go. Writing there needs `val:main:write` on the
   * site and `val:proposal:write` in a proposal, and without it every module
   * is read-only, as if its root said `.readonly({ unless: thatPermission })`.
   * The settings module needs `val:settings:write` instead, in either place.
   * Omitted, writing is not checked: only the schema's own `unless` counts.
   */
  where?: "main" | "proposal",
): SerializedSchema {
  if (access.kind === "unrestricted") {
    // Every `unless` is satisfied, so nothing can change.
    return schema;
  }
  // The settings module is Val's own, and changing it is its own permission,
  // wherever the change would go.
  const writePermission =
    where === undefined
      ? null
      : schema.type === "settings"
        ? "val:settings:write"
        : WRITE_PERMISSION[where];
  const seen = asSeen(
    schema,
    access,
    writePermission !== null && !access.permissions.has(writePermission)
      ? [writePermission]
      : null,
    true,
  );
  /*
   * Settings are listed only for someone who may see them. A module root's
   * `hidden` takes it out of the nav and nothing more, which is exactly what
   * this is: a link to the settings still opens them, read-only.
   */
  if (
    schema.type === "settings" &&
    !access.permissions.has("val:settings:read") &&
    seen.hidden !== true
  ) {
    return { ...seen, hidden: true, hiddenUnless: ["val:settings:read"] };
  }
  return seen;
}

const WRITE_PERMISSION = {
  main: "val:main:write",
  proposal: "val:proposal:write",
} satisfies Record<"main" | "proposal", ValPermission>;

function asSeen(
  node: SerializedSchema,
  access: ResolvedAccess,
  inherited: string[] | null,
  isModuleRoot: boolean,
): SerializedSchema {
  const hiddenFlag = accessFlagOf(node, "hidden");
  const readonlyFlag = accessFlagOf(node, "readonly");
  const hiddenByAccess =
    typeof hiddenFlag === "object" && accessFlagApplies(hiddenFlag, access);
  const readonlyByAccess =
    typeof readonlyFlag === "object" && accessFlagApplies(readonlyFlag, access);

  /*
   * The permissions this person lacks to write here, named for the reader
   * that explains why it cannot: this field's own read-only first, then its
   * own hidden, then whatever restricted a container above it. ALL of them,
   * because each is a restriction of its own: a price field locked to
   * `finance` on a page you cannot write on the site needs both, and the
   * page's note ("Propose your changes") reads the second while the field's
   * lock names the first.
   */
  const restrictedBy = unionOf(
    readonlyByAccess && typeof readonlyFlag === "object"
      ? readonlyFlag.unless
      : null,
    hiddenByAccess && !isModuleRoot && typeof hiddenFlag === "object"
      ? hiddenFlag.unless
      : null,
    inherited,
  );

  const hidden = node.hidden === true || hiddenByAccess;
  // A plain `.readonly()` says why on its own, and says it for everyone.
  const readonly = node.readonly === true || restrictedBy !== null;
  const readonlyUnless =
    node.readonly !== true && restrictedBy !== null
      ? restrictedBy
      : node.readonlyUnless;
  const flagsMoved =
    hidden !== (node.hidden === true) ||
    readonly !== (node.readonly === true) ||
    readonlyUnless !== node.readonlyUnless;

  /** The node with its flags as seen. Only called when something moved. */
  function withFlags<T extends SerializedSchema>(of: T): T {
    return {
      ...of,
      hidden,
      readonly,
      ...(readonlyUnless !== undefined ? { readonlyUnless } : {}),
    };
  }

  switch (node.type) {
    case "object":
    case "settings": {
      let changed = false;
      const items: Record<string, SerializedSchema> = {};
      for (const [key, child] of Object.entries(node.items)) {
        const seen = asSeen(child, access, restrictedBy, false);
        changed ||= seen !== child;
        items[key] = seen;
      }
      if (!changed) {
        return flagsMoved ? withFlags(node) : node;
      }
      return node.type === "object"
        ? withFlags({ ...node, items })
        : withFlags({ ...node, items });
    }
    case "array":
    case "record": {
      const item = asSeen(node.item, access, restrictedBy, false);
      const allow = allowAsSeen(node.allow, access);
      if (item === node.item && allow === node.allow) {
        return flagsMoved ? withFlags(node) : node;
      }
      const moved = allow === undefined ? { item } : { item, allow };
      return node.type === "array"
        ? withFlags({ ...node, ...moved })
        : withFlags({ ...node, ...moved });
    }
    case "discriminated-union": {
      // The variants share the union's path, so a restriction on the union
      // reaches each of them as it would its own fields.
      let changed = false;
      const items = node.items.map((variant) => {
        const seen = asSeen(variant, access, restrictedBy, false);
        // Always an object: a node comes back as the same type it went in as.
        const object = seen.type === "object" ? seen : variant;
        changed ||= object !== variant;
        return object;
      });
      if (!changed) {
        return flagsMoved ? withFlags(node) : node;
      }
      return withFlags({ ...node, items });
    }
    default:
      return flagsMoved ? withFlags(node) : node;
  }
}

/**
 * An `allow` with each permission this person lacks turned into `false`. The
 * same object when they lack none.
 */
function allowAsSeen(
  allow: SerializedAllow | undefined,
  access: ResolvedAccess,
): SerializedAllow | undefined {
  if (allow === undefined || access.kind === "unrestricted") {
    return allow;
  }
  let seen = allow;
  for (const action of ALLOW_ACTIONS) {
    const permission = allow[action];
    if (typeof permission === "string" && !access.permissions.has(permission)) {
      seen = { ...seen, [action]: false };
    }
  }
  return seen;
}

/**
 * The lists together, each permission once, in order; `null` when every one
 * is. Returns a list it was given when it is the only one, so a subtree that
 * gains nothing keeps the same array.
 */
function unionOf(...lists: (string[] | null)[]): string[] | null {
  const present = lists.filter((list): list is string[] => list !== null);
  if (present.length === 0) {
    return null;
  }
  if (present.length === 1) {
    return present[0];
  }
  const all: string[] = [];
  for (const list of present) {
    for (const permission of list) {
      if (!all.includes(permission)) {
        all.push(permission);
      }
    }
  }
  return all;
}
