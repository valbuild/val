import {
  Internal,
  hasMediaSchema,
  type ExternalAccess,
  type ModuleFilePath,
  type SerializedSchema,
} from "@valbuild/core";
import {
  isExternalResult,
  type ExternalAuthor,
  type ExternalCtx,
  type ExternalDefinition,
  type ExternalFile,
  type ExternalIssue,
  type ExternalKeyPage,
  type ExternalSearchPage,
  type ReadonlyRecordHasNoWrites,
  type RecordHasNoDelete,
  type Returns,
} from "./externalRecords";

/**
 * The runtime half of `defineExternal`: what a registry IS once a project has
 * built one, and the executor that calls its adapters.
 *
 * `externalRecords.ts` is the contract an adapter author reads; this is the
 * machinery the server reads. Both are light (no data layer, no Node), because
 * `defineExternal` is reached from `@valbuild/server/internal`, which is on
 * every page's path, and from the browser bundle of demo mode.
 *
 * The one design decision worth stating first is that a binding is built
 * INSIDE `entry()`, where the module's item type and the project's `Tx` are
 * both still known, and handed to the registry as a closure over them. So the
 * registry holds bindings that need no type parameter at all, and nothing here
 * erases a type with an assertion.
 */

// #region the registry, as the server reads it

/**
 * Where a registry keeps its bindings. A `Symbol.for` key rather than a module
 * scoped `WeakMap` because the registry is built through one entry of this
 * package (`@valbuild/server/internal`, by way of a framework package) and
 * read through another (`@valbuild/server`), and two copies of a module-scoped
 * map would not see each other's entries.
 */
export const EXTERNAL_REGISTRY: unique symbol = Symbol.for(
  "@valbuild/server/ExternalRegistry",
);

/** What a completed adapter operation gives the server. */
export type ExternalOpResult<T> =
  | { status: "success"; value: T; warnings: ExternalIssue[] }
  | { status: "error"; error: ExternalIssue; warnings: ExternalIssue[] };

export type ExternalCallOpts = {
  /** Who is editing, from the Val session. */
  author?: ExternalAuthor;
};

/**
 * How many entries an external record has, as far as the store will say.
 *
 * Declined is not zero: rendering it as zero claims an empty store.
 */
export type ExternalCount =
  | { status: "counted"; count: number; exact: boolean }
  | { status: "declined" };

export type ExternalSearchAnswer =
  /** The adapter searched, over published content only. */
  | { status: "delegated"; page: ExternalSearchPage<unknown> }
  /** `search: false`: the editor is told search is unavailable. */
  | { status: "declined" }
  /** No `search`: Val answers from what it has already read. */
  | { status: "derive" };

/** How a binding answers the questions that have three answers. */
export type ExternalCapabilities = {
  count: "delegated" | "derived" | "declined";
  search: "delegated" | "derived" | "declined";
  version: boolean;
  /** Whether the item schema holds media, so the adapter stores bytes. */
  media: boolean;
};

/**
 * One module's adapter, as the server calls it. No type parameter: the item
 * type and `Tx` were closed over when `entry()` built it.
 *
 * Every map is a `Map`, never a plain object, because an entry key is the
 * store's and can be anything -- `constructor`, `__proto__`, `valueOf` -- and
 * a plain object answers `key in obj` for those whether the store has them or
 * not.
 */
