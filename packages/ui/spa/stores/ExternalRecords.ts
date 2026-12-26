import type { Json, ModuleFilePath, PreviewItem } from "@valbuild/core";
import {
  classifyExternalOverlay,
  entryState,
  externalStoreLimit,
  externalTextMatches,
  isExternalKeyPresent,
  mergeExternalKeyPage,
  mergeExternalSearchPage,
  resolveEntry,
  touchedExternalKeys,
  type ExternalKeysAnswer,
  type ExternalKeysPage,
  type ModuleContent,
} from "@valbuild/shared/internal";

/** What a store said, or why it did not, for the person looking. */
export type ExternalAnswer<T> =
  | { status: "success"; value: T }
  | {
      status: "error";
      message: string;
      /** Asking again can help: the adapter's word, or a request that was lost. */
      retryable: boolean;
    };

/**
 * The STORE behind an external record, through the app's adapter
 * (`/external/*`): published entries, with no pending edit on them.
 */
export type ExternalStoreSeam = {
  keys(
    moduleFilePath: ModuleFilePath,
    args: { cursor: string | null; limit: number },
  ): Promise<ExternalAnswer<ExternalKeysPage>>;
  /** Only the ones the store has. */
  entries(
    moduleFilePath: ModuleFilePath,
    keys: readonly string[],
  ): Promise<ExternalAnswer<ReadonlyMap<string, Json>>>;
  search(
    moduleFilePath: ModuleFilePath,
    query: { text: string; cursor: string | null; limit: number },
  ): Promise<
    ExternalAnswer<
      | { status: "hits"; hits: { key: string }[]; cursor: string | null }
      /** `search: false` on the adapter. */
      | { status: "declined" }
      /** The adapter has no `search`. */
      | { status: "derive" }
    >
  >;
};

/** A store's entries, in the shape `SourceStore` reads entries in. */
export function entriesOfStore(store: ExternalStoreSeam): FetchJsonEntries {
  return async (moduleFilePath, keys) => {
    const answer = await store.entries(moduleFilePath, keys);
    const results: Record<string, JsonEntryResult> = Object.create(null);
    for (const key of keys) {
      const content =
        answer.status === "success" ? answer.value.get(key) : undefined;
      results[key] =
        answer.status === "error"
          ? { status: "error", message: answer.message }
          : content === undefined
            ? { status: "missing" }
            : { status: "ok", content };
    }
    return results;
  };
}

/** An entry as a list shows it. */
export type ExternalRow = {
  key: string;
  /** What the item schema's `.preview()` calls it, if it does. */
  preview: PreviewItem | null;
};

export type ExternalRows = {
  rows: ExternalRow[];
  /** Pass it back for the next page; `null` on the last. */
  cursor: string | null;
};

import type {
  FetchJsonEntries,
  JsonEntryResult,
} from "./react/jsonEntriesBatch";

/**
 * What the pending edits do to an external record's keys, as one comparable
 * value: which entries they add, remove or rename. An edit INSIDE an entry
 * moves nothing here.
 */
export function editedKeysOf(content: ModuleContent | undefined): string {
  const edited: string[] = [];
  for (const [key, state] of content?.entries ?? []) {
    if (state.kind === "waiting" && state.from === key) continue;
    edited.push(`${state.kind === "deleted" ? "-" : "+"}${key}`);
  }
  return JSON.stringify(edited.sort());
}

type Kept = {
  stored: boolean;
  at: number;
  /**
   * A pending change touched it when it was last asked about. Once that is
   * gone it was published or discarded, by anyone, and the store is what knows.
   */
  edited: boolean;
};

/** Long enough that typing on a page does not ask per keystroke. */
const KEPT_FOR_MS = 30_000;

/** Rows per page of a list. */
const PAGE = 50;

/**
 * External records as the Studio shows them: the store's answer, with the
 * Studio's own edits on top. The merging is `externalOverlay.ts` in
 * `@valbuild/shared`, which the server's draft readers call too, so the two
 * agree on what is there.
 *
 * Nothing is held here but which keys exist, for a while (see {@link ask}). The
 * entries read are handed to the source store, which every field reads from, so
 * opening one that was listed asks nothing, and listing again brings what
 * changed in the store since.
 */
export class ExternalRecords {
  private readonly kept = new Map<ModuleFilePath, Map<string, Kept>>();

