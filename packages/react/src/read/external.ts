import {
  Internal,
  RecordSchema,
  type ModuleFilePath,
  type ResolvableModule,
  type SelectorSource,
  type SourceObject,
  type ExternalRecordSrc,
  type ValExternalModule,
  type ValModule,
  type ValView,
} from "@valbuild/core";
import type { RecordEntryOf } from "../stega/stegaEncode";
import {
  encodeExternalEntry,
  encodeExternalRecord,
  externalModulePath,
  isExternalModule,
  viewedExternalModule,
  isJsonValuesRecordSchema,
} from "./jsonValues";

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
  };
}

/** A record module, wherever its entries are. */
export type RecordModule =
  | ResolvableModule
  | ValExternalModule
  /** A view of one (`s.view()`). */
  | ValView<ExternalRecordSrc>;

function isViewOfExternal(
  module: RecordModule,
): module is ValView<ExternalRecordSrc> {
  return !isExternalModule(module) && viewedExternalModule(module) !== null;
}

/** Where a record is read from, itself or through a view of it. */
export function recordIn(
  module: RecordModule,
):
  | { external: ValModule<SelectorSource> }
  | { external: null; repository: ResolvableModule } {
  const external = viewedExternalModule(module);
  if (external !== null) return { external };
  if (isExternalModule(module) || isViewOfExternal(module)) {
    throw new Error("unreachable: an external record was just looked for");
  }
  return { external: null, repository: module };
}

/** How a framework binding reads a record that is not external. */
export type RepositoryRecordReads = {
  /** The record, with `.jsonValues()` entries left as their markers. */
  record(module: ResolvableModule): Promise<unknown>;
  /** One `.jsonValues()` entry. */
  entry(module: ResolvableModule, key: string): Promise<unknown>;
};

/**
 * `fetchValKeys`, `fetchValEntries` and `fetchValCount`: a record read a page
 * at a time.
 *
 * Of ANY record, with the same answers: where a record's entries are -- in
 * the code, in JSON files or in a store -- is not the page's business, so a
 * page that pages through one does not change when its content moves.
 */
export function recordReaders(
  source: () => ExternalSource,
  repository: RepositoryRecordReads,
) {
  /** A repository record's entries by key, `.jsonValues()` ones as markers. */
  const entriesOf = async (
    module: ResolvableModule,
  ): Promise<Map<string, unknown>> => {
    const target = Internal.resolveViewedModule<SourceObject>(module);
    if (!(Internal.getSchema(target) instanceof RecordSchema)) {
      throw new Error(
        `'${String(Internal.getValPath(target))}' is not a record: fetchValKeys, fetchValEntries and fetchValCount read the entries of an s.record() or an s.router().`,
      );
    }
    const record = await repository.record(module);
    // A nullable record that is null has no entries.
    return new Map(
      typeof record === "object" && record !== null
        ? Object.entries(record)
        : [],
    );
  };

  /*
   * Overloads over a widened implementation, as `fetchValKey` has: a check on
   * a generic module narrows nothing in its other branch.
   */
  function fetchValEntries<T extends RecordModule>(
    module: T,
    keys: readonly string[],
  ): Promise<Map<string, RecordEntryOf<T>>>;
  async function fetchValEntries(
    module: RecordModule,
    keys: readonly string[],
  ): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    const at = recordIn(module);
    if (at.external !== null) {
      const { external } = at;
      const read = await source().entries(externalModulePath(external), keys);
      for (const [key, content] of read.entries) {
        out.set(key, encodeExternalEntry(external, key, content, read.draft));
      }
      return out;
    }
    if (
      isJsonValuesRecordSchema(
        Internal.getSchema(
          Internal.resolveViewedModule<SourceObject>(at.repository),
        ),
      )
    ) {
      const read = await Promise.all(
        keys.map((key) => repository.entry(at.repository, key)),
      );
      keys.forEach((key, i) => {
        if (read[i] !== undefined) out.set(key, read[i]);
      });
      return out;
    }
    const entries = await entriesOf(at.repository);
    for (const key of keys) {
      if (entries.has(key)) out.set(key, entries.get(key));
    }
    return out;
  }

  return {
    /**
     * One page of a record's keys, with an editor's draft on top. An external
     * record's are in its store's order (new entries first), any other's in
     * the order the record is written in.
     */
    async fetchValKeys(
      module: RecordModule,
      opts: { cursor?: string | null; limit?: number } = {},
    ): Promise<ExternalKeysPage> {
      const cursor = opts.cursor ?? null;
      const limit = Math.max(1, opts.limit ?? 100);
      const at = recordIn(module);
      if (at.external !== null) {
        return source().keys(externalModulePath(at.external), {
          cursor,
          limit,
        });
      }
      return pageOf(
        [...(await entriesOf(at.repository)).keys()],
        cursor,
        limit,
      );
    },

    /**
     * The given entries, by key, in the order asked. A key the record does
     * not have (or a draft removed) is not in the map.
     */
    fetchValEntries,

    /**
     * How many entries a record has, with an editor's draft counted.
     * `"unavailable"` when an external record's adapter has `count: false`.
     */
    async fetchValCount(module: RecordModule): Promise<ExternalCount> {
      const at = recordIn(module);
      return at.external !== null
        ? source().count(externalModulePath(at.external))
        : { count: (await entriesOf(at.repository)).size, exact: true };
    },
  };
}

/**
 * A page of a repository record's keys. The cursor is the last key given and
 * where it was: an entry added or removed before it moves neither the page
 * nor the end, and one removed itself leaves its place to go on from.
 */
function pageOf(
  keys: string[],
  cursor: string | null,
  limit: number,
): ExternalKeysPage {
  let from = 0;
  if (cursor !== null) {
    const [, at, key] = /^(\d+):([\s\S]*)$/.exec(cursor) ?? [];
    if (at === undefined || key === undefined) {
      throw new Error(
        "This is not a cursor fetchValKeys gave for this record: start again without one.",
      );
    }
    const found = keys.indexOf(key);
    from = found === -1 ? Number(at) : found + 1;
  }
  const page = keys.slice(from, from + limit);
  const last = from + page.length - 1;
  return {
    keys: page,
    cursor: last + 1 < keys.length ? `${last}:${keys[last]}` : null,
  };
}

export type RecordReaderFunctions = ReturnType<typeof recordReaders>;
