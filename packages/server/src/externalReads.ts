import {
  VAL_EXTENSION,
  type ModuleFilePath,
  type SerializedSchema,
} from "@valbuild/core";
import type { ReadonlyJSONValue } from "@valbuild/core/patch";
import {
  baseModuleContent,
  classifyExternalOverlay,
  entryState,
  externalStoreLimit,
  externalTextMatches,
  mergeExternalCount,
  mergeExternalSearchPage,
  mergeExternalKeyPage,
  resolveEntry,
  touchedExternalKeys,
  type ExternalCountAnswer,
  type ExternalKeysPage,
  type ExternalOverlayKeys,
  type ModuleContent,
} from "@valbuild/shared/internal";
import type { ExternalIssue } from "./externalRecords";
import type {
  ExternalBinding,
  ExternalCallOpts,
  ExternalOpResult,
} from "./externalRegistry";

/**
 * Reading an external record: the store's answer, with a chain on top.
 *
 * See "External records" in `architecture/content-versions.md`. The merge is
 * `externalOverlay.ts` in `@valbuild/shared`, which the Studio calls too; this
 * file only decides what to ask the store for and holds the one answer worth
 * keeping (the derived count).
 *
 * The chain comes from the CALLER, as a `ModuleContent`: the head's module for
 * the server's draft readers, the base (no chain) for a visitor and for the
 * Studio's endpoints, which apply their own.
 */

/**
 * An external record with no chain on top: the store as it is. What a visitor
 * reads, and what the Studio's endpoints answer (the Studio applies its own).
 */
export const STORE_ONLY: ModuleContent = baseModuleContent({
  [VAL_EXTENSION]: "external",
});

/** A read's answer, or why it could not be made, in the editor's terms. */
export type ExternalRead<T> =
  | { status: "success"; value: T; warnings: ExternalIssue[] }
  | { status: "error"; error: ExternalIssue };

function failed<T>(res: ExternalOpResult<unknown>): ExternalRead<T> {
  if (res.status === "success") {
    throw new Error("failed() was given a success");
  }
  return { status: "error", error: res.error };
}

/**
 * Which of the touched keys the store has: one `get` of exactly those, so a
 * listing costs what the chain touched, never the store's size.
 */
async function overlayKeysOf(
  binding: ExternalBinding,
  module: ModuleContent,
  opts: ExternalCallOpts,
): Promise<ExternalRead<ExternalOverlayKeys>> {
  const touched = touchedExternalKeys(module);
  if (touched.length === 0) {
    return {
      status: "success",
      value: { adds: [], removes: new Set() },
      warnings: [],
    };
  }
  const got = await binding.get(touched, opts);
  if (got.status === "error") return failed(got);
  const inStore = new Map<string, boolean>();
  for (const key of touched) {
    inStore.set(key, got.value.get(key) !== null);
  }
  return {
    status: "success",
    value: classifyExternalOverlay(module, inStore),
    warnings: got.warnings,
  };
}

/** A page of keys, with `module`'s chain on top. */
export async function readExternalKeys(
  binding: ExternalBinding,
  module: ModuleContent,
  args: { cursor: string | null; limit: number },
  opts: ExternalCallOpts = {},
): Promise<ExternalRead<ExternalKeysPage>> {
  const overlay = await overlayKeysOf(binding, module, opts);
  if (overlay.status === "error") return overlay;
  const page = await binding.keys(
    {
      cursor: args.cursor,
      limit: externalStoreLimit(args.cursor, overlay.value, args.limit),
    },
    opts,
  );
  if (page.status === "error") return failed(page);
  return {
    status: "success",
    value: mergeExternalKeyPage(page.value, args.cursor, overlay.value),
    warnings: [...overlay.warnings, ...page.warnings],
  };
}

/** One entry's answer. */
export type ExternalEntry =
  | { kind: "content"; content: ReadonlyJSONValue }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/**
 * Entries by key, with `module`'s chain on top. Reads from the store only the
 * base entries the chain has not replaced, in one `get`.
 */
