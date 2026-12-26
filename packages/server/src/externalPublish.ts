import {
  Internal,
  type ModuleFilePath,
  type PatchId,
  type SelectorSource,
  type SerializedSchema,
  type SourcePath,
  type ValidationError,
} from "@valbuild/core";
import { deepEqual, type ReadonlyJSONValue } from "@valbuild/core/patch";
import {
  applyChain,
  externalReferenceOf,
  resolveEntry,
} from "@valbuild/shared/internal";
import { STORE_ONLY, externalLabelOf } from "./externalReads";
import type { ExternalBinding, ExternalCallOpts } from "./externalRegistry";
import { jsonEntriesAt } from "./jsonEntriesAt";
import { validateJsonValuesEntries } from "./validateJsonValues";
import type {
  OrderedPatches,
  PatchAnalysis,
  Schemas,
  Sources,
  ValOps,
} from "./ValOps";

/**
 * Publishing the edits to external records. See "Publishing it" in
 * `architecture/content-versions.md`.
 *
 * Three steps, around the commit of everything else:
 *
 * 1. {@link ExternalPublish.write}: `put` what is new or changed.
 * 2. The commit, which is the caller's and never holds one of these patches.
 * 3. {@link ExternalPublish.remove}: `delete` what is removed.
 *
 * So no published page points at an entry that is not there yet, or no longer.
 *
 * Each step takes its patches OUT of the store of pending changes as soon as
 * it has written them. They are edits to an entry ("add a tag"), not contents,
 * and what they were made on has just changed: left pending when the commit
 * then failed, the next publish would add the tag twice.
 */
type Pending = OrderedPatches["patches"][number];

/** A change that stays pending after a publish, and what to say about it. */
export type KeptPatches = { patchIds: PatchId[]; message: string };

export type ExternalStep = {
  /** No longer pending. */
  published: PatchId[];
  kept: KeptPatches[];
  /** See `headVersion` on `/save`. */
  headVersion?: number;
};

/** The changes to one record that could not be published. */
export type ExternalFailure = KeptPatches & {
  /** Entries they would have written: the store may not have them. */
  unwritten: ReadonlyMap<ModuleFilePath, ReadonlySet<string>>;
};

/**
 * Every answer names what is left pending. Whether that stops the publish is
 * the caller's: where a publish is one commit it does, and in local
 * development, which saves as people type, the rest is saved without it.
 */
export type ExternalPublish = {
  /** Whether there is anything to do. */
  readonly any: boolean;
  /** Records whose changes cannot be published at all. */
  readonly failures: readonly ExternalFailure[];
  /**
   * Removals of entries that `content` still points at. Asked before
   * {@link write}, and not written after: they stay pending.
   */
  stillReferenced(
    content: PatchAnalysis & OrderedPatches,
  ): Promise<KeptPatches[]>;
  /**
   * Removals the running site still points at: they wait for the deploy.
   * For a server whose commit is not live until something is built.
   */
  waitForDeploy(): Promise<KeptPatches[]>;
  /** Stops at the first record that fails, when `stopAtFailure`. */
  write(stopAtFailure: boolean): Promise<{
    step: ExternalStep;
    failures: ExternalFailure[];
  }>;
  remove(): Promise<ExternalStep>;
  /**
   * One of `failures` that `content` needs: it points at an unwritten entry,
   * which nothing did before.
   */
  neededBy(
    content: PatchAnalysis & OrderedPatches,
    failures: readonly ExternalFailure[],
  ): Promise<ExternalFailure | null>;
};

/** Patches that touch the same entries, which are published together. */
type Group = {
  patchIds: PatchId[];
  /** Written at step 1. */
  puts: Map<string, ReadonlyJSONValue>;
  /**
   * Written at step 3, with the removals: an entry the store has, edited by
   * a change that also removes another. Its patches stay pending until then,
   * so it must not have been written before (see the top of the file).
   */
  latePuts: Map<string, ReadonlyJSONValue>;
  deletes: Set<string>;
};
type RecordPlan = {
  binding: ExternalBinding;
  groups: Group[];
};

