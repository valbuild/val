import type {
  AccessMemberSource,
  AccessSettingsSource,
  LocaleAccessLevel,
  SettingsSource,
} from "../source/settings";
import { withImplied } from "./permissions";

/**
 * Who is asking.
 *
 * `local` is local (fs) development: there is no identity to resolve, and the
 * developer owns the filesystem, so every permission is granted.
 */
export type AccessIdentity =
  | { kind: "local" }
  | { kind: "user"; profileId: string | null; email: string | null };

/**
 * What one person may do.
 *
 * `unrestricted` where the project has said nothing — no `access` section, or
 * one with nothing in it — and in local development. Otherwise the permissions
 * they hold, closed over Val's implications, and their languages: `null` for
 * unscoped, which is every language, read and write.
 */
export type ResolvedAccess =
  | { kind: "unrestricted" }
  | {
      kind: "restricted";
      permissions: ReadonlySet<string>;
      locales: Readonly<Record<string, LocaleAccessLevel | null>> | null;
    };

const UNRESTRICTED: ResolvedAccess = { kind: "unrestricted" };

/**
 * Whether the project has said anything about access.
 *
 * Absent, or present with every key absent or `null` — the state the Studio
 * leaves a section in when it creates one — is not a statement, and leaves
 * everyone with everything. Any key set, even to an empty list, is: `default:
 * []` deliberately grants nothing to anyone not otherwise listed.
 */
export function isAccessInEffect(
  access: AccessSettingsSource | null | undefined,
): boolean {
  if (access === null || access === undefined) {
    return false;
  }
  return (
    (access.roles !== null && access.roles !== undefined) ||
    (access.members !== null && access.members !== undefined) ||
    (access.default !== null && access.default !== undefined)
  );
}

/**
 * The one answer to "what may this person do".
 *
 * Reads the settings it is given, and callers give it the PUBLISHED settings:
 * an access change takes effect when it is published, like any content, and
 * resolving against a draft would let someone unlock their own Studio with an
 * edit nobody has shipped.
 */
export function resolveAccess(
  settings: SettingsSource | undefined,
  identity: AccessIdentity,
): ResolvedAccess {
  if (identity.kind === "local") {
    return UNRESTRICTED;
  }
  const access = settings?.access;
  if (!access || !isAccessInEffect(access)) {
    return UNRESTRICTED;
  }
  const entries = matchingMembers(access, identity);
  const roleNames = [
    ...(access.default ?? []),
    ...entries.flatMap((entry) => entry.roles ?? []),
  ];
  return {
    kind: "restricted",
    permissions: permissionsOfRoles(access, roleNames),
    locales: mergeLocales(entries),
  };
}

/**
 * The names of the roles one person has: every one listed for them, by id or
 * by email, and the ones everyone has (`default`), each once.
 *
 * Empty where the project has said nothing about access. That is not "no
 * access": {@link resolveAccess} then answers `unrestricted`, so ask it what
 * a person MAY do, and this only what they are called.
 */
export function rolesOf(
  settings: SettingsSource | undefined,
  identity: AccessIdentity,
): string[] {
  const access = settings?.access;
  if (identity.kind === "local" || !access || !isAccessInEffect(access)) {
    return [];
  }
  return [
    ...new Set([
      ...matchingMembers(access, identity).flatMap(
        (entry) => entry.roles ?? [],
      ),
      ...(access.default ?? []),
    ]),
  ];
}

/** Whether one person holds one permission. */
export function hasPermission(
  access: ResolvedAccess,
  permission: string,
): boolean {
  return access.kind === "unrestricted" || access.permissions.has(permission);
}

/**
 * What a person may do in one language.
 *
 * `locale` is what `localeAt` answers for a path: a language, or `null` for a
 * path outside every locale scope — shared images, fields in no language. A
 * scoped member may read those and not write them: they are every language's,
 * and changing one on "your" page changes it on everyone's.
 */
export function localeLevel(
  access: ResolvedAccess,
  locale: string | null,
): LocaleAccessLevel | null {
  if (access.kind === "unrestricted" || access.locales === null) {
    return "write";
  }
  if (locale === null) {
    return "read";
  }
  return ownValue(access.locales, locale) ?? null;
}

/**
 * Whether a person may type at a path: in a proposal, or on main.
 *
 * Locale scope narrows both kinds of writing and nothing else.
 */
export function canWrite(
  access: ResolvedAccess,
  where: "main" | "proposal",
  locale: string | null,
): boolean {
  const permission = where === "main" ? "val:main:write" : "val:proposal:write";
  return (
    hasPermission(access, permission) && localeLevel(access, locale) === "write"
  );
}

/**
 * Whether a person gets the discard controls.
 *
 * Discarding is not a permission of its own: it follows whoever may change or
 * ship the pending changes in question. Never locale-scoped — a pending queue
 * someone holds but cannot clear is a worse failure than an accidental
 * discard, and the confirm already names whose work would go.
 */
