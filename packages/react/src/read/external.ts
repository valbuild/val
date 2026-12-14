import {
  Internal,
  type ModuleFilePath,
  type SelectorSource,
  type ValExternalModule,
  type ValModule,
} from "@valbuild/core";
import type { JsonEntryContentOf } from "../stega/stegaEncode";
import { encodeExternalEntry, encodeExternalRecord } from "./jsonValues";

/*
 * Reading `.external()` records from a page's server: the half of
 * `fetchVal`, `fetchValKey`, `fetchValKeys`, `fetchValEntries` and
 * `fetchValCount` that both frameworks share. The reading itself -- the
 * adapter, the draft on top, which request is an editor's -- is
 * `createExternalReaders` in `@valbuild/server/internal`; this package cannot
 * import that, so it names what it needs of it structurally, and edit-tags
 * what comes back.
 */

/** A page of an external record's keys. */
export type ExternalKeysPage = {
  keys: string[];
  /** Pass it back for the next page; `null` on the last. */
  cursor: string | null;
};

/** How many entries an external record has. */
export type ExternalCount =
  /** `exact: false` means "at least": Val stopped counting. */
  | { count: number; exact: boolean }
  /** The adapter has `count: false`. Not zero. */
  | "unavailable";

/** What the readers need of `createExternalReaders`. */
export type ExternalSource = {
  all(
    path: ModuleFilePath,
  ): Promise<{ entries: [string, unknown][]; draft: boolean }>;
  keys(
    path: ModuleFilePath,
    args: { cursor: string | null; limit: number },
  ): Promise<ExternalKeysPage>;
  entries(
    path: ModuleFilePath,
    keys: readonly string[],
  ): Promise<{ entries: [string, unknown][]; draft: boolean }>;
  count(path: ModuleFilePath): Promise<ExternalCount>;
};

/** The file an external module is defined in: what its adapter is bound to. */
export function externalModulePath(
  module: ValExternalModule | ValModule<SelectorSource>,
): ModuleFilePath {
  const path = Internal.getValPath(module);
  if (path === undefined) {
    throw new Error(
      "This is not a Val module: pass the default export of a .val.ts file.",
    );
  }
  return Internal.splitModuleFilePathAndModulePath(path)[0];
}

/**
 * The external readers of one framework binding, over its source.
 *
 * `fetchVal` of an external module reads the WHOLE record through the
 * adapter, every render: allowed, because a page should not have to change
 * when its content moves into a store, and `fetchValKeys` /
 * `fetchValEntries` are there for reading a page at a time.
 */
export function externalReaders(source: () => ExternalSource) {
  return {
    /** `fetchVal` of an external module: every entry, edit-tagged. */
    async all(module: ValModule<SelectorSource>) {
      const path = externalModulePath(module);
      const read = await source().all(path);
      return {
        value: encodeExternalRecord(module, read.entries, read.draft),
        path,
      };
    },

    /** `fetchValKey` of an external module: one entry, or `undefined`. */
    async one(module: ValModule<SelectorSource>, key: string) {
      const read = await source().entries(externalModulePath(module), [key]);
      const found = read.entries.find(([entryKey]) => entryKey === key);
      return found === undefined
        ? undefined
        : encodeExternalEntry(module, key, found[1], read.draft);
    },

    /**
     * One page of an external record's keys, with an editor's draft on top:
     * new entries first on the first page, removed ones left out.
     */
    fetchValKeys: async (
      module: ValExternalModule,
      opts: { cursor?: string | null; limit?: number } = {},
    ): Promise<ExternalKeysPage> =>
      source().keys(externalModulePath(module), {
        cursor: opts.cursor ?? null,
        limit: opts.limit ?? 100,
      }),

    /**
     * The given entries of an external record, by key, in the order asked.
     * A key the store does not have (or a draft removed) is not in the map.
     */
    fetchValEntries: async <T extends ValExternalModule>(
      module: T,
      keys: readonly string[],
    ): Promise<Map<string, JsonEntryContentOf<T>>> => {
      const read = await source().entries(externalModulePath(module), keys);
      const out = new Map<string, JsonEntryContentOf<T>>();
      for (const [key, content] of read.entries) {
        out.set(key, encodeExternalEntry(module, key, content, read.draft));
      }
      return out;
    },

    /**
     * How many entries an external record has, with an editor's draft
     * counted. `"unavailable"` when the adapter has `count: false`.
     */
    fetchValCount: async (module: ValExternalModule): Promise<ExternalCount> =>
      source().count(externalModulePath(module)),
  };
}

export type ExternalReaderFunctions = ReturnType<typeof externalReaders>;
