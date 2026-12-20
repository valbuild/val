import {
  anyoneCanWriteSettings,
  isAccessInEffect,
  resolveAccess,
  VAL_PERMISSIONS,
  isValPermission,
  type AccessIdentity,
  type AccessSettingsSource,
  type LocaleAccessLevel,
} from "@valbuild/core";
import type { JSONValue } from "@valbuild/core/patch";

/**
 * The `access` section as the Access tab edits it: every part present, so an
 * edit never has to ask whether a key exists. Written back whole
 * (`toAccessJson`), which is what keeps a rename or a removal consistent
 * across `roles`, `members` and `default` in one patch.
 */
export type AccessDraft = {
  roles: Record<string, string[]>;
  members: Record<string, AccessDraftMember>;
  default: string[];
};

export type AccessDraftMember = {
  roles: string[];
  /** `null`: every language. Otherwise one level per language. */
  locales: Record<string, LocaleAccessLevel | null> | null;
};

/**
 * What "Set up access" writes: nothing changes for anybody but the settings.
 *
 * An empty section would not do — `default: []` is a statement, and it
 * leaves nobody able to change settings, which the guard refuses. So the
 * person setting it up is the admin, and Everyone keeps every other thing
 * they can do today. Where there is no profile to name (local development
 * without `val login`), Everyone is the admin: access is in effect, and the
 * first real admin is the next edit.
 */
export function initialAccess(myKey: string | null): AccessDraft {
  const everything = [...ALL_VAL_PERMISSIONS];
  const editor = everything.filter(
    (permission) => permission !== "val:settings:write",
  );
  return {
    roles: { admin: everything, editor },
    members:
      myKey === null ? {} : { [myKey]: { roles: ["admin"], locales: null } },
    default: myKey === null ? ["admin"] : ["editor"],
  };
}

export function draftOf(access: AccessSettingsSource | undefined): AccessDraft {
  const members: Record<string, AccessDraftMember> = {};
  for (const [key, member] of Object.entries(access?.members ?? {})) {
    members[key] = {
      roles: member.roles ?? [],
      locales: member.locales ?? null,
    };
  }
  return {
    roles: { ...(access?.roles ?? {}) },
    members,
    default: [...(access?.default ?? [])],
  };
}

/** The draft as the section's three fields, for `useWriteSettingsSection`. */
export function toAccessJson(draft: AccessDraft): {
  roles: JSONValue;
  members: JSONValue;
  default: JSONValue;
} {
  const members: { [key: string]: JSONValue } = {};
  for (const [key, member] of Object.entries(draft.members)) {
    members[key] = {
      roles: member.roles,
      locales: member.locales === null ? null : { ...member.locales },
    };
  }
  return { roles: { ...draft.roles }, members, default: draft.default };
}

export function withMember(draft: AccessDraft, key: string): AccessDraft {
  if (key in draft.members) {
    return draft;
  }
  return {
    ...draft,
    members: { ...draft.members, [key]: { roles: [], locales: null } },
  };
}

export function withoutMember(draft: AccessDraft, key: string): AccessDraft {
  const members = { ...draft.members };
  delete members[key];
  return { ...draft, members };
}

/**
 * The member's entry replaced, or moved to another key — "Store as profile
 * id" moves an email entry to the id of the profile that has that email.
 *
 * A move onto a key that already has an entry MERGES the two, because both
 * named the same person and resolving counted both: the roles are the union,
 * and each language keeps the stronger level. Overwriting would take away
 * whatever only the old entry gave them.
 */
export function withMemberEntry(
  draft: AccessDraft,
  key: string,
  member: AccessDraftMember,
  newKey: string = key,
): AccessDraft {
  const members = { ...draft.members };
  delete members[key];
  const existing = newKey !== key ? members[newKey] : undefined;
  members[newKey] =
    existing === undefined ? member : mergedMember(existing, member);
  return { ...draft, members };
}

function mergedMember(
  a: AccessDraftMember,
  b: AccessDraftMember,
): AccessDraftMember {
  const roles = [...a.roles, ...b.roles.filter((r) => !a.roles.includes(r))];
  if (a.locales === null || b.locales === null) {
    return { roles, locales: null };
  }
  const locales: Record<string, LocaleAccessLevel | null> = { ...a.locales };
  for (const [locale, level] of Object.entries(b.locales)) {
    const had = locales[locale] ?? null;
    locales[locale] =
      had === "write" || level === "write" ? "write" : (had ?? level);
  }
  return { roles, locales };
}

export function withDefault(draft: AccessDraft, roles: string[]): AccessDraft {
  return { ...draft, default: roles };
}

/**
 * A role created, changed or renamed. A rename follows the role everywhere it
 * is held, so nobody loses it by the name changing.
 */
export function withRole(
  draft: AccessDraft,
  previousName: string | null,
  name: string,
  permissions: string[],
): AccessDraft {
  const roles = { ...draft.roles };
  if (previousName !== null) {
    delete roles[previousName];
  }
  roles[name] = permissions;
  const rename = (held: string[]) =>
    previousName === null || previousName === name
      ? held
      : held.map((role) => (role === previousName ? name : role));
  const members: Record<string, AccessDraftMember> = {};
  for (const [key, member] of Object.entries(draft.members)) {
    members[key] = { ...member, roles: rename(member.roles) };
  }
  return { roles, members, default: rename(draft.default) };
}

/** A role deleted, and taken from everyone who held it. */
export function withoutRole(draft: AccessDraft, name: string): AccessDraft {
  const roles = { ...draft.roles };
  delete roles[name];
  const drop = (held: string[]) => held.filter((role) => role !== name);
  const members: Record<string, AccessDraftMember> = {};
  for (const [key, member] of Object.entries(draft.members)) {
    members[key] = { ...member, roles: drop(member.roles) };
  }
  return { roles, members, default: drop(draft.default) };
}

/**
 * Whether an edit may be written, from `docs/plans/permissions.md`, "Editing
 * the access section: one refusal and one warning":
 *
 * > Refuse when nothing in the Studio can undo it. Warn when someone else can.
 *
 * - `refuse`: nobody would hold `val:settings:write` afterwards. Resolved
 *   against the section as the edit leaves it, with `default` counting, and
 *   one person listed by id and by email counted once.
 * - `warn`: the edit takes something away from the person making it. They
 *   may step down; they should not do it by accident while editing a role
 *   that happens to be theirs.
 */
export type AccessEditCheck =
  | { kind: "ok" }
  | { kind: "refuse" }
  | { kind: "warn"; lost: string[] };

export function checkAccessEdit(
  before: AccessDraft,
  after: AccessDraft,
  me: AccessIdentity,
): AccessEditCheck {
  if (isAccessInEffect(after) && !anyoneCanWriteSettings(after)) {
    return { kind: "refuse" };
  }
  if (me.kind === "local") {
    return { kind: "ok" };
  }
  const had = resolveAccess({ access: before }, me);
  const has = resolveAccess({ access: after }, me);
  if (had.kind === "unrestricted" && has.kind === "unrestricted") {
    return { kind: "ok" };
  }
  const lost =
    had.kind === "unrestricted"
      ? has.kind === "restricted"
        ? ALL_VAL_PERMISSIONS.filter((p) => !has.permissions.has(p))
        : []
      : has.kind === "restricted"
        ? [...had.permissions].filter((p) => !has.permissions.has(p))
        : [];
  return lost.length === 0 ? { kind: "ok" } : { kind: "warn", lost };
}

const ALL_VAL_PERMISSIONS =
  Object.keys(VAL_PERMISSIONS).filter(isValPermission);