/**
 * What publishing `patches` does to the stores, or why it cannot be done, and
 * the patches that are left: everything that is not an external record's.
 * Reads the stores, and writes nothing.
 */
export async function planExternalPublish(
  ops: ValOps,
  patches: Pending[],
  opts: ExternalCallOpts,
): Promise<{ plan: ExternalPublish; content: Pending[] }> {
  const schemas = await ops.getSchemas();
  const serialized: Partial<Record<ModuleFilePath, SerializedSchema>> = {};
  const byModule = new Map<ModuleFilePath, Pending[]>();
  const content: Pending[] = [];
  for (const patch of patches) {
    const schema = (serialized[patch.path] ??=
      schemas[patch.path]?.["executeSerialize"]());
    if (externalLabelOf(schema) === null) {
      content.push(patch);
    } else if (patch.appliedAt === null) {
      const of = byModule.get(patch.path) ?? [];
      of.push(patch);
      byModule.set(patch.path, of);
    }
  }
  const records: RecordPlan[] = [];
  const failures: ExternalFailure[] = [];
  for (const [path, chain] of byModule) {
    const planned =
      ops.currentProposal() !== null
        ? { error: externalInProposal(externalLabelOf(serialized[path])) }
        : await planRecord(ops, schemas, path, serialized[path], chain, opts);
    if ("error" in planned) {
      failures.push({
        patchIds: chain.map((patch) => patch.patchId),
        message: planned.error,
        unwritten: new Map([
          [path, new Set(groupsOf(chain).flatMap(({ keys }) => [...keys]))],
        ]),
      });
    } else {
      records.push(planned);
    }
  }
  return {
    plan: publishOf(ops, schemas, records, failures, opts),
    content,
  };
}

/** An external record's entries are the live site's, whoever is looking. */
export function externalInProposal(label: string | null): string {
  return `Entries of '${label}' cannot be changed in a proposal: publishing them changes the live site at once. Change them on the site instead.`;
}

async function planRecord(
  ops: ValOps,
  schemas: Schemas,
  path: ModuleFilePath,
  serialized: SerializedSchema | undefined,
  chain: Pending[],
  opts: ExternalCallOpts,
): Promise<RecordPlan | { error: string }> {
  const binding = ops.externalBinding(path);
  if (binding === null) {
    return {
      error: `The app has no adapter for ${path}, so its entries cannot be published. A developer adds one with entry() in the app's \`external\` option.`,
    };
  }
  const { module, failed } = applyChain(STORE_ONLY, chain, serialized);
  if (failed !== null) {
    return {
      error: `A change to '${binding.label}' cannot be published: ${failed.message}. Discard it, and make it again.`,
    };
  }
  // What the edits were made on, and what is there already.
  const needed = new Set(module.entries.keys());
  for (const state of module.entries.values()) {
    if (state.kind === "waiting") needed.add(state.from);
  }
  const got = await binding.get([...needed], opts);
  if (got.status === "error") {
    return { error: storeFailed(binding, "read", got.error.message) };
  }
  const stored = (key: string) => jsonOf(got.value.get(key));

  const groups: Group[] = [];
  const entries: Record<string, ReadonlyJSONValue> = Object.create(null);
  for (const { patchIds, keys } of groupsOf(chain)) {
    const group: Group = {
      patchIds,
      puts: new Map(),
      latePuts: new Map(),
      deletes: new Set(),
    };
    for (const key of keys) {
      // Added and removed again: the store never had it.
      if (
        module.entries.get(key)?.kind === "deleted" &&
        stored(key) !== undefined
      ) {
        if (!binding.deletable) {
          return {
            error: `'${key}' cannot be removed from '${binding.label}': its schema says nobody may remove an entry. Discard the change that removes it.`,
          };
        }
        group.deletes.add(key);
      }
    }
    for (const key of keys) {
      const state = module.entries.get(key);
      const read = resolveEntry(key, state, stored);
      if (read.kind === "error") {
        return {
          error: `The change to '${key}' in '${binding.label}' cannot be published: ${read.message}. Discard it, and make it again.`,
        };
      }
      if (read.kind === "missing") continue;
      entries[key] = read.content;
      const before = stored(key);
      if (before !== undefined && deepEqual(before, read.content)) continue;
      const late =
        group.deletes.size > 0 &&
        state?.kind === "waiting" &&
        before !== undefined;
      (late ? group.latePuts : group.puts).set(key, read.content);
    }
    groups.push(group);
  }

  const wrong = mistyped(schemas, path, entries);
  if (wrong !== null) {
    return {
      error: `'${binding.label}' was not published: ${wrong}`,
    };
  }
  return { binding, groups };
}