  constructor(
    private readonly store: ExternalStoreSeam,
    private readonly editsOf: (
      moduleFilePath: ModuleFilePath,
    ) => ModuleContent | undefined,
    private readonly previewsOf: (
      moduleFilePath: ModuleFilePath,
      entries: ReadonlyMap<string, Json>,
    ) => ReadonlyMap<string, PreviewItem>,
    /** Told every entry read from the store, as the store has it. */
    private readonly onRead: (
      moduleFilePath: ModuleFilePath,
      entries: ReadonlyMap<string, Json>,
    ) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** Makes the next {@link ask} ask the store: a publish, and Try again. */
  forget(): void {
    this.kept.clear();
  }

  /**
   * Which of these entries there are. The store's answer is kept per key for
   * a while, and never as "all of them": a store is not listed to check one
   * reference. A failure is not kept.
   */
  readonly ask = async (
    moduleFilePath: ModuleFilePath,
    keys: readonly string[],
  ): Promise<ExternalKeysAnswer> => {
    const kept = this.kept.get(moduleFilePath) ?? new Map<string, Kept>();
    this.kept.set(moduleFilePath, kept);
    const isEdited = (key: string) =>
      this.editsOf(moduleFilePath)?.entries.has(key) === true;
    const unknown = keys.filter((key) => {
      const answer = kept.get(key);
      return (
        answer === undefined ||
        this.now() - answer.at >= KEPT_FOR_MS ||
        (answer.edited && !isEdited(key))
      );
    });
    if (unknown.length > 0) {
      const answer = await this.store.entries(moduleFilePath, unknown);
      if (answer.status === "error") {
        return {
          status: "unavailable",
          message: answer.message,
          retryable: answer.retryable,
        };
      }
      for (const key of unknown) {
        kept.set(key, {
          stored: answer.value.has(key),
          at: this.now(),
          edited: false,
        });
      }
    }
    // Read after the wait: an edit can have landed during it.
    const edits = this.editsOf(moduleFilePath)?.entries;
    for (const key of keys) {
      const answer = kept.get(key);
      if (answer !== undefined) answer.edited = edits?.has(key) === true;
    }
    return {
      status: "answered",
      present: new Set(
        keys.filter((key) =>
          isExternalKeyPresent(
            key,
            edits?.get(key),
            kept.get(key)?.stored === true,
          ),
        ),
      ),
    };
  };

  /** One page of the record, in the store's order, new entries first. */
  async list(
    moduleFilePath: ModuleFilePath,
    cursor: string | null,
  ): Promise<ExternalAnswer<ExternalRows>> {
    const edits = this.editsOf(moduleFilePath);
    const touched = edits === undefined ? [] : touchedExternalKeys(edits);
    const stored = await this.storeEntries(moduleFilePath, touched);
    if (stored.status === "error") return stored;
    const overlay =
      edits === undefined
        ? { adds: [], removes: new Set<string>() }
        : classifyExternalOverlay(
            edits,
            new Map(touched.map((key) => [key, stored.value.has(key)])),
          );
    const page = await this.store.keys(moduleFilePath, {
      cursor,
      limit: externalStoreLimit(cursor, overlay, PAGE),
    });
    if (page.status === "error") return page;
    const merged = mergeExternalKeyPage(page.value, cursor, overlay);
    return this.withRows(moduleFilePath, merged.keys, merged.cursor);
  }

  /**
   * One page of what matches `text`. `null` when the store cannot be
   * searched: the caller has only what it has listed, and says so.
   */
  async search(
    moduleFilePath: ModuleFilePath,
    text: string,
    cursor: string | null,
  ): Promise<ExternalAnswer<ExternalRows | null>> {
    const found = await this.store.search(moduleFilePath, {
      text,
      cursor,
      limit: PAGE,
    });
    if (found.status === "error") return found;
    if (found.value.status !== "hits")
      return { status: "success", value: null };
    const edits = this.editsOf(moduleFilePath);
    const touched = edits === undefined ? [] : touchedExternalKeys(edits);
    let matches: string[] = [];
    if (cursor === null && touched.length > 0) {
      const edited = await this.entries(moduleFilePath, touched);
      if (edited.status === "error") return edited;
      matches = [...edited.value]
        .filter(([, content]) => externalTextMatches(content, text))
        .map(([key]) => key);
    }
    const page = mergeExternalSearchPage(
      found.value,
      cursor,
      new Set(touched),
      matches,
    );
    return this.withRows(
      moduleFilePath,
      page.hits.map((hit) => hit.key),
      page.cursor,
    );
  }

  /** One entry by its key, listed or not; `null` when there is none. */
  async row(
    moduleFilePath: ModuleFilePath,
    key: string,
  ): Promise<ExternalAnswer<ExternalRow | null>> {
    const res = await this.withRows(moduleFilePath, [key], null);
    return res.status === "error"
      ? res
      : { status: "success", value: res.value.rows[0] ?? null };
  }

  /** The entries with the edits applied; one that is not there is left out. */
  private async entries(
    moduleFilePath: ModuleFilePath,
    keys: readonly string[],
  ): Promise<ExternalAnswer<ReadonlyMap<string, Json>>> {
    const edits = this.editsOf(moduleFilePath);
    if (edits === undefined) return this.storeEntries(moduleFilePath, keys);
    const states = keys.map((key) => ({ key, state: entryState(edits, key) }));
    const needed = new Set<string>();
    for (const { state } of states) {
      if (state?.kind === "waiting") needed.add(state.from);
    }
    const stored = await this.storeEntries(moduleFilePath, [...needed]);
    if (stored.status === "error") return stored;
    const out = new Map<string, Json>();
    for (const { key, state } of states) {
      const read = resolveEntry(key, state, (from) => stored.value.get(from));
      if (read.kind === "content") {
        out.set(key, JSON.parse(JSON.stringify(read.content)));
      } else if (read.kind === "error" && stored.value.has(key)) {
        // An edit that does not fit: the entry is there, as the store has it.
        out.set(key, stored.value.get(key) ?? null);
      }
    }
    return { status: "success", value: out };
  }

  private async storeEntries(
    moduleFilePath: ModuleFilePath,
    keys: readonly string[],
  ): Promise<ExternalAnswer<ReadonlyMap<string, Json>>> {
    if (keys.length === 0) return { status: "success", value: new Map() };
    const answer = await this.store.entries(moduleFilePath, keys);
    if (answer.status === "success") this.onRead(moduleFilePath, answer.value);
    return answer;
  }

  private async withRows(
    moduleFilePath: ModuleFilePath,
    keys: readonly string[],
    cursor: string | null,
  ): Promise<ExternalAnswer<ExternalRows>> {
    const read = await this.entries(moduleFilePath, keys);
    if (read.status === "error") return read;
    const previews = this.previewsOf(moduleFilePath, read.value);
    return {
      status: "success",
      value: {
        rows: keys
          .filter((key) => read.value.has(key))
          .map((key) => ({ key, preview: previews.get(key) ?? null })),
        cursor,
      },
    };
  }
}
