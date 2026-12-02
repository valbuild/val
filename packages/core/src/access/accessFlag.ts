import type { ResolvedAccess } from "./resolveAccess";

/**
 * What `.hidden()` and `.readonly()` hold: never, always, or always except for
 * holders of one of these permissions (`docs/plans/permissions.md`).
 *
 * One value on the schema, so the last call wins: `.hidden().hidden(false)` is
 * visible, and `.hidden({ unless: "a" }).hidden({ unless: "b" })` needs `b`.
 */
export type AccessFlag = boolean | { unless: string[] };

/**
 * What `.hidden()` and `.readonly()` accept.
 *
 * `unless` names one permission or several, and any one of them is enough. A
 * permission is one of Val's (`val:publish`) or one the project invents
 * (`seo:edit`): it exists because a schema asks for it, and a role grants it.
 */
export type AccessFlagInput = boolean | { unless: string | readonly string[] };

export function toAccessFlag(input: AccessFlagInput): AccessFlag {
  if (typeof input === "boolean") {
    return input;
  }
  const unless = [
    ...new Set(
      typeof input.unless === "string" ? [input.unless] : input.unless,
    ),
  ];
  // "Unless one of nothing" is nobody: say it the plain way, so it serializes
  // as the flag every reader already understands.
  return unless.length === 0 ? true : { unless };
}

/**
 * The two flags as they go on the wire.
 *
 * `hidden` and `readonly` keep meaning "for everyone", and `{ unless }` goes in
 * `hiddenUnless` / `readonlyUnless` beside them with the flag itself `false`.
 * Deliberately two fields rather than `hidden: boolean | { unless }`: every
 * reader that tests `schema.hidden` is then still right about the fields that
 * are hidden from everyone, a `{ unless }` field shows until that reader learns
 * to resolve access, and a Studio older than this schema shows the field
 * rather than hiding a truthy object from everyone.
 *
 * A schema without `unless` serializes byte-for-byte as it did before.
 */
export function serializeAccessFlags(
  readonly: AccessFlag,
  hidden: AccessFlag,
): {
  readonly: boolean;
  hidden: boolean;
  readonlyUnless?: string[];
  hiddenUnless?: string[];
} {
  return {
    readonly: readonly === true,
    hidden: hidden === true,
    ...(typeof readonly === "object"
      ? { readonlyUnless: readonly.unless }
      : {}),
    ...(typeof hidden === "object" ? { hiddenUnless: hidden.unless } : {}),
  };
}

/** The flags a serialized schema carries, back as one value each. */
export type SerializedAccessFlags = {
  readonly?: boolean;
  hidden?: boolean;
  readonlyUnless?: string[];
  hiddenUnless?: string[];
};

export function accessFlagOf(
  serialized: SerializedAccessFlags,
  which: "hidden" | "readonly",
): AccessFlag {
  const unless =
    which === "hidden" ? serialized.hiddenUnless : serialized.readonlyUnless;
  if (unless !== undefined && unless.length > 0) {
    return { unless };
  }
  return (
    (which === "hidden" ? serialized.hidden : serialized.readonly) === true
  );
}

/**
 * Whether a flag applies to this person: `true` means hidden (or read-only)
 * for them.
 *
 * Unrestricted access — a project that has said nothing about access, or local
 * development — passes every `unless`, so only a plain `true` applies there.
 */
export function accessFlagApplies(
  flag: AccessFlag,
  access: ResolvedAccess,
): boolean {
  if (typeof flag === "boolean") {
    return flag;
  }
  if (access.kind === "unrestricted") {
    return false;
  }
  return !flag.unless.some((permission) => access.permissions.has(permission));
}