export async function readExternalEntries(
  binding: ExternalBinding,
  module: ModuleContent,
  keys: readonly string[],
  opts: ExternalCallOpts = {},
): Promise<ExternalRead<ReadonlyMap<string, ExternalEntry>>> {
  const states = keys.map((key) => [key, entryState(module, key)] as const);
  const needed = new Set<string>();
  for (const [, state] of states) {
    if (state?.kind === "waiting") needed.add(state.from);
  }
  const got = await binding.get([...needed], opts);
  if (got.status === "error") return failed(got);
  const out = new Map<string, ExternalEntry>();
  for (const [key, state] of states) {
    const read = resolveEntry(key, state, (from) => {
      const value = got.value.get(from);
      return value === null || value === undefined ? undefined : jsonOf(value);
    });
    out.set(
      key,
      read.kind === "error" ? { kind: "error", message: read.message } : read,
    );
  }
  return { status: "success", value: out, warnings: got.warnings };
}

/**
 * What a store returned, as JSON: a store hands back whatever its driver
 * gives (a `Date`, a `Buffer`, a class instance), and only JSON can be
 * patched, encoded and sent.
 */
function jsonOf(value: unknown): ReadonlyJSONValue {
  return JSON.parse(JSON.stringify(value));
}

/** How long a derived count is kept when the adapter has no `version`. */
const DERIVED_COUNT_TTL_MS = 30_000;

/**
 * The count, kept where it is expensive.
 *
 * A delegated count (`count` on the adapter) is the store's own and cheap to
 * ask; a derived one pages every key. That one is kept per binding until the
 * adapter's `version()` token moves, a publish through Val writes to it
 * ({@link forget}), or {@link DERIVED_COUNT_TTL_MS} passes when the adapter has
 * no token. Kept, never per page: a page of keys does not count.
 */
export class ExternalCounts {
  /**
   * By who asked, too: an adapter lists entries for an editor that it keeps
   * from a visitor, and a visitor told an editor's count is told of them.
   */
  private readonly kept = new WeakMap<
    ExternalBinding,
    Map<
      string | null,
      { count: ExternalCountAnswer; token: string | null; at: number }
    >
  >();

  constructor(private readonly now: () => number = Date.now) {}

  forget(binding: ExternalBinding): void {
    this.kept.delete(binding);
  }

  async read(
    binding: ExternalBinding,
    module: ModuleContent,
    opts: ExternalCallOpts = {},
  ): Promise<ExternalRead<ExternalCountAnswer>> {
    const store = await this.storeCount(binding, opts);
    if (store.status === "error") return store;
    const overlay = await overlayKeysOf(binding, module, opts);
    if (overlay.status === "error") return overlay;
    return {
      status: "success",
      value: mergeExternalCount(store.value, overlay.value),
      warnings: [...store.warnings, ...overlay.warnings],
    };
  }

  private async storeCount(
    binding: ExternalBinding,
    opts: ExternalCallOpts,
  ): Promise<ExternalRead<ExternalCountAnswer>> {
    if (binding.capabilities.count !== "derived") {
      const count = await binding.count(opts);
      return count.status === "error" ? failed(count) : count;
    }
    let token: string | null = null;
    if (binding.capabilities.version) {
      const version = await binding.version(opts);
      // A store whose token cannot be read is counted again rather than
      // trusted: the token is what says the kept count is still right.
      token = version.status === "success" ? version.value : null;
    }
    const byAuthor = this.kept.get(binding) ?? new Map();
    const author = opts.author?.id ?? null;
    const kept = byAuthor.get(author);
    if (
      kept !== undefined &&
      (token !== null
        ? kept.token === token
        : this.now() - kept.at < DERIVED_COUNT_TTL_MS)
    ) {
      return { status: "success", value: kept.count, warnings: [] };
    }
    const count = await binding.count(opts);
    if (count.status === "error") return failed(count);
    byAuthor.set(author, { count: count.value, token, at: this.now() });
    this.kept.set(binding, byAuthor);
    return count;
  }
}