/**
 * The store takes what the schema says, whatever was sent to be published:
 * the adapter writes typed columns. Only what has the wrong TYPE is refused
 * here; the rest of validation is the Studio's, as for all content, because it
 * depends on who is publishing.
 */
function mistyped(
  schemas: Schemas,
  path: ModuleFilePath,
  entries: Record<string, ReadonlyJSONValue>,
): string | null {
  const errors = schemas[path]?.["executeValidateRead"](
    path as string as SourcePath,
    entries as SelectorSource,
  );
  for (const [at, found] of Object.entries(errors || {})) {
    const error = found.find((one) => one.typeError === true);
    if (error !== undefined) return `${error.message} (${at})`;
  }
  return null;
}

type Touched = { patchIds: PatchId[]; keys: Set<string> };

/** The chain's patches, by the entries they share. Order kept. */
function groupsOf(chain: Pending[]): Touched[] {
  let groups: Touched[] = [];
  for (const { patchId, patch } of chain) {
    const keys = new Set<string>();
    for (const op of patch) {
      keys.add(op.path[0]);
      if (op.op === "move" || op.op === "copy") keys.add(op.from[0]);
    }
    const joined: Touched = { patchIds: [], keys };
    const apart: Touched[] = [];
    for (const group of groups) {
      if ([...group.keys].some((key) => keys.has(key))) {
        joined.patchIds.push(...group.patchIds);
        for (const key of group.keys) keys.add(key);
      } else {
        apart.push(group);
      }
    }
    joined.patchIds.push(patchId);
    groups = [...apart, joined];
  }
  return groups;
}

