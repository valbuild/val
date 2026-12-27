import type { Json, ModuleFilePath } from "@valbuild/core";
import type { ReadonlyJSONValue } from "@valbuild/core/patch";
import {
  applyChain,
  baseModuleContent,
  entryState,
  resolveEntry,
  type PatchRecord,
} from "@valbuild/shared/internal";
import type { Schemas, ValOps } from "./ValOps";

/*
 * Apart from `studioValidation.ts`, which reads files and compares them with
 * their metadata: publishing needs this too, and it is in demo mode's bundle.
 */

/** One patch of the chain a check is at: `OrderedPatches["patches"]`. */
export type ChainPatch = PatchRecord & { readonly path: ModuleFilePath };

/**
 * A `.jsonValues()` record's entries as `chain` leaves them, through the
 * engine the head uses (`applyChain`, `resolveEntry`), so `/validate` sees
 * an entry as `/json` serves it to the Studio. Base content for an entry the
 * chain did not touch, so a check reads what is IN every entry, not its
 * marker. An entry set to `null` is kept: `null` is its content.
 *
 * `undefined` for any other module. An entry that cannot be read is left
 * out, and the check reads its file, as it always did.
 */
export async function jsonEntriesAt(
  ops: ValOps,
  schemas: Schemas,
  moduleFilePath: ModuleFilePath,
  chain: readonly ChainPatch[] = [],
): Promise<Record<string, Json> | undefined> {
  const serialized = schemas[moduleFilePath]?.["executeSerialize"]();
  if (serialized?.type !== "record" || serialized.jsonValues !== true) {
    return undefined;
  }
  const base = await ops.baseModule(moduleFilePath);
  if (base === null || !isEntries(base.source)) {
    return undefined;
  }
  const baseRecord: Record<string, unknown> = base.source;
  const { module } = applyChain(
    baseModuleContent(base.source),
    chain.filter((patch) => patch.path === moduleFilePath),
    serialized,
  );
  if (!isEntries(module.source)) {
    return undefined;
  }
  const entries: Record<string, Json> = {};
  for (const key of Object.keys(module.source)) {
    const state = entryState(module, key);
    let baseContent: ReadonlyJSONValue | undefined;
    if (state?.kind === "waiting") {
      const read = await ops.baseJsonEntry(
        moduleFilePath,
        baseRecord,
        state.from,
      );
      if ("message" in read) {
        continue;
      }
      baseContent = read.content;
    }
    const read = resolveEntry(key, state, () => baseContent);
    if (read.kind === "content") {
      entries[key] = read.content as Json;
    }
  }
  return entries;
}

export function isEntries(source: unknown): source is Record<string, unknown> {
  return (
    typeof source === "object" && source !== null && !Array.isArray(source)
  );
}