export type ExternalBinding = {
  readonly label: string;
  readonly moduleFilePath: ModuleFilePath;
  /** The schema said `.readonly()`: no writes, and none are accepted. */
  readonly readonly: boolean;
  /**
   * Whether entries can be removed at all: not when the schema said
   * `.readonly()` or `.allow({ delete: false })`, and then there is no `delete`
   * to call.
   */
  readonly deletable: boolean;
  /** Who the schema says may read it: see `ExternalAccess` in core. */
  readonly access: ExternalAccess;
  readonly capabilities: ExternalCapabilities;
  /**
   * A page of keys. `limit` is what the CALLER wants: a store that lists fewer
   * per call (`maxPageSize`) is called again, inside one scope. The cursor is
   * the store's own, from the last call made.
   */
  keys(
    args: { cursor: string | null; limit: number },
    opts?: ExternalCallOpts,
  ): Promise<ExternalOpResult<ExternalKeyPage>>;
  /**
   * Content by key. Every key asked for is in the answer: `null` for one the
   * store does not have.
   */
  get(
    keys: readonly string[],
    opts?: ExternalCallOpts,
  ): Promise<ExternalOpResult<ReadonlyMap<string, unknown>>>;
  count(opts?: ExternalCallOpts): Promise<ExternalOpResult<ExternalCount>>;
  search(
    query: { text: string; cursor: string | null; limit: number },
    opts?: ExternalCallOpts,
  ): Promise<ExternalOpResult<ExternalSearchAnswer>>;
  /** The store's change token, or `null` when the adapter has no `version`. */
  version(opts?: ExternalCallOpts): Promise<ExternalOpResult<string | null>>;
  /** Upserts. Refused on a read-only binding. */
  put(
    entries: ReadonlyMap<string, unknown>,
    opts?: ExternalCallOpts & {
      uploads?: Record<string, { sha256: string; data?: unknown }>;
    },
  ): Promise<ExternalOpResult<void>>;
  /** Tolerates an absent key. Refused on a read-only binding. */
  delete(
    keys: readonly string[],
    opts?: ExternalCallOpts,
  ): Promise<ExternalOpResult<void>>;
  /**
   * Tell the app these entries changed (`onPublished`). One that throws is
   * logged: the entries are written, whatever became of the app's cache.
   */
  published(keys: readonly string[]): Promise<void>;
};

/** A project's bindings: by label, and by the module they serve. */
export type ExternalRegistry = {
  readonly byLabel: ReadonlyMap<string, ExternalBinding>;
  readonly byModule: ReadonlyMap<ModuleFilePath, ExternalBinding>;
};

/**
 * The registry inside an `external` option, or `null` when there is none.
 *
 * Takes `unknown` because the option arrives through an app's config, which
 * the compiler checked but a JavaScript project did not: anything that is not
 * a registry `defineExternal` built is refused by name.
 */
export function externalRegistryOf(external: unknown): ExternalRegistry | null {
  if (external === undefined || external === null) {
    return null;
  }
  if (typeof external === "object" && EXTERNAL_REGISTRY in external) {
    const registry = external[EXTERNAL_REGISTRY];
    if (isRegistry(registry)) {
      return registry;
    }
  }
  throw new Error(
    "The `external` option is not a registry. Pass the value `modules([ ... ])` returns, from the `defineExternal` in your server-only adapters file.",
  );
}

function isRegistry(value: unknown): value is ExternalRegistry {
  return (
    typeof value === "object" &&
    value !== null &&
    "byLabel" in value &&
    value.byLabel instanceof Map &&
    "byModule" in value &&
    value.byModule instanceof Map
  );
}

// #endregion

// #region the adapter, with its types closed over

/**
 * Wraps a function type so its parameters are checked BIVARIANTLY, as a
 * method's are.
 *
 * `put` takes `Record<string, Item>` in the contract and `Map<string,
 * unknown>`-shaped content here, which a function type would reject (the
 * parameter would have to accept every `unknown`). A method accepts it when
 * the two are related in either direction, which `Item` and `unknown` are.
 * That is the whole of what this loosens, and it is sound in practice for the
 * same reason the contract is: what reaches `put` has been validated against
 * the module's schema, which is what `Item` was inferred from.
 */
type Bivariant<Args extends unknown[], R> = {
  method(...args: Args): R;
}["method"];

/**
 * What `entry()` needs of an adapter for SOME module: `AdapterFor<M, Tx>` is
 * assignable to it for every `M`, so the binding can be built without naming
 * `M` again.
 */
