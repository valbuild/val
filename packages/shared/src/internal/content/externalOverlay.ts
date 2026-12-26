import type { EntryState, ModuleContent } from "./applyChain";

/**
 * What a reader of an external record sees: the STORE's answer with the
 * pending edits on top. See "External records" in
 * `architecture/content-versions.md`.
 *
 * One implementation, two callers -- Val's server (over the head's chain) and
 * the Studio (over its view, its own unconfirmed edits included) -- so the key
 * list, the count and the entries cannot disagree between them, or with each
 * other. They disagreed when each was computed on its own: an add and a
 * remove counted 2 against 3 keys listed, and a replace of an existing entry
 * was counted as an add.
 */

/**
 * The keys a chain touched: the only ones whose presence the overlay can
 * change, and so the only ones a listing has to ask the store about.
 */
export function touchedExternalKeys(module: ModuleContent): string[] {
  return [...module.entries.keys()];
}

/**
 * How the overlay changes the store's key set, once the store has said which
 * of the touched keys it has.
 */
export type ExternalOverlayKeys = {
  /** Present with the edits, absent in the store: new entries. Sorted. */
  readonly adds: readonly string[];
  /** Absent with the edits, present in the store: entries being removed. */
  readonly removes: ReadonlySet<string>;
};

/**
 * Is this entry there, with the edits? `stored` is whether the store has it;
 * `state` is `undefined` for a key no edit touched.
 *
 * A touched key is there unless the chain removed it, with one exception: a
 * key that is only being EDITED (`waiting` on itself) is there exactly when
 * the store has it -- an edit does not create an entry, and one to a missing
 * entry is an error when it is read.
 */
export function isExternalKeyPresent(
  key: string,
  state: EntryState | undefined,
  stored: boolean,
): boolean {
  if (state === undefined || state.kind === "error") return stored;
  if (state.kind === "deleted") return false;
  return state.kind === "waiting" && state.from === key ? stored : true;
}

/**
 * Classify the touched keys against the store.
 *
 * `inStore` answers for every key {@link touchedExternalKeys} returned
 * (`get` of those keys, `null` meaning absent). A key it does not answer for is
 * taken to be absent, which can only make a remove disappear, never invent an
 * entry. Whether a key is there with the edits is {@link isExternalKeyPresent}.
 */
export function classifyExternalOverlay(
  module: ModuleContent,
  inStore: ReadonlyMap<string, boolean>,
): ExternalOverlayKeys {
  const adds: string[] = [];
  const removes = new Set<string>();
  for (const [key, state] of module.entries) {
    const stored = inStore.get(key) === true;
    const present = isExternalKeyPresent(key, state, stored);
    if (present && !stored) {
      adds.push(key);
    } else if (!present && stored) {
      removes.add(key);
    }
  }
  adds.sort();
  return { adds, removes };
}

/** One page of keys, as the store pages them. */
export type ExternalKeysPage = {
  readonly keys: readonly string[];
  /** `null` on the last page. */
  readonly cursor: string | null;
};

/**
 * How many keys to ask the STORE for, for a page of `limit` with the edits on
 * top: the first page carries the new entries, so the store fills the rest.
 * At least one, so a page of nothing but new entries still learns whether the
 * store has more.
 */
export function externalStoreLimit(
  cursor: string | null,
  overlay: ExternalOverlayKeys,
  limit: number,
): number {
  return cursor === null ? Math.max(1, limit - overlay.adds.length) : limit;
}

/**
 * A page of keys with the edits on top.
 *
 * New entries lead the FIRST page (the one asked for with cursor `null`), so
 * an editor sees what they just added, and only once however far they page.
 * Removed entries are left out of every page. A store key that is also a new
 * entry -- someone put it in the store meanwhile -- is listed once. The cursor
 * is the store's, untouched.
 */
export function mergeExternalKeyPage(
  page: ExternalKeysPage,
  cursor: string | null,
  overlay: ExternalOverlayKeys,
): ExternalKeysPage {
  const keys: string[] = cursor === null ? [...overlay.adds] : [];
  const listed = new Set(keys);
  for (const key of page.keys) {
    if (overlay.removes.has(key) || listed.has(key)) {
      continue;
    }
    listed.add(key);
    keys.push(key);
  }
  return { keys, cursor: page.cursor };
}

/** The store's count, as `ExternalBinding.count` answers it. */
export type ExternalCountAnswer =
  | {
      readonly status: "counted";
      readonly count: number;
      readonly exact: boolean;
    }
  | { readonly status: "declined" };

/**
 * The count with the edits on top: the same classification the key list
 * uses, so the two agree. `exact` is the store's; declined stays declined --
 * a draft does not turn "the store will not say" into a number.
 */
export function mergeExternalCount(
  count: ExternalCountAnswer,
  overlay: ExternalOverlayKeys,
): ExternalCountAnswer {
  if (count.status === "declined") {
    return count;
  }
  return {
    status: "counted",
    count: Math.max(
      0,
      count.count + overlay.adds.length - overlay.removes.size,
    ),
    exact: count.exact,
  };
}

/**
 * Does an entry's content contain `text`? Case-insensitive, over its string
 * leaves: what the overlay's own entries are matched with, since a store's
 * `search` sees only published content and cannot see a draft.
 */
export function externalTextMatches(content: unknown, text: string): boolean {
  const needle = text.trim().toLowerCase();
  if (needle === "") return false;
  const walk = (node: unknown): boolean => {
    if (typeof node === "string") return node.toLowerCase().includes(needle);
    if (Array.isArray(node)) return node.some(walk);
    if (typeof node === "object" && node !== null) {
      return Object.values(node).some(walk);
    }
    return false;
  };
  return walk(content);
}

/**
 * A page of search hits with the edits on top.
 *
 * The overlay answers for every key it touched, and on the FIRST page only:
 * its matches lead that page, and a store hit on a touched key is dropped on
 * every page, because the store's copy is the published one the edit
 * replaced. So a draft hit is listed once however far the editor pages, and
 * a hit whose draft no longer matches is not listed at all. The cursor is the
 * store's.
 *
 * `overlayMatches` are the touched keys whose content, with the edits
 * applied, matches the query: the caller resolves them (it holds the store).
 */
export function mergeExternalSearchPage(
  page: {
    readonly hits: readonly { readonly key: string }[];
    readonly cursor: string | null;
  },
  cursor: string | null,
  touched: ReadonlySet<string>,
  overlayMatches: readonly string[],
): { hits: { key: string }[]; cursor: string | null } {
  const hits: { key: string }[] =
    cursor === null ? [...overlayMatches].sort().map((key) => ({ key })) : [];
  const listed = new Set(hits.map((hit) => hit.key));
  for (const hit of page.hits) {
    if (touched.has(hit.key) || listed.has(hit.key)) continue;
    listed.add(hit.key);
    hits.push({ key: hit.key });
  }
  return { hits, cursor: page.cursor };
}
