import {
  createExternalBinding,
  createExternalRegistry,
  serializedSchemaOf,
  EXTERNAL_REGISTRY,
  type AdapterOfAnyModule,
  type ExternalBinding,
  type ExternalRegistry,
} from "./externalRegistry";
import type {
  ExternalItemOf,
  ExternalLabelOf,
  ExternalDeleteAllowedOf,
  ExternalLabelsOfModules,
  ExternalReadonlyOf,
  InferValModuleType,
  Json,
  JsonOf,
  ModuleFilePath,
  ValExternalModule,
  ValModules,
} from "@valbuild/core";

/**
 * The type surface of an external record's adapter.
 *
 * The contract an adapter author reads. The machinery that calls an adapter
 * -- retry, transaction scope, checking what comes back -- is in
 * `externalRegistry.ts`, so this file stays readable as one.
 *
 * Four kinds of method, and each is required or not for one reason:
 *
 * - **Read** — `keys`, `get`. Cannot be built out of anything else, so always
 *   required.
 * - **Write** — `put`, `delete`. Likewise, and they move together: required on a
 *   writable record, forbidden on a `.readonly()` one.
 * - **Derived** — `count`, `search`. Computable from the read methods, so
 *   omitting one costs performance, never capability. `false` declines the
 *   fallback; that is the only thing `false` ever means here.
 * - **Media** — `putFile`, `getFile`. A pair, and required by the item SCHEMA
 *   rather than by this type (see `hasMediaSchema`).
 */

// #region result

/**
 * Brands the result envelope so a bare value can be accepted alongside it.
 *
 * A symbol rather than a property name because `get` returns
 * `Record<key, Item>` — a record that can perfectly well contain a key called
 * `kind`. The envelope never crosses the wire (it travels in-process between
 * adapter and Val), so there is no serialization cost to it.
 */
export const EXTERNAL_RESULT = Symbol.for("@valbuild/server/ExternalResult");

export type ExternalIssue = {
  message: string;
  /**
   * Whether repeating the operation could succeed.
   *
   * Only the adapter can tell a transient 429 from a permanent 404, so only the
   * adapter sets this. A THROWN error is never retried: Val cannot tell a rate
   * limit from a `TypeError`, and retrying a bug three times only fails slower.
   */
  retryable?: boolean;
  /** Names the entry when the problem is one key's, not the whole call's. */
  key?: string;
  cause?: unknown;
};

export type ExternalResult<T> = { readonly [EXTERNAL_RESULT]: true } & (
  | { kind: "ok"; value: T; warnings?: ExternalIssue[] }
  | { kind: "err"; error: ExternalIssue }
);

/**
 * What every adapter method may return: the value on its own, or the envelope.
 *
 * A bare value means "ok, nothing to report", which keeps the common path one
 * line. Errors can be thrown instead of returned — the envelope is for a failure
 * worth classifying, or a success worth annotating.
 */
export type Returns<T> = T | ExternalResult<T>;

/**
 * Wrap a value as a successful result, optionally with warnings.
 *
 * `NoInfer` is load-bearing, not decoration. Without it `T` is inferred FROM the
 * argument, and an object literal that infers its own type is not contextually
 * typed by the adapter's contract — so `title` inside `ok({ a: { title } })` is a
 * fresh property that happens to be named `title`, with no declaration link back
 * to `title: s.string()` in the schema. "Find all references" on the schema field
 * then stops at the page that reads it and never reaches the adapter that
 * produces it. `NoInfer` blocks that inference, leaving the contextual return
 * type as the only source for `T`, which is what restores the link (and, as a
 * bonus, makes a typo report the offending property rather than the whole
 * return value).
 *
 * `externalNavigation.test.ts` guards this; nothing else would notice.
 *
 * The cost: `ok(...)` in a position with NO contextual type — a helper without a
 * return type annotation — infers `unknown` instead of the argument's type, and
 * fails where the helper is used rather than where it is written. Annotate the
 * helper's return type, or inline it.
 */
