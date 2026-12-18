import type {
  AccessMemberSource,
  AccessSettingsSource,
  LocaleAccessLevel,
} from "../source/settings";

/**
 * The `access` section of a settings module's source, read defensively.
 *
 * A settings module is a file people edit, and the Studio reads it as plain
 * JSON. Anything that is not the shape the schema describes is dropped rather
 * than trusted — a role that is not a list of strings grants nothing, a member
 * that is not an object is not a member — so a half-typed section resolves to
 * less access, never to an exception. Validation is what tells someone their
 * section is malformed; this only has to not believe it.
 *
 * `undefined` where there is no section at all, which `resolveAccess` reads
 * as "this project has said nothing".
 */
export function readAccessSettings(
  settings: unknown,
): AccessSettingsSource | undefined {
  if (!isRecord(settings) || !isRecord(settings.access)) {
    return undefined;
  }
  const access = settings.access;
  return {
    roles: recordOf(access.roles, stringsOf),
    members: recordOf(access.members, memberOf),
    default: stringsOf(access.default),
  };
}

function memberOf(value: unknown): AccessMemberSource | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    roles: stringsOf(value.roles),
    locales: recordOf(value.locales, levelOf),
  };
}

function levelOf(value: unknown): LocaleAccessLevel | null {
  return value === "read" || value === "write" ? value : null;
}

function stringsOf(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value.filter((each): each is string => typeof each === "string");
}

/** A record with each value read by `read`, or `null` where it is not one. */
function recordOf<T>(
  value: unknown,
  read: (value: unknown) => T | null,
): Record<string, T> | null {
  if (!isRecord(value)) {
    return null;
  }
  const out: Record<string, T> = {};
  for (const [key, each] of Object.entries(value)) {
    const parsed = read(each);
    if (parsed !== null) {
      out[key] = parsed;
    }
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