export function canDiscard(
  access: ResolvedAccess,
  where: "main" | "proposal",
): boolean {
  return where === "main"
    ? hasPermission(access, "val:main:write") ||
        hasPermission(access, "val:publish")
    : hasPermission(access, "val:proposal:write") ||
        hasPermission(access, "val:proposal:merge");
}

/**
 * Whether anyone at all could change the settings after this.
 *
 * The lockout guard: a settings module in which nobody holds
 * `val:settings:write` cannot be fixed from the Studio, so the Studio refuses
 * to write one, and validation reports one written by hand. `default` counts —
 * if it grants the permission, everyone has it — and so does every member
 * entry, email ones included.
 */
export function anyoneCanWriteSettings(access: AccessSettingsSource): boolean {
  if (!isAccessInEffect(access)) {
    return true;
  }
  const base = access.default ?? [];
  if (permissionsOfRoles(access, base).has("val:settings:write")) {
    return true;
  }
  for (const entry of Object.values(access.members ?? {})) {
    if (!isMemberEntry(entry)) {
      continue;
    }
    const roles = [...base, ...(entry.roles ?? [])];
    if (permissionsOfRoles(access, roles).has("val:settings:write")) {
      return true;
    }
  }
  return false;
}

/**
 * Who holds a permission: the `members` keys (profile ids or emails) whose
 * roles, with `default`'s, grant it — or `"everyone"` where `default` does.
 *
 * For "who can give you this": every message that says someone may not do
 * something names the people who can change that, and those are the holders
 * of `val:settings:write`. A project that has said nothing about access is
 * `"everyone"` too.
 */
export function holdersOf(
  access: AccessSettingsSource | undefined,
  permission: string,
): string[] | "everyone" {
  if (access === undefined || !isAccessInEffect(access)) {
    return "everyone";
  }
  const base = access.default ?? [];
  if (permissionsOfRoles(access, base).has(permission)) {
    return "everyone";
  }
  const holders: string[] = [];
  for (const [key, entry] of Object.entries(access.members ?? {})) {
    if (
      isMemberEntry(entry) &&
      permissionsOfRoles(access, [...base, ...(entry.roles ?? [])]).has(
        permission,
      )
    ) {
      holders.push(key);
    }
  }
  return holders;
}

function permissionsOfRoles(
  access: AccessSettingsSource,
  roleNames: string[],
): Set<string> {
  const granted: string[] = [];
  for (const name of roleNames) {
    // An unknown role grants nothing; validation reports it.
    const permissions = ownValue(access.roles ?? {}, name);
    if (Array.isArray(permissions)) {
      granted.push(...permissions);
    }
  }
  return withImplied(granted);
}

/**
 * Every entry that is this person: by profile id, and by email.
 *
 * Both can match one person — an email written by hand before they had logged
 * in, an id written by the Studio after — and both count: listing someone a
 * second way must not take anything away.
 */
function matchingMembers(
  access: AccessSettingsSource,
  identity: { profileId: string | null; email: string | null },
): AccessMemberSource[] {
  const email = identity.email?.toLowerCase() ?? null;
  const matches: AccessMemberSource[] = [];
  for (const [key, entry] of Object.entries(access.members ?? {})) {
    if (!isMemberEntry(entry)) {
      continue;
    }
    const isThem =
      (identity.profileId !== null && key === identity.profileId) ||
      (email !== null && key.includes("@") && key.toLowerCase() === email);
    if (isThem) {
      matches.push(entry);
    }
  }
  return matches;
}

const LEVEL_RANK: Record<LocaleAccessLevel, number> = { read: 1, write: 2 };

/**
 * One person's languages, from every entry that is them.
 *
 * Unscoped wins: an entry with no `locales` means every language, and a second
 * entry that names some cannot narrow it. Where every matching entry is scoped,
 * each language gets the highest level any of them gives it.
 */
function mergeLocales(
  entries: AccessMemberSource[],
): Record<string, LocaleAccessLevel | null> | null {
  if (entries.length === 0) {
    return null;
  }
  const merged: Record<string, LocaleAccessLevel | null> = {};
  for (const entry of entries) {
    const locales = entry.locales;
    if (locales === null || locales === undefined) {
      return null;
    }
    for (const [locale, level] of Object.entries(locales)) {
      const current = ownValue(merged, locale) ?? null;
      if (
        level !== null &&
        (current === null || LEVEL_RANK[level] > LEVEL_RANK[current])
      ) {
        merged[locale] = level;
      } else if (current === null) {
        merged[locale] = null;
      }
    }
  }
  return merged;
}

/**
 * A key's own value, never one inherited from `Object.prototype`.
 *
 * The keys are role names and languages someone typed: a role called
 * `constructor` must find the role, or nothing, and not `Object`.
 */
function ownValue<T>(record: Readonly<Record<string, T>>, key: string) {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key]
    : undefined;
}

function isMemberEntry(entry: unknown): entry is AccessMemberSource {
  return typeof entry === "object" && entry !== null && !Array.isArray(entry);
}