export function ok<T>(
  value: NoInfer<T>,
  warnings?: ExternalIssue[],
): ExternalResult<T> {
  return warnings && warnings.length > 0
    ? { [EXTERNAL_RESULT]: true, kind: "ok", value, warnings }
    : { [EXTERNAL_RESULT]: true, kind: "ok", value };
}

export function err(issue: ExternalIssue): ExternalResult<never> {
  return { [EXTERNAL_RESULT]: true, kind: "err", error: issue };
}

export function isExternalResult<T>(
  value: Returns<T>,
): value is ExternalResult<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { [EXTERNAL_RESULT]?: unknown })[EXTERNAL_RESULT] === true
  );
}

// #endregion

// #region context

export type ExternalAuthor = {
  /** Always present. */
  id: string;
  /**
   * Present when Val knows it — the profile shape has it optional, so an
   * adapter keying only on email would break for a user without one.
   */
  email?: string;
};

/**
 * What every adapter method is told about the call it is serving.
 *
 * `tx` is present only when the adapter declared an `around`; a store with no
 * transaction seam has nothing to put there and nothing to ignore.
 */
export type ExternalCtx<Tx> = {
  moduleFilePath: ModuleFilePath;
  /**
   * The editor this call is for. Anything richer is the adapter's to resolve.
   *
   * ABSENT for a visitor -- and then, for a record its schema calls
   * `"public"`, the answer is PUBLIC: `useVal` reads it from the browser, so
   * whatever `keys` and `get` return without an
   * `author` anyone can read, entry by entry, whether or not a page shows it.
   * A store with unlisted or scheduled rows leaves them out unless there is an
   * `author`. The keys and the cursor of such a call are the visitor's own
   * input too: pass them as query parameters, never as query text.
   */
  author?: ExternalAuthor;
  /**
   * 1 on the first call, 2 on the first retry.
   *
   * Not only for logging: an adapter can widen a timeout, skip a read replica
   * that may be lagging, bypass a cache, or give up on its own terms.
   */
  attempt: number;
} & ([Tx] extends [never] ? { tx?: undefined } : { tx: Tx });

// #endregion

// #region paging, sorting, searching

export type ExternalKeyPage = {
  keys: string[];
  /** `null` means this was the last page. */
  cursor: string | null;
};

/**
 * How a page should be ordered.
 *
 * Records are unordered today and sorting is coming; the parameter lands now
 * because adding one to `keys` later would break every adapter that exists by
 * then. Val passes `undefined` until sorting ships, and an adapter may ignore it.
 *
 * Two rules for whoever implements it:
 *
 * - **A cursor is only valid for the sort that issued it.** Key-ordered paging
 *   is `where key > cursor`; sorted paging is `where (field, key) > (…, …)`.
 *   Val pairs the cursor with a hash of the sort and restarts rather than
 *   replaying a mismatched one.
 * - **The key is always the last sort term.** Ordering by a non-unique field
 *   without a tiebreaker lets rows shift between pages, so page 2 can skip or
 *   repeat an entry while both pages look fine on their own.
 */
export type ExternalSort = {
  /**
   * A path into the ITEM: `["publishedAt"]`, `["author", "name"]`. Absent means
   * order by the entry key, which is the only order there is today.
   */
  path?: string[];
  direction: "asc" | "desc";
};

export type ExternalSearchHit<Item> = {
  key: string;
  /**
   * Where it matched, relative to the item. A store that only knows "this row
   * matched" omits it; the Studio uses it to show the field, not just the row.
   */
  path?: string[];
  /**
   * The entry as the store has it.
   *
   * Val applies pending patches on top before deciding the hit still stands —
   * which is the whole reason to return it. A delegated search sees only
   * PUBLISHED content, so without the value there is no way to drop a hit whose
   * draft edit removed the matching text.
   */
  value?: Item;
};

export type ExternalSearchPage<Item> = {
  hits: ExternalSearchHit<Item>[];
  cursor: string | null;
};

// #endregion

// #region media

export type ExternalFile = {
  /**
   * The path Val chose — `${directory}/${createFilename(...)}` — which is the
   * same name a local or remote file would have got.
   *
   * An INPUT, not something the adapter invents: the stored ref embeds this
   * path, so a gallery can be moved back to local storage by writing the bytes
   * where the ref already says they belong.
   */
  path: string;
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  /** Content address. Make `putFile` idempotent on it, so a retry re-uses. */
  sha256: string;
};

