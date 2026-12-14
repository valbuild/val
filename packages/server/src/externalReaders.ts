import { Internal, type ModuleFilePath } from "@valbuild/core";
import type { ModuleContent } from "@valbuild/shared/internal";
import { VAL_SESSION_COOKIE } from "@valbuild/shared/internal";
import type { ReaderRuntime } from "./draftReads";
import type { ExternalIssue } from "./externalRecords";
import type { ExternalBinding, ExternalRegistry } from "./externalRegistry";
import {
  ExternalCounts,
  STORE_ONLY,
  draftExternal,
  readExternalEntries,
  readExternalKeys,
  type ExternalEntry,
} from "./externalReads";

/**
 * What a page's server-side reader reads an external record against, for one
 * request: the binding, and the chain to put on top of the store.
 *
 * - A VISITOR reads the store as it is (`STORE_ONLY`). Nothing of Val's data
 *   layer is loaded for it: the registry comes from the app's config, and the
 *   runtime is never asked for. A visitor's page is on every request's path.
 * - An EDITOR in draft mode, with a session the runtime accepts
 *   (`ValRuntime.authorize`, the rule every draft read follows), reads the
 *   head's chain on top. A draft that cannot be read is reported, not shown
 *   as the store: for an external record the store IS what the editor is
 *   changing, so showing it as the draft would look like lost work.
 */
export type ExternalReadContext =
  | {
      status: "ready";
      binding: ExternalBinding;
      module: ModuleContent;
      /** Read with a draft on top: what decides edit tags. */
      draft: boolean;
    }
  | { status: "not-external"; message: string }
  | { status: "error"; error: ExternalIssue };

type Cookies = {
  get(name: string): { name: string; value: string } | undefined;
};

export function externalReadContext(deps: {
  registry: ExternalRegistry | null;
  runtime: ReaderRuntime;
  isEnabled: () => Promise<boolean>;
  getCookies: () => Promise<Cookies>;
}): (path: ModuleFilePath) => Promise<ExternalReadContext> {
  return async (path) => {
    const binding = deps.registry?.byModule.get(path) ?? null;
    if (binding === null) {
      return {
        status: "not-external",
        message:
          deps.registry === null
            ? `'${path}' is read as an external record, but the content readers were not given an \`external\` option. Pass the same modules({ ... }) initValServer gets.`
            : `'${path}' has no adapter in the \`external\` option the content readers were given.`,
      };
    }
    // A draft mode that cannot be read is off: the published store.
    const enabled = await deps.isEnabled().catch(() => false);
    if (!enabled) {
      return { status: "ready", binding, module: STORE_ONLY, draft: false };
    }
    let session: string | undefined;
    try {
      session = (await deps.getCookies()).get(VAL_SESSION_COOKIE)?.value;
    } catch {
      session = undefined;
    }
    const runtime = await deps.runtime();
    if (!runtime.authorize(session)) {
      // Draft mode on a browser without a session Val accepts: the published
      // store, exactly as every other draft read does.
      return { status: "ready", binding, module: STORE_ONLY, draft: false };
    }
    const draft = await draftExternal(runtime.ops, path);
    if (draft.status === "error") return draft;
    if (draft.status === "not-external") {
      return {
        status: "not-external",
        message: `'${path}' has no adapter in the \`external\` option initValServer was given.`,
      };
    }
    return {
      status: "ready",
      binding: draft.binding,
      module: draft.module,
      draft: true,
    };
  };
}

/**
 * An external record could not be read for a page. Thrown by the readers, so
 * a loader's error boundary gets it. `retryable` is the adapter's own word on
 * whether reading again can help.
 */
export class ExternalReadError extends Error {
  readonly retryable: boolean;
  constructor(message: string, issue?: ExternalIssue) {
    super(
      issue === undefined
        ? message
        : `${message} The adapter said: ${issue.message}`,
    );
    this.name = "ExternalReadError";
    this.retryable = issue?.retryable === true;
  }
}

/** A page of keys, as a reader hands it to the app. */
export type ExternalKeysPage = {
  keys: string[];
  /** Pass it back for the next page; `null` on the last. */
  cursor: string | null;
};

/** How many entries, as a reader hands it to the app. */
export type ExternalCount =
  /** `exact: false` means "at least": Val stopped counting. */
  | { count: number; exact: boolean }
  /** The adapter has `count: false`. Not zero. */
  | "unavailable";

/** Page size for a whole-record read: the most one `/external/keys` takes. */
const WHOLE_RECORD_PAGE = 500;
/**
 * Past this many entries, a whole-record read (`fetchVal`) says once, in
 * development, that `fetchValKeys` / `fetchValEntries` read a page at a time.
 * Not a limit: reading everything is allowed, it is just not free.
 */
const LARGE_RECORD = 1000;