/** The one of this process: what a publish forgets, a page counts again. */
export const externalCounts = new ExternalCounts();

/** The module's schema says `.external()`: is this the root record? */
export function externalLabelOf(
  schema: SerializedSchema | undefined,
): string | null {
  return schema?.type === "record" && typeof schema.external === "string"
    ? schema.external
    : null;
}

export type { ModuleFilePath };

/**
 * An external record as a draft shows it: the head's chain at the newest
 * version, over the store. What the server's draft readers read, and the
 * one function they call for it.
 *
 * Answers `null` when `path` has no adapter, and an error when the head
 * cannot be read: a draft that cannot be read is not shown as the published
 * content here, because the published content of an external record is the
 * store's, which is exactly what the editor is changing.
 */
export async function draftExternal(
  ops: {
    externalBinding(path: ModuleFilePath): ExternalBinding | null;
    head: {
      module(
        path: ModuleFilePath,
      ): Promise<
        | { ok: { module: { content: ModuleContent } } | null }
        | { error: { message: string } }
      >;
    };
  },
  path: ModuleFilePath,
): Promise<
  | { status: "success"; binding: ExternalBinding; module: ModuleContent }
  | { status: "not-external" }
  | { status: "error"; error: ExternalIssue }
> {
  const binding = ops.externalBinding(path);
  if (binding === null) return { status: "not-external" };
  const held = await ops.head.module(path);
  if ("error" in held) {
    return {
      status: "error",
      error: { message: held.error.message, retryable: true },
    };
  }
  return {
    status: "success",
    binding,
    module: held.ok?.module.content ?? STORE_ONLY,
  };
}

/**
 * Search, with `module`'s chain on top.
 *
 * - Delegated (`search` on the adapter): the store's hits on keys the chain
 *   did not touch, and the touched keys that match with the edits applied,
 *   on the first page only (`mergeExternalSearchPage`).
 * - Declined (`search: false`): `declined`, which a caller shows as "search
 *   is not available here" -- never as "no matches".
 * - Derived (no `search`): Val does not page a whole store on an editor's
 *   behalf, so only the touched keys are searched, and `partial` says so.
 */
export async function readExternalSearch(
  binding: ExternalBinding,
  module: ModuleContent,
  query: { text: string; cursor: string | null; limit: number },
  opts: ExternalCallOpts = {},
): Promise<
  ExternalRead<
    | {
        kind: "hits";
        hits: { key: string }[];
        cursor: string | null;
        partial: boolean;
      }
    | { kind: "declined" }
  >
> {
  if (binding.capabilities.search === "declined") {
    return { status: "success", value: { kind: "declined" }, warnings: [] };
  }
  const touchedKeys = touchedExternalKeys(module);
  const overlayMatches: string[] = [];
  const warnings: ExternalIssue[] = [];
  if (query.cursor === null && touchedKeys.length > 0) {
    const touched = await readExternalEntries(
      binding,
      module,
      touchedKeys,
      opts,
    );
    if (touched.status === "error") return touched;
    warnings.push(...touched.warnings);
    for (const [key, entry] of touched.value) {
      if (
        entry.kind === "content" &&
        externalTextMatches(entry.content, query.text)
      ) {
        overlayMatches.push(key);
      }
    }
  }
  const touched = new Set(touchedKeys);
  if (binding.capabilities.search === "derived") {
    return {
      status: "success",
      value: {
        kind: "hits",
        ...mergeExternalSearchPage(
          { hits: [], cursor: null },
          query.cursor,
          touched,
          overlayMatches,
        ),
        partial: true,
      },
      warnings,
    };
  }
  const res = await binding.search(query, opts);
  if (res.status === "error") return failed(res);
  if (res.value.status !== "delegated") {
    return { status: "success", value: { kind: "declined" }, warnings };
  }
  return {
    status: "success",
    value: {
      kind: "hits",
      ...mergeExternalSearchPage(
        res.value.page,
        query.cursor,
        touched,
        overlayMatches,
      ),
      partial: false,
    },
    warnings: [...warnings, ...res.warnings],
  };
}