// #endregion

// #region the adapter

type AnyExternalModule = ValExternalModule;

/** Read methods. Always required. */
type ReadMethods<Item, Tx> = {
  keys(
    args: { cursor: string | null; limit: number; sort?: ExternalSort },
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<ExternalKeyPage>>;

  get(
    keys: string[],
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<Record<string, Item | null>>>;
};

/**
 * Write methods. Both are forbidden on `.readonly()`, and `delete` alone on
 * `.allow({ delete: false })`; otherwise both are required. A permission in
 * `.allow()` still requires the method, because its holders can use it.
 *
 * There is no method of its own for adding: `put` saves a new entry and a
 * changed one alike, so `.allow({ add: false })` leaves it required.
 *
 * `put` must be an UPSERT keyed by the entry key and `delete` must tolerate an
 * absent key, because a publish may be replayed: retry re-runs the whole scope
 * where there is a transaction, and the individual call where there is not.
 */
type WriteMethods<Item, Tx> = {
  put(
    entries: Record<string, Item>,
    ctx: ExternalCtx<Tx> & {
      /**
       * What `putFile` returned, keyed by the path it was given.
       *
       * Path rather than sha256 because the entry references its file by path
       * and carries no hash — keying by hash would need a second map. The sha is
       * a field, for an adapter doing content-addressed bookkeeping.
       */
      uploads: Record<string, { sha256: string; data?: Json }>;
    },
  ): Promise<Returns<void>>;

  delete(keys: string[], ctx: ExternalCtx<Tx>): Promise<Returns<void>>;
};

/**
 * Named so the compiler prints the reason. A bare `never` would report only
 * "not assignable to type 'undefined'", which tells nobody anything.
 */
export type ReadonlyRecordHasNoWrites = {
  readonly __val_error: "this record is .readonly(): remove put and delete, or remove .readonly() from the schema";
};

/** As {@link ReadonlyRecordHasNoWrites}, for `delete` alone. */
export type RecordHasNoDelete = {
  readonly __val_error: "this record is .allow({ delete: false }): remove delete, or let someone delete in the schema";
};

/** Derived and media methods, and the sort declaration. */
type OptionalMethods<Item, Tx> = {
  /**
   * Three modes. A function delegates; `false` declines; omitted means Val
   * counts by paging `keys` and summing, cached and bounded.
   */
  count?: false | ((ctx: ExternalCtx<Tx>) => Promise<Returns<number>>);

  /**
   * Three modes, as `count`. Omitted, Val answers from the entries it has
   * already seen and labels the result partial — it does not fetch a whole store
   * on the editor's behalf. `false` declines even that.
   */
  search?:
    | false
    | ((
        query: {
          text: string;
          cursor: string | null;
          limit: number;
          sort?: ExternalSort;
        },
        ctx: ExternalCtx<Tx>,
      ) => Promise<Returns<ExternalSearchPage<Item>>>);

  /**
   * Which item paths this store can order by. `true` for any field. Absent
   * means key order only — all any store can promise, and all a bucket can do.
   */
  sortable?: true | string[][];

  /**
   * The most keys this store will list per call, and the most one `get` may
   * carry.
   *
   * Chunking hints for the fetcher, NOT ceilings the UI sees: if the Studio asks
   * for 50 and the store lists 10 at a time, Val makes five calls and returns
   * 50. Page size belongs to the Studio, which must not be able to tell how a
   * record is stored.
   */
  maxPageSize?: number;
  maxBatchSize?: number;

  /**
   * A token that changes when anything in this record changes — `max(updated_at)`,
   * a sequence number, an ETag. Polled on the poll that already exists. Absent
   * costs freshness, never function: Val re-reads on navigation.
   */
  version?(ctx: ExternalCtx<Tx>): Promise<Returns<string>>;

  /** Stores bytes at the path Val chose. Paired with `getFile`. */
  putFile?(
    file: ExternalFile,
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<{ data?: Json }>>;

  /** Reads them back. If an adapter can store bytes it must return them. */
  getFile?(
    path: string,
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<Uint8Array | null>>;
};

/** The item type an external module's entries hold, loosened as JSON allows. */
export type ItemOfModule<M extends AnyExternalModule> = JsonOf<
  ExternalItemOf<InferValModuleType<M>>
>;

/**
 * The adapter a given external module needs.
 *
 * Writes are required or forbidden by the module's own `.readonly()` and
 * `.allow({ delete: false })`, read off the source marker's phantoms.
 */
export type AdapterFor<M extends AnyExternalModule, Tx> = ReadMethods<
  ItemOfModule<M>,
  Tx
> &
  OptionalMethods<ItemOfModule<M>, Tx> &
  (ExternalReadonlyOf<InferValModuleType<M>> extends true
    ? {
        put?: ReadonlyRecordHasNoWrites;
        delete?: ReadonlyRecordHasNoWrites;
      }
    : ExternalDeleteAllowedOf<InferValModuleType<M>> extends false
      ? Pick<WriteMethods<ItemOfModule<M>, Tx>, "put"> & {
          delete?: RecordHasNoDelete;
        }
      : WriteMethods<ItemOfModule<M>, Tx>);

declare const BoundTag: unique symbol;
/**
 * What `entry()` returns: a module and its adapter, checked against each other.
 *
 * The `BoundTag` slot is type-only (it never has a value, hence optional), so
 * `modules()` can read the module type back off it. The binding is what the
 * server calls.
 */
export type BoundExternalRecord<M> = {
  readonly [BoundTag]?: M;
  readonly binding: ExternalBinding;
};

declare const BoundLabels: unique symbol;
/**
 * What `modules([ ... ])` returns: the project's adapters, by label.
 *
 * `Label` is the union of the labels it binds, so an entry point that knows
 * which labels a project's modules declare can require exactly those - see
 * {@link ExternalOptionFor}. It is one property per label rather than a bare
 * union on purpose: a registry that binds MORE than is asked for is still
 * accepted, and one that binds less is reported as a missing property, which
 * names the label that is missing.
 *
 * The default is the widest instantiation: `ExternalRecords` on its own is "a
 * registry, of whatever", and it is accepted wherever a specific one is asked
 * for. So annotating a registry as plain `ExternalRecords` erases what it binds
 * and opts out of the check, exactly as annotating `val.modules.ts` as plain
 * `ValModules` does. Leave both to be inferred.
 */
export type ExternalRecords<Label extends string = string> = {
  readonly __brand: "ExternalRecords";
  /** Type-only, so it never has a value: the labels this registry binds. */
  readonly [BoundLabels]?: { readonly [L in Label]: true };
  /** What the server calls. See `externalRegistryOf`. */
  readonly [EXTERNAL_REGISTRY]: ExternalRegistry;
};

/**
 * The `external` option of an entry point that was given `Modules`.
 *
 * Required, and required to bind every label, when the project registers a
 * `.external(label, access)` module; optional when it registers none, so a project
 * that does not use external records is asked for nothing.
 *
 * It is read off the TYPE of `val.modules.ts`, so it only sees what the
 * compiler saw. A JavaScript project, or a `val.modules.ts` annotated as plain
 * `ValModules`, is not checked here at all.
 *
 * @example
 * // val.modules.ts registers a module that is .external("posts", "public")
 * initValServer(valModules, { ...config });           // error: 'external' is missing
 * initValServer(valModules, { ...config, external }); // ok, if it binds "posts"
 */
export type ExternalOptionFor<Modules extends ValModules> = [
  ExternalLabelsOfModules<Modules>,
] extends [never]
  ? { external?: ExternalRecords }
  : { external: ExternalRecords<ExternalLabelsOfModules<Modules>> };

export type ExternalBuilder<Tx> = {
  /**
   * Bind an adapter to a module.
   *
   * A call rather than an object literal on purpose: `module` is inferred from
   * the first argument, so `AdapterFor` RESOLVES for the second and TypeScript
   * records the declaration link between a schema field and the adapter that
   * produces it. Inside a single object literal the module stays a deferred type
   * parameter, the adapter type never resolves, and "find all references" on a
   * schema field stops reaching the adapter.
   */
  entry<M extends AnyExternalModule>(
    module: M,
    adapter: AdapterFor<M, Tx>,
  ): BoundExternalRecord<M>;

  /**
   * Collect the bindings. What each is called is in its module's schema
   * (`.external(label, access)`), so it is not said again here.
   */
  modules<E extends readonly BoundExternalRecord<AnyExternalModule>[]>(
    entries: E,
  ): ExternalRecords<BoundLabelOf<E[number]>>;
};

/** The label of a binding, or of each in a union of them. */
type BoundLabelOf<B> =
  B extends BoundExternalRecord<infer M>
    ? M extends AnyExternalModule
      ? ExternalLabelOf<InferValModuleType<M>>
      : never
    : never;

export type ExternalDefinition<Tx> = {
  /**
   * One scope per request, so a 50-key batch is one transaction and one query
   * rather than fifty. Composes with any `withTransaction(cb)` API.
   *
   * Optional: a store with no transaction seam — a bucket, a REST API — simply
   * omits it, and `ctx` then has no `tx`.
   *
   * Retry scope follows from this. WITH `around`, Val re-enters the whole scope,
   * because a database aborts a transaction on its first error and answers
   * everything after it with "current transaction is aborted". WITHOUT it, Val
   * repeats the single operation, which is both correct and far cheaper.
   */
  around?: <R>(run: (tx: Tx) => Promise<R>) => Promise<R>;

  /**
   * Retry policy. Return the delay in ms, or `false` to give up.
   *
   * A policy function, not a re-implementation of the loop. Defaults to three
   * attempts with exponential backoff. `false` disables retries entirely.
   */
  retry?:
    | false
    | { attempts: number; backoff?: (attempt: number) => number }
    | ((attempt: number, issue: ExternalIssue) => number | false);

  /**
   * Fired when a publish has written entries, so an app that caches can purge
   * them. Twice for a publish that also removes some: they are deleted last,
   * after the rest of the site's content is committed.
   */
  onPublished?: (event: {
    label: string;
    keys: string[];
  }) => Promise<void> | void;

  /**
   * How far the derived `count` walk may page before answering "200,000+".
   * Keys only — it never fetches entry content.
   */
  countPageLimit?: number;
};

/**
 * Declare the adapters for this project's external records.
 *
 * `Tx` is given explicitly: `around` offers the compiler no inference site,
 * since `run` is a callback you CALL rather than one whose signature you write.
 * One type argument, in one place, and every inline adapter then gets `tx`,
 * `cursor`, `limit` and the row shape correctly typed.
 *
 * @example
 * const { entry, modules } = defineExternal<typeof sql>({
 *   around: (run) => sql.begin(run),
 * });
 *
 * export default modules([
 *   entry(postsVal, { keys, get, put, delete: del, search: false }),
 * ]);
 *
 * @example a store with no transaction
 * const { entry, modules } = defineExternal();
 */
export function defineExternal<Tx = never>(
  definition: ExternalDefinition<Tx> = {},
): ExternalBuilder<Tx> {
  return {
    entry: <M extends AnyExternalModule>(
      module: M,
      adapter: AdapterFor<M, Tx>,
    ): BoundExternalRecord<M> => {
      const found = serializedSchemaOf(module);
      if (found === null) {
        throw new Error(
          "entry() was given something that is not a Val module. Pass the module's default export, e.g. entry(postsVal, { ... }).",
        );
      }
      const forAnyModule: AdapterOfAnyModule<Tx> = adapter;
      return {
        binding: createExternalBinding<Tx>({
          moduleFilePath: found.moduleFilePath,
          schema: found.schema,
          adapter: forAnyModule,
          definition,
        }),
      };
    },
    modules: (entries) => {
      if (!Array.isArray(entries)) {
        throw new Error(
          "modules() takes a list: modules([entry(postsVal, { ... })]). The label is read from each module's schema.",
        );
      }
      return {
        __brand: "ExternalRecords",
        [EXTERNAL_REGISTRY]: createExternalRegistry(
          entries.map((bound) => bound.binding),
        ),
      };
    },
  };
}