function publishOf(
  ops: ValOps,
  schemas: Schemas,
  records: RecordPlan[],
  planFailures: ExternalFailure[],
  opts: ExternalCallOpts,
): ExternalPublish {
  const removals = new Map<ModuleFilePath, Set<string>>();
  for (const { binding, groups } of records) {
    const keys = new Set(groups.flatMap((group) => [...group.deletes]));
    if (keys.size > 0) removals.set(binding.moduleFilePath, keys);
  }

  /** No longer pending: they are in the store. */
  const settle = async (
    binding: ExternalBinding,
    groups: Group[],
    keys: string[],
  ): Promise<ExternalStep> => {
    ops.externalCounts.forget(binding);
    await binding.published(keys);
    const patchIds = groups.flatMap((group) => group.patchIds);
    if (patchIds.length === 0) return { published: [], kept: [] };
    const res = await ops.deletePatches(patchIds);
    const { deleted } = res;
    const left =
      deleted === undefined
        ? patchIds
        : patchIds.filter((patchId) => res.errors?.[patchId] !== undefined);
    if (left.length === 0) {
      return {
        published: patchIds,
        kept: [],
        ...("headVersion" in res && res.headVersion !== undefined
          ? { headVersion: res.headVersion }
          : {}),
      };
    }
    Internal.log.error(
      `'${binding.label}' was written, but its changes are still pending`,
      res,
    );
    return {
      published: patchIds.filter((patchId) => !left.includes(patchId)),
      kept: [
        {
          patchIds: left,
          message: `The changes to '${binding.label}' are live, but Val could not mark them as published. Discard them: what is live stays.`,
        },
      ],
    };
  };

  /** Groups whose removals wait for the deploy: still pending after this. */
  const waiting = new Set<Group>();
  /** These groups' removals are not made: their patches stay pending. */
  const hold = (
    used: readonly Used[],
    message: (used: Used, more: number) => string,
  ): KeptPatches[] => {
    const kept: KeptPatches[] = [];
    for (const { binding, groups } of records) {
      for (const group of groups) {
        const by = used.filter(
          (reference) =>
            reference.moduleFilePath === binding.moduleFilePath &&
            group.deletes.has(reference.key),
        );
        if (by.length === 0) continue;
        kept.push({
          patchIds: group.patchIds,
          message: message(by[0], by.length - 1),
        });
        // Not at step 3. What it adds is written all the same.
        group.deletes.clear();
        group.latePuts.clear();
        waiting.add(group);
      }
    }
    return kept;
  };

  return {
    any: records.length > 0 || planFailures.length > 0,
    failures: planFailures,

    async stillReferenced(content) {
      if (removals.size === 0) return [];
      const serialized = await ops.getSerializedSchemas();
      const used: Used[] = [];
      for (const { binding, groups } of records) {
        for (const group of groups) {
          const entries = Object.fromEntries([
            ...group.puts,
            ...group.latePuts,
          ]);
          used.push(
            ...referencesOf(
              schemas[binding.moduleFilePath]?.["executeValidateRead"](
                binding.moduleFilePath as string as SourcePath,
                entries as SelectorSource,
              ) || {},
              serialized,
              removals,
            ),
          );
        }
      }
      used.push(...(await referencesIn(ops, schemas, content, removals)));
      return hold(used, stillUsed);
    },

    async waitForDeploy() {
      if (removals.size === 0) return [];
      const live = await referencesTo(
        ops,
        schemas,
        await ops.getBaseSources(),
        [],
        removals,
      );
      return hold(
        live,
        (used) =>
          `'${used.key}' is still in '${used.label}': the live site uses it, in ${used.at}, until the new version is live. Publish again then to remove it.`,
      );
    },

    async write(stopAtFailure) {
      const step: ExternalStep = { published: [], kept: [] };
      const failures: ExternalFailure[] = [];
      for (const { binding, groups } of records) {
        const puts = new Map(groups.flatMap((group) => [...group.puts]));
        const res = await binding.put(puts, opts);
        if (res.status === "error") {
          failures.push({
            patchIds: groups.flatMap((group) => group.patchIds),
            message:
              storeFailed(binding, "save to", res.error.message) +
              alreadyLive(step.published.length > 0),
            unwritten: new Map([
              [binding.moduleFilePath, new Set(puts.keys())],
            ]),
          });
          // Nor what it removes: its patches are kept whole.
          groups.length = 0;
          if (stopAtFailure) break;
          continue;
        }
        const done = groups.filter(
          (group) => group.deletes.size === 0 && !waiting.has(group),
        );
        add(step, await settle(binding, done, [...puts.keys()]));
      }
      return { step, failures };
    },

    async remove() {
      const step: ExternalStep = { published: [], kept: [] };
      for (const { binding, groups } of records) {
        const left = groups.filter((group) => group.deletes.size > 0);
        if (left.length === 0) continue;
        const deletes = left.flatMap((group) => [...group.deletes]);
        const puts = new Map(left.flatMap((group) => [...group.latePuts]));
        /*
         * Removed before written: if the second fails, what is still pending
         * says so when it is published again. The other way around it would
         * apply the edits twice, and say nothing.
         */
        const removed = await binding.delete(deletes, opts);
        const res =
          removed.status === "error" ? removed : await binding.put(puts, opts);
        if (res.status === "error") {
          step.kept.push({
            patchIds: left.flatMap((group) => group.patchIds),
            message: storeFailed(binding, "remove from", res.error.message),
          });
          continue;
        }
        add(step, await settle(binding, left, [...deletes, ...puts.keys()]));
      }
      return step;
    },

    async neededBy(content, failures) {
      for (const failure of failures) {
        const used = await referencesIn(
          ops,
          schemas,
          content,
          failure.unwritten,
        );
        // What the content on disk points at already is not this save's to
        // stop: it was there before the store went down.
        const before = await referencesTo(
          ops,
          schemas,
          await ops.getBaseSources(),
          [],
          failure.unwritten,
        );
        for (const { moduleFilePath, key } of used) {
          if (
            before.some(
              (one) => one.moduleFilePath === moduleFilePath && one.key === key,
            )
          ) {
            continue;
          }
          // One the store has already is no reason to stop, if it can say so.
          const got = await ops
            .externalBinding(moduleFilePath)
            ?.get([key], opts);
          if (got?.status !== "success" || got.value.get(key) === null) {
            return failure;
          }
        }
      }
      return null;
    },
  };
}

