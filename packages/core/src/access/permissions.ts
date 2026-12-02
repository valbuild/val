/**
 * The permissions Val defines itself.
 *
 * Every one starts with `val:`, and no project permission may: the prefix is
 * what lets Val add a built-in later without it ever being a name some project
 * already uses to mean something of its own. Anything without it is the
 * project's — it exists because a schema asks for it in an `unless`.
 *
 * Deliberately coarse. These say whether an action may happen at all; which
 * FIELDS it may touch is the schema's business.
 */
export type ValPermission =
  | "val:proposal:write"
  | "val:main:write"
  | "val:proposal:merge"
  | "val:publish"
  | "val:assistant:use"
  | "val:assistant:code-mode"
  | "val:settings:read"
  | "val:settings:write";

export const VAL_PERMISSION_PREFIX = "val:";

/**
 * The built-ins, with what the Access panel says about each.
 *
 * Typed against {@link ValPermission}, so a new built-in does not compile until
 * it has a label — the panel is where an admin decides whether to grant it.
 */
export const VAL_PERMISSIONS: Record<
  ValPermission,
  { label: string; description: string }
> = {
  "val:proposal:write": {
    label: "Propose changes",
    description:
      "Create proposals and edit inside them. Gives no editing on main.",
  },
  "val:main:write": {
    label: "Edit the site",
    description:
      "Change main directly, without a proposal. Includes Propose changes.",
  },
  "val:proposal:merge": {
    label: "Merge proposals",
    description: "Merge a proposal into main.",
  },
  "val:publish": {
    label: "Publish",
    description: "Ship the changes pending on main.",
  },
  "val:assistant:use": {
    label: "Use the assistant",
    description: "Sends content to a model, and costs per message.",
  },
  "val:assistant:code-mode": {
    label: "Code mode",
    description:
      "The assistant changes the project's code, always in a proposal. Includes Use the assistant and Propose changes.",
  },
  "val:settings:read": {
    label: "See settings",
    description: "The Settings section appears in the navigation.",
  },
  "val:settings:write": {
    label: "Change settings",
    description:
      "Edit the project's settings, this access list included. Includes See settings.",
  },
};

export function isValPermission(
  permission: string,
): permission is ValPermission {
  return Object.prototype.hasOwnProperty.call(VAL_PERMISSIONS, permission);
}

/** Whether a string claims Val's namespace — defined or not. */
export function hasValPrefix(permission: string): boolean {
  return permission.startsWith(VAL_PERMISSION_PREFIX);
}

/**
 * The permissions one built-in brings with it.
 *
 * Val states implications among its own permissions and never among a
 * project's: it knows what `val:settings:write` means, and does not know that
 * `seo:edit` implies `seo:read` — a schema has to say that itself.
 */
const IMPLIES: Partial<Record<ValPermission, ValPermission[]>> = {
  // Editable fields in a panel that is not in the navigation is not a
  // configuration anyone means.
  "val:settings:write": ["val:settings:read"],
  // Two levels of one thing, not alternatives: someone trusted with the live
  // site may still want a proposal for a risky change.
  "val:main:write": ["val:proposal:write"],
  // Code mode is the assistant's, and always runs in a proposal — even from the
  // site, where `</>` opens the project's site-code proposal.
  "val:assistant:code-mode": ["val:assistant:use", "val:proposal:write"],
};

/** A set of permissions closed over {@link IMPLIES}. */
export function withImplied(permissions: Iterable<string>): Set<string> {
  const closed = new Set<string>();
  for (const permission of permissions) {
    closed.add(permission);
    if (isValPermission(permission)) {
      for (const implied of IMPLIES[permission] ?? []) {
        closed.add(implied);
      }
    }
  }
  return closed;
}