export type AdapterOfAnyModule<Tx> = {
  keys(
    args: { cursor: string | null; limit: number },
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<ExternalKeyPage>>;
  get(
    keys: string[],
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<Record<string, unknown>>>;
  put?:
    | ReadonlyRecordHasNoWrites
    | Bivariant<
        [
          entries: Record<string, unknown>,
          ctx: ExternalCtx<Tx> & {
            uploads: Record<string, { sha256: string; data?: unknown }>;
          },
        ],
        Promise<Returns<void>>
      >;
  delete?:
    | ReadonlyRecordHasNoWrites
    | RecordHasNoDelete
    | ((keys: string[], ctx: ExternalCtx<Tx>) => Promise<Returns<void>>);
  count?: false | ((ctx: ExternalCtx<Tx>) => Promise<Returns<number>>);
  search?:
    | false
    | ((
        query: { text: string; cursor: string | null; limit: number },
        ctx: ExternalCtx<Tx>,
      ) => Promise<Returns<ExternalSearchPage<unknown>>>);
  maxPageSize?: number;
  maxBatchSize?: number;
  version?(ctx: ExternalCtx<Tx>): Promise<Returns<string>>;
  putFile?(
    file: ExternalFile,
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<{ data?: unknown }>>;
  getFile?(
    path: string,
    ctx: ExternalCtx<Tx>,
  ): Promise<Returns<Uint8Array | null>>;
};

// #endregion

// #region building a binding

const DEFAULT_ATTEMPTS = 3;
/** Pages the derived `count` walks before it answers "at least". */
const DEFAULT_COUNT_PAGE_LIMIT = 200;
/** What Val asks a store for per call when the adapter has not said. */
const DEFAULT_PAGE_SIZE = 100;
/**
 * The most calls one `keys` request makes to fill a page. A store may answer
 * a page with fewer keys than asked for -- even none, while its cursor is
 * still live (a filtered scan that found nothing in this stretch) -- and Val
 * calls again. Past this many calls it hands back what it has, with the live
 * cursor, so the caller pages on instead of waiting on one request.
 */
const MAX_CALLS_PER_PAGE = 50;

function defaultBackoff(attempt: number): number {
  // 200ms, 400ms, 800ms: enough to outlast a leader election, short enough
  // that an editor does not think the Studio has hung.
  return 200 * 2 ** (attempt - 1);
}

function messageOf(thrown: unknown): string {
  if (thrown instanceof Error) {
    return thrown.message;
  }
  if (typeof thrown === "string") {
    return thrown;
  }
  try {
    return JSON.stringify(thrown);
  } catch {
    return String(thrown);
  }
}

/**
 * Thrown inside a scope when an operation fails, so the body of a scope reads
 * as though nothing can. Never escapes `scope()`.
 */
class ExternalOpFailure extends Error {
  constructor(readonly issue: ExternalIssue) {
    super(issue.message);
    this.name = "ExternalOpFailure";
  }
}

function issueOf(e: unknown): ExternalIssue {
  return e instanceof ExternalOpFailure
    ? e.issue
    : { message: messageOf(e), retryable: false, cause: e };
}

/**
 * How long to wait before attempt `attempt + 1`, or `false` to give up.
 *
 * A THROWN error is never retried: Val cannot tell a rate limit from a
 * `TypeError`, and retrying a bug three times only fails slower. An adapter
 * that knows better returns `err({ retryable: true })`.
 */
function nextDelay(
  retry: ExternalDefinition<unknown>["retry"],
  attempt: number,
  issue: ExternalIssue,
): number | false {
  if (retry === false || issue.retryable !== true) {
    return false;
  }
  if (typeof retry === "function") {
    return retry(attempt, issue);
  }
  const attempts = retry?.attempts ?? DEFAULT_ATTEMPTS;
  if (attempt >= attempts) {
    return false;
  }
  return (retry?.backoff ?? defaultBackoff)(attempt);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** One adapter call, from the body of a scope. */
type Invoke<Tx> = <R>(
  fn: (ctx: ExternalCtx<Tx>) => Promise<Returns<R>>,
) => Promise<R>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isKeyPage(value: unknown): value is ExternalKeyPage {
  return (
    typeof value === "object" &&
    value !== null &&
    "keys" in value &&
    Array.isArray(value.keys) &&
    value.keys.every((key: unknown) => typeof key === "string") &&
    "cursor" in value &&
    (value.cursor === null || typeof value.cursor === "string")
  );
}

function isSearchPage(value: unknown): value is ExternalSearchPage<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "hits" in value &&
    Array.isArray(value.hits) &&
    value.hits.every(
      (hit: unknown) =>
        typeof hit === "object" &&
        hit !== null &&
        "key" in hit &&
        typeof hit.key === "string",
    ) &&
    "cursor" in value &&
    (value.cursor === null || typeof value.cursor === "string")
  );
}

/** Is this a function the adapter supplied, rather than a brand forbidding it? */
function isFunction<F>(
  value: F | ReadonlyRecordHasNoWrites | RecordHasNoDelete | undefined,
): value is F {
  return typeof value === "function";
}

/**
 * Build the binding for one module. Called by `entry()`, where `Tx` and the
 * module's item type are known; what it returns knows neither.
 */
export function createExternalBinding<Tx>(args: {
  moduleFilePath: ModuleFilePath;
  schema: SerializedSchema;
  adapter: AdapterOfAnyModule<Tx>;
  definition: ExternalDefinition<Tx>;
}): ExternalBinding {
  const { moduleFilePath, schema, adapter, definition } = args;
  if (schema.type !== "record" || schema.external === undefined) {
    throw new Error(
      `entry() was given '${moduleFilePath}', which is not an external record. Its schema needs .external("label", access) on the module's root record.`,
    );
  }
  const label = schema.external;
  const readonly = schema.readonly === true;
  // `false` alone: a permission has holders, and what they remove needs a
  // `delete`.
  const nobodyDeletes = schema.allow?.delete === false;
  const access = schema.externalAccess ?? "server-only";
  const put = adapter.put;
  const del = adapter.delete;
  if (readonly) {
    if (put !== undefined || del !== undefined) {
      throw new Error(
        `The adapter for '${label}' (${moduleFilePath}) has put or delete, but the record is .readonly(). Remove them, or remove .readonly() from the schema.`,
      );
    }
  } else if (nobodyDeletes) {
    if (del !== undefined) {
      throw new Error(
        `The adapter for '${label}' (${moduleFilePath}) has delete, but the record is .allow({ delete: false }). Remove it, or let someone delete in the schema.`,
      );
    }
    if (!isFunction(put)) {
      throw new Error(
        `The adapter for '${label}' (${moduleFilePath}) needs put: entries can be changed. Add it, or make the record .readonly().`,
      );
    }
  } else if (!isFunction(put) || !isFunction(del)) {
    throw new Error(
      `The adapter for '${label}' (${moduleFilePath}) needs both put and delete: the record is writable. Add them, or make the record .readonly(). If nobody may remove entries, .allow({ delete: false }) needs no delete.`,
    );
  }
  const media = hasMediaSchema(schema);
  if (
    media &&
    (typeof adapter.putFile !== "function" ||
      typeof adapter.getFile !== "function")
  ) {
    throw new Error(
      `The adapter for '${label}' (${moduleFilePath}) needs putFile and getFile: its entries hold media, and the bytes have to be stored somewhere.`,
    );
  }

  const pageSize = Math.max(1, adapter.maxPageSize ?? DEFAULT_PAGE_SIZE);
  const batchSize = Math.max(1, adapter.maxBatchSize ?? DEFAULT_PAGE_SIZE);
  const countPageLimit = definition.countPageLimit ?? DEFAULT_COUNT_PAGE_LIMIT;

  /**
   * Run `body` with the retry scope the definition implies.
   *
   * WITH `around`, the loop wraps the whole scope: a database aborts its
   * transaction on the first error and answers everything after it with
   * "current transaction is aborted", so the scope is re-entered from the top
   * (which is why `put` upserts and `delete` tolerates an absent key).
   * WITHOUT it, the loop wraps each call: there is no scope to invalidate, and
   * repeating one request is cheaper than repeating five.
   */
  async function scope<T>(
    opts: ExternalCallOpts,
    body: (invoke: Invoke<Tx>) => Promise<T>,
  ): Promise<ExternalOpResult<T>> {
    const { around, retry } = definition;
    const warnings: ExternalIssue[] = [];
    const settle = <R>(returned: Returns<R>): R => {
      if (!isExternalResult(returned)) {
        return returned;
      }
      if (returned.kind === "err") {
        throw new ExternalOpFailure(returned.error);
      }
      if (returned.warnings) {
        warnings.push(...returned.warnings);
      }
      return returned.value;
    };
    const ctxFor = (tx: Tx | undefined, attempt: number): ExternalCtx<Tx> =>
      contextFor<Tx>(moduleFilePath, attempt, tx, opts.author);

    if (around === undefined) {
      const invoke: Invoke<Tx> = async (fn) => {
        for (let attempt = 1; ; attempt++) {
          let issue: ExternalIssue;
          try {
            return settle(await fn(ctxFor(undefined, attempt)));
          } catch (e) {
            if (!(e instanceof ExternalOpFailure)) {
              throw e;
            }
            issue = e.issue;
          }
          const delay = nextDelay(retry, attempt, issue);
          if (delay === false) {
            throw new ExternalOpFailure(issue);
          }
          await sleep(delay);
        }
      };
      try {
        return { status: "success", value: await body(invoke), warnings };
      } catch (e) {
        return { status: "error", error: issueOf(e), warnings };
      }
    }

    for (let attempt = 1; ; attempt++) {
      // Warnings of an attempt that is about to be discarded describe work
      // that was rolled back with it.
      warnings.length = 0;
      let issue: ExternalIssue;
      try {
        const value = await around(async (tx) => {
          const invoke: Invoke<Tx> = async (fn) =>
            settle(await fn(ctxFor(tx, attempt)));
          return body(invoke);
        });
        return { status: "success", value, warnings };
      } catch (e) {
        issue = issueOf(e);
      }
      const delay = nextDelay(retry, attempt, issue);
      if (delay === false) {
        return { status: "error", error: issue, warnings };
      }
      await sleep(delay);
    }
  }

  const malformed = (method: string, expected: string): ExternalOpFailure =>
    new ExternalOpFailure({
      message: `The adapter for '${label}' returned something ${method} cannot use: expected ${expected}.`,
      retryable: false,
    });

  const readKeyPage = async (
    invoke: Invoke<Tx>,
    cursor: string | null,
    limit: number,
  ): Promise<ExternalKeyPage> => {
    const page = await invoke<unknown>((ctx) =>
      adapter.keys({ cursor, limit }, ctx),
    );
    if (!isKeyPage(page)) {
      throw malformed("keys()", "{ keys: string[], cursor: string | null }");
    }
    return page;
  };

  const refused = (what: string): ExternalOpResult<never> => ({
    status: "error",
    error: {
      message: `'${label}' is ${readonly ? ".readonly()" : ".allow({ delete: false })"}: ${what} is not allowed.`,
      retryable: false,
    },
    warnings: [],
  });

  return {
    label,
    moduleFilePath,
    readonly,
    deletable: !readonly && !nobodyDeletes,
    access,
    capabilities: {
      count:
        adapter.count === false
          ? "declined"
          : adapter.count === undefined
            ? "derived"
            : "delegated",
      search:
        adapter.search === false
          ? "declined"
          : adapter.search === undefined
            ? "derived"
            : "delegated",
      version: typeof adapter.version === "function",
      media,
    },

    keys: ({ cursor, limit }, opts = {}) =>
      scope(opts, async (invoke) => {
        const keys: string[] = [];
        let at = cursor;
        for (let calls = 0; keys.length < limit; calls++) {
          if (calls === MAX_CALLS_PER_PAGE) {
            // Hand back what there is, with the live cursor: the caller
            // pages on rather than waiting on one request.
            return { keys, cursor: at };
          }
          const want = Math.min(pageSize, limit - keys.length);
          const page = await readKeyPage(invoke, at, want);
          if (
            page.cursor !== null &&
            page.cursor === at &&
            page.keys.length === 0
          ) {
            throw new ExternalOpFailure({
              message: `The adapter for '${label}' answered keys() with no keys and the cursor it was given, so asking again would loop forever. Return a new cursor, or null at the end.`,
              retryable: false,
            });
          }
          keys.push(...page.keys);
          at = page.cursor;
          // ONLY a null cursor ends the listing. An empty or short page with a
          // live cursor is a store that has more after a stretch with nothing
          // to show (a filtered scan), not a store that has finished.
          if (at === null) {
            return { keys, cursor: null };
          }
        }
        return { keys, cursor: at };
      }),

    get: async (keys, opts = {}) => {
      if (keys.length === 0) {
        return { status: "success", value: new Map(), warnings: [] };
      }
      return scope(opts, async (invoke) => {
        const out = new Map<string, unknown>();
        for (let i = 0; i < keys.length; i += batchSize) {
          const chunk = keys.slice(i, i + batchSize);
          const got = await invoke<unknown>((ctx) => adapter.get(chunk, ctx));
          if (!isPlainRecord(got)) {
            throw malformed("get()", "an object of entries by key");
          }
          for (const key of chunk) {
            // OWN properties only. `got[key]` for a key named `constructor`
            // or `valueOf` finds Object.prototype's, which is a function the
            // store never returned.
            const value = Object.hasOwn(got, key) ? got[key] : undefined;
            out.set(key, value === undefined ? null : value);
          }
        }
        return out;
      });
    },

    count: (opts = {}) =>
      scope<ExternalCount>(opts, async (invoke) => {
        const delegate = adapter.count;
        if (delegate === false) {
          return { status: "declined" };
        }
        if (delegate !== undefined) {
          const count = await invoke<unknown>((ctx) => delegate(ctx));
          if (
            typeof count !== "number" ||
            !Number.isInteger(count) ||
            count < 0
          ) {
            throw malformed("count()", "a whole number");
          }
          return { status: "counted", count, exact: true };
        }
        // Derived: page the keys and sum. Keys only, never content.
        let cursor: string | null = null;
        let count = 0;
        for (let page = 0; page < countPageLimit; page++) {
          const got = await readKeyPage(invoke, cursor, pageSize);
          count += got.keys.length;
          if (got.cursor === null) {
            return { status: "counted", count, exact: true };
          }
          if (got.cursor === cursor && got.keys.length === 0) {
            throw malformed("keys()", "a new cursor, or null at the end");
          }
          cursor = got.cursor;
        }
        return { status: "counted", count, exact: false };
      }),

    search: (query, opts = {}) =>
      scope<ExternalSearchAnswer>(opts, async (invoke) => {
        const delegate = adapter.search;
        if (delegate === false) {
          return { status: "declined" };
        }
        if (delegate === undefined) {
          return { status: "derive" };
        }
        const page = await invoke<unknown>((ctx) => delegate(query, ctx));
        if (!isSearchPage(page)) {
          throw malformed(
            "search()",
            "{ hits: { key: string }[], cursor: string | null }",
          );
        }
        return { status: "delegated", page };
      }),

    version: (opts = {}) =>
      scope<string | null>(opts, async (invoke) => {
        const version = adapter.version;
        if (version === undefined) {
          return null;
        }
        const token = await invoke<unknown>((ctx) => version(ctx));
        if (typeof token !== "string") {
          throw malformed("version()", "a string");
        }
        return token;
      }),

    put: async (entries, opts = {}) => {
      if (!isFunction(put)) {
        return refused("put");
      }
      if (entries.size === 0) {
        return { status: "success", value: undefined, warnings: [] };
      }
      // A plain object with a null prototype, so a key named `__proto__` is a
      // key like any other rather than the object's prototype.
      const record: Record<string, unknown> = Object.create(null);
      for (const [key, value] of entries) {
        Object.defineProperty(record, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      const uploads = opts.uploads ?? {};
      return scope(opts, (invoke) =>
        invoke((ctx) => put(record, { ...ctx, uploads })),
      );
    },

    delete: async (keys, opts = {}) => {
      if (!isFunction(del)) {
        return refused("delete");
      }
      if (keys.length === 0) {
        return { status: "success", value: undefined, warnings: [] };
      }
      return scope(opts, (invoke) => invoke((ctx) => del([...keys], ctx)));
    },

    published: async (keys) => {
      if (keys.length === 0 || definition.onPublished === undefined) return;
      try {
        await definition.onPublished({ label, keys: [...keys] });
      } catch (e) {
        Internal.log.error(`onPublished failed for '${label}'`, e);
      }
    },
  };
}

/**
 * The context an adapter method gets. `tx` is there only when the definition
 * has an `around`, which is what `ExternalCtx<Tx>` says: with `Tx = never` it
 * has no `tx` at all.
 */
function contextFor<Tx>(
  moduleFilePath: ModuleFilePath,
  attempt: number,
  tx: Tx | undefined,
  author: ExternalAuthor | undefined,
): ExternalCtx<Tx> {
  const base: CtxBase = {
    moduleFilePath,
    attempt,
    ...(author !== undefined ? { author } : {}),
  };
  return withTx(base, tx);
}

type CtxBase = {
  moduleFilePath: ModuleFilePath;
  attempt: number;
  author?: ExternalAuthor;
};

/*
 * `ExternalCtx<Tx>` is a conditional on `Tx` -- no `tx` at all for a store
 * with no `around` -- which a generic body cannot construct. The overload says
 * what the implementation does for both cases at once: it passes on the `tx`
 * `around` gave it, which is `undefined` exactly when there is no `around`.
 */
function withTx<Tx>(base: CtxBase, tx: Tx | undefined): ExternalCtx<Tx>;
function withTx(base: CtxBase, tx: unknown): ExternalCtx<unknown> {
  return { ...base, tx };
}

/** What is wrong with two modules having one label. */
export function sharedLabelMessage(
  label: string,
  first: ModuleFilePath,
  second: ModuleFilePath,
): string {
  return `'${first}' and '${second}' are both .external("${label}"). A label names one record: give one of them another.`;
}

/**
 * Collect bindings into a registry. A module bound twice, and two modules
 * with one label, are refused: the compiler sees neither in a list, and the
 * type of a registry is its labels, so binding one of the two would pass for
 * having bound both.
 */
export function createExternalRegistry(
  bindings: Iterable<ExternalBinding>,
): ExternalRegistry {
  const byLabel = new Map<string, ExternalBinding>();
  const byModule = new Map<ModuleFilePath, ExternalBinding>();
  for (const binding of bindings) {
    const { label, moduleFilePath } = binding;
    if (byModule.has(moduleFilePath)) {
      throw new Error(
        `'${moduleFilePath}' ("${label}") is bound twice. A module has exactly one adapter: remove one of its entry(...) from modules([ ... ]).`,
      );
    }
    const sharing = byLabel.get(label);
    if (sharing !== undefined) {
      throw new Error(
        sharedLabelMessage(label, sharing.moduleFilePath, moduleFilePath),
      );
    }
    byLabel.set(label, binding);
    byModule.set(moduleFilePath, binding);
  }
  return { byLabel, byModule };
}

/**
 * A module's file path and serialized schema, or `null` for something that is
 * not a module. Takes `unknown` because a JavaScript project's `entry()` can
 * be handed anything.
 */
export function serializedSchemaOf(module: unknown): {
  moduleFilePath: ModuleFilePath;
  schema: SerializedSchema;
} | null {
  if (!Internal.isValModule(module)) {
    return null;
  }
  const moduleFilePath = Internal.getValPath(module);
  const schema = Internal.getSchema(module);
  if (moduleFilePath === undefined || schema === undefined) {
    return null;
  }
  return {
    moduleFilePath:
      Internal.splitModuleFilePathAndModulePath(moduleFilePath)[0],
    schema: schema["executeSerialize"](),
  };
}