function add(step: ExternalStep, next: ExternalStep): void {
  step.published.push(...next.published);
  step.kept.push(...next.kept);
  if (next.headVersion !== undefined) step.headVersion = next.headVersion;
}

/** What to add to a failure when the stores were already written. */
export function alreadyLive(written: boolean): string {
  return written
    ? " Changes to entries in the app's own store were saved before that, and are live."
    : "";
}

function storeFailed(
  binding: ExternalBinding,
  what: "read" | "save to" | "remove from",
  details: string,
): string {
  Internal.log.error(`could not ${what} '${binding.label}'`, details);
  return `Could not ${what} '${binding.label}': the app's store for it answered with an error (${details}). Your changes are kept: publish again to retry.`;
}

type Used = {
  moduleFilePath: ModuleFilePath;
  key: string;
  label: string;
  at: string;
};

function stillUsed(used: Used, more: number): string {
  return `'${used.key}' cannot be removed from '${used.label}': it is used in ${used.at}${
    more > 0 ? ` and ${more} other place${more > 1 ? "s" : ""}` : ""
  }. Pick another entry there, or discard the removal.`;
}

function referencesOf(
  errors: Record<string, ValidationError[]>,
  schemas: Partial<Record<ModuleFilePath, SerializedSchema>>,
  to: ReadonlyMap<ModuleFilePath, ReadonlySet<string>>,
): Used[] {
  const used: Used[] = [];
  for (const [at, found] of Object.entries(errors)) {
    for (const error of found) {
      const reference = externalReferenceOf(error, schemas);
      if (
        reference !== null &&
        to.get(reference.moduleFilePath)?.has(reference.key)
      ) {
        used.push({ ...reference, at });
      }
    }
  }
  return used;
}

/** {@link referencesTo}, in the content a publish leaves. */
async function referencesIn(
  ops: ValOps,
  schemas: Schemas,
  content: PatchAnalysis & OrderedPatches,
  to: ReadonlyMap<ModuleFilePath, ReadonlySet<string>>,
): Promise<Used[]> {
  const { sources } = await ops.getSourcesWithPatchesApplied(content);
  const unpublished = content.patches.filter((patch) =>
    content.patchesByModule[patch.path]?.some(
      ({ patchId }) => patchId === patch.patchId,
    ),
  );
  return referencesTo(ops, schemas, sources, unpublished, to);
}

/**
 * Every `s.keyOf()` in the project's own content that names one of these
 * entries. Not those inside entries of OTHER external records: finding them
 * would read whole stores.
 */
async function referencesTo(
  ops: ValOps,
  schemas: Schemas,
  sources: Sources,
  chain: Pending[],
  to: ReadonlyMap<ModuleFilePath, ReadonlySet<string>>,
): Promise<Used[]> {
  const serialized = await ops.getSerializedSchemas();
  const used: Used[] = [];
  for (const pathS of Object.keys(schemas)) {
    const path = pathS as ModuleFilePath;
    const schema = schemas[path];
    const source = sources[path];
    if (source === undefined) continue;
    const errors =
      schema["executeValidate"](path as string as SourcePath, source) || {};
    used.push(...referencesOf(errors, serialized, to));
    const entries = await validateJsonValuesEntries(
      schema,
      source,
      path,
      await jsonEntriesAt(ops, schemas, path, chain),
    );
    used.push(...referencesOf(entries.errors, serialized, to));
  }
  return used;
}

/** See `jsonOf` in `externalReads.ts`; absent stays absent. */
function jsonOf(value: unknown): ReadonlyJSONValue | undefined {
  return value === undefined || value === null
    ? undefined
    : JSON.parse(JSON.stringify(value));
}