/**
 * The reads a page's server-side readers make of external records, for both
 * frameworks: `@valbuild/tanstack/server`'s `initValContent` and
 * `@valbuild/next/rsc`'s `initValRsc` encode what these return. Each call
 * decides afresh, from the request, whether a draft goes on top
 * ({@link externalReadContext}).
 */
export function createExternalReaders(
  context: (path: ModuleFilePath) => Promise<ExternalReadContext>,
) {
  const counts = new ExternalCounts();
  const warned = new Set<ModuleFilePath>();

  const ready = async (path: ModuleFilePath) => {
    const read = await context(path);
    if (read.status === "not-external") {
      throw new ExternalReadError(read.message);
    }
    if (read.status === "error") {
      throw new ExternalReadError(
        `Could not read the draft of '${path}'.`,
        read.error,
      );
    }
    return read;
  };

  const page = async (
    read: Extract<ExternalReadContext, { status: "ready" }>,
    cursor: string | null,
    limit: number,
  ): Promise<ExternalKeysPage> => {
    const res = await readExternalKeys(read.binding, read.module, {
      cursor,
      limit,
    });
    if (res.status === "error") {
      throw new ExternalReadError(
        `Could not list the entries of '${read.binding.label}'.`,
        res.error,
      );
    }
    return { keys: [...res.value.keys], cursor: res.value.cursor };
  };

  const entriesOf = async (
    read: Extract<ExternalReadContext, { status: "ready" }>,
    keys: readonly string[],
  ): Promise<ReadonlyMap<string, ExternalEntry>> => {
    const res = await readExternalEntries(read.binding, read.module, keys);
    if (res.status === "error") {
      throw new ExternalReadError(
        `Could not read entries of '${read.binding.label}'.`,
        res.error,
      );
    }
    return res.value;
  };

  /** Only content: an entry that is gone, or whose edit failed, is left out. */
  const contentOf = (
    label: string,
    entries: ReadonlyMap<string, ExternalEntry>,
    keys: readonly string[],
  ): [string, unknown][] => {
    const out: [string, unknown][] = [];
    for (const key of keys) {
      const entry = entries.get(key);
      if (entry?.kind === "content") {
        out.push([key, entry.content]);
      } else if (entry?.kind === "error") {
        Internal.log.error(
          `entry '${key}' of '${label}' could not be read with its draft: ${entry.message}`,
        );
      }
    }
    return out;
  };

  return {
    /** Every entry, in the store's order: what `fetchVal` reads. */
    async all(
      path: ModuleFilePath,
    ): Promise<{ entries: [string, unknown][]; draft: boolean }> {
      const read = await ready(path);
      const entries: [string, unknown][] = [];
      let cursor: string | null = null;
      do {
        const listed = await page(read, cursor, WHOLE_RECORD_PAGE);
        entries.push(
          ...contentOf(
            read.binding.label,
            await entriesOf(read, listed.keys),
            listed.keys,
          ),
        );
        cursor = listed.cursor;
      } while (cursor !== null);
      if (
        entries.length > LARGE_RECORD &&
        !warned.has(path) &&
        isDevelopment()
      ) {
        warned.add(path);
        Internal.log.warn(
          `fetchVal read all ${entries.length} entries of '${read.binding.label}' (${path}) through its adapter, and does so on every render. To read a page at a time, use fetchValKeys and fetchValEntries.`,
        );
      }
      return { entries, draft: read.draft };
    },

    /** One page of keys: what `fetchValKeys` reads. */
    async keys(
      path: ModuleFilePath,
      args: { cursor: string | null; limit: number },
    ): Promise<ExternalKeysPage> {
      return page(await ready(path), args.cursor, args.limit);
    },

    /** The given entries: what `fetchValEntries` and `fetchValKey` read. */
    async entries(
      path: ModuleFilePath,
      keys: readonly string[],
    ): Promise<{ entries: [string, unknown][]; draft: boolean }> {
      const read = await ready(path);
      return {
        entries: contentOf(
          read.binding.label,
          await entriesOf(read, keys),
          keys,
        ),
        draft: read.draft,
      };
    },

    /** How many entries: what `fetchValCount` reads. */
    async count(path: ModuleFilePath): Promise<ExternalCount> {
      const read = await ready(path);
      const res = await counts.read(read.binding, read.module);
      if (res.status === "error") {
        throw new ExternalReadError(
          `Could not count the entries of '${read.binding.label}'.`,
          res.error,
        );
      }
      return res.value.status === "declined"
        ? "unavailable"
        : { count: res.value.count, exact: res.value.exact };
    },
  };
}

export type ExternalReaders = ReturnType<typeof createExternalReaders>;

function isDevelopment(): boolean {
  return (
    typeof process === "undefined" || process.env?.NODE_ENV !== "production"
  );
}
