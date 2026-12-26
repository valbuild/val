/**
 * Who may do one thing to the entries of a list: everyone (`true`), nobody
 * (`false`), or the holders of a permission (its name).
 */
export type AllowValue = boolean | string;

/**
 * What `.allow({ add, delete })` accepts, on `s.record(...)` and
 * `s.array(...)`: who may add entries and who may delete them, said apart
 * from who may change the ones that are there (`docs/plans/permissions.md`).
 *
 * A key left out is not changed, and starts as `true`.
 */
export type AllowInput = {
  add?: AllowValue;
  delete?: AllowValue;
};

/**
 * What `.allow()` said, as it is held and as it goes on the wire: only what
 * is NOT allowed for everyone. A list nobody restricted has no `allow` at all,
 * and so serializes byte-for-byte as it did before `.allow` existed.
 *
 * In a schema resolved for one person (`schemaAsSeenBy`) `false` also means
 * "not by you", and a permission is one they hold.
 */
export type SerializedAllow = {
  add?: false | string;
  delete?: false | string;
};

/** The two things `.allow()` is about, in the order they are listed. */
export const ALLOW_ACTIONS: readonly (keyof SerializedAllow)[] = [
  "add",
  "delete",
];

/**
 * One more `.allow()` on top of what is there. Each key is its own setting,
 * and the last call wins: `.allow({ add: false }).allow({ delete: false })`
 * allows neither, and `.allow({ add: true })` after it allows adding again.
 */
export function mergeAllow(
  current: SerializedAllow | undefined,
  input: AllowInput,
): SerializedAllow | undefined {
  const merged: SerializedAllow = {};
  for (const action of ALLOW_ACTIONS) {
    const value =
      input[action] === undefined ? current?.[action] : input[action];
    if (value === false || value === "") {
      // The permission with no name is one nobody can hold.
      merged[action] = false;
    } else if (typeof value === "string") {
      merged[action] = value;
    }
  }
  return isAllowEmpty(merged) ? undefined : merged;
}

function isAllowEmpty(allow: SerializedAllow): boolean {
  return allow.add === undefined && allow.delete === undefined;
}

/** The part of a serialized list these questions are about. */
type ListSchema = {
  readonly?: boolean;
  allow?: SerializedAllow;
};

/**
 * Whether an entry may be added to this list. Duplicating an entry is adding
 * one.
 *
 * Ask it of a schema as the person sees it (`schemaAsSeenBy`): there, every
 * permission still named is one they hold. Read-only turns off adding,
 * changing and deleting together, so it is part of the answer.
 */
export function mayAddEntries(schema: ListSchema): boolean {
  return schema.readonly !== true && schema.allow?.add !== false;
}

/** Whether an entry may be deleted from this list. See {@link mayAddEntries}. */
export function mayDeleteEntries(schema: ListSchema): boolean {
  return schema.readonly !== true && schema.allow?.delete !== false;
}

/**
 * Whether an entry of this record may be given another key. The entry under
 * the old key goes and one under the new key arrives, so it takes both.
 */
export function mayRenameEntries(schema: ListSchema): boolean {
  return mayAddEntries(schema) && mayDeleteEntries(schema);
}
