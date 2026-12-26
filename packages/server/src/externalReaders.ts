import { Internal, type ModuleFilePath } from "@valbuild/core";
import type { ModuleContent } from "@valbuild/shared/internal";
import { VAL_SESSION_COOKIE } from "@valbuild/shared/internal";
import { draftAccess, type DraftToken, type ReaderRuntime } from "./draftReads";
import type { ExternalIssue } from "./externalRecords";
import type {
  ExternalBinding,
  ExternalCallOpts,
  ExternalRegistry,
} from "./externalRegistry";
import {
  externalCounts,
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
      /**
       * Who the adapter is told is reading: an editor, and never a visitor.
       * What an adapter answers a read with no `author` is public.
       */
      opts: ExternalCallOpts;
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
  /** See `DraftToken`. */
  token?: DraftToken;
}): (path: ModuleFilePath) => Promise<ExternalReadContext> {
  // A token that cannot be looked for is none: a visitor's read must not fail
  // because there is no request to ask.
  const token = deps.token && {
    ...deps.token,
    read: () =>
      Promise.resolve(deps.token?.read() ?? null).catch((error: unknown) => {
        Internal.log.debug("could not look for the request's token", error);
        return null;
      }),
  };
  return async (path) => {
    const binding = deps.registry?.byModule.get(path) ?? null;
    if (binding === null) {
      return {
        status: "not-external",
        message:
          deps.registry === null
            ? `'${path}' is read as an external record, but the content readers were not given an \`external\` option. Pass the same modules([ ... ]) initValServer gets.`
            : `'${path}' has no adapter in the \`external\` option the content readers were given.`,
      };
    }
    const session = async () => {
      try {
        return (await deps.getCookies()).get(VAL_SESSION_COOKIE)?.value;
      } catch {
        return undefined;
      }
    };
    // The rule every draft read follows: draft mode AND a session the runtime
    // accepts, or a token Val Build signed. The draft-mode cookie alone is a
    // switch anyone can set, and reads the published store.
    const access = await draftAccess({
      runtime: deps.runtime,
      // A draft mode that cannot be read is off.
      enabled: await deps.isEnabled().catch(() => false),
      session,
      ...(token !== undefined ? { token } : {}),
    });
    if (access === null) {
      return {
        status: "ready",
        binding,
        module: STORE_ONLY,
        draft: false,
        opts: {},
      };
    }
    const { runtime } = access;
    const author =
      access.via === "session"
        ? (runtime.authorOf?.(await session()) ?? null)
        : null;
    const draft = await draftExternal(runtime.ops, path);
    if (access.via === "token") {
      await token?.shown(draft.status === "success");
    }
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
      opts: author === null ? {} : { author: { id: author } },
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
  /** No adapter serves the module, or not to this reader: nothing was asked of a store. */
  readonly notExternal: boolean;
  constructor(message: string, issue?: ExternalIssue) {
    super(
      issue === undefined
        ? message
        : `${message} The adapter said: ${issue.message}`,
    );
    this.name = "ExternalReadError";
    this.retryable = issue?.retryable === true;
    this.notExternal = issue === undefined;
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

/** A page of entries, as a page's hooks read them. */
export type ExternalPage = {
  entries: [key: string, content: unknown][];
  cursor: string | null;
};

/**
 * The most entries one request of a page's hooks reads, by page or by key.
 * The endpoint is public, so this bounds what one request can ask of a store.
 */
const PAGE_READ_MAX = 100;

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

  /**
   * For a page's HOOKS, whose reads a public endpoint answers: only a record
   * whose schema says `"public"`. To anyone else it is as good as not there.
   */
  const readyForHooks = async (path: ModuleFilePath) => {
    const read = await ready(path);
    if (read.binding.access !== "public") {
      throw new ExternalReadError(
        `'${path}' is .external("${read.binding.label}", "${read.binding.access}"), so useVal and useValKey cannot read it: read it on the server with fetchVal, or make it .external("${read.binding.label}", "public") if anyone may read it.`,
      );
    }
    return read;
  };

  const page = async (
    read: Extract<ExternalReadContext, { status: "ready" }>,
    cursor: string | null,
    limit: number,
  ): Promise<ExternalKeysPage> => {
    const res = await readExternalKeys(
      read.binding,
      read.module,
      { cursor, limit },
      read.opts,
    );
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
    const res = await readExternalEntries(
      read.binding,
      read.module,
      keys,
      read.opts,
    );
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

    /**
     * One bounded page of entries, or the given ones: what a page's hooks
     * read (`ExternalFetch` in `@valbuild/react/internal`), on the server in
     * this process and in the browser through {@link externalReadResponse}.
     */
    async page(
      path: ModuleFilePath,
      cursor: string | null,
    ): Promise<ExternalPage> {
      const read = await readyForHooks(path);
      const listed = await page(read, cursor, PAGE_READ_MAX);
      const entries = await entriesOf(read, listed.keys);
      return {
        entries: contentOf(read.binding.label, entries, listed.keys),
        cursor: listed.cursor,
      };
    },

    /** See {@link page}. */
    async byKey(
      path: ModuleFilePath,
      keys: readonly string[],
    ): Promise<ExternalPage> {
      const read = await readyForHooks(path);
      return {
        entries: contentOf(
          read.binding.label,
          await entriesOf(read, keys),
          keys,
        ),
        cursor: null,
      };
    },

    /** How many entries: what `fetchValCount` reads. */
    async count(path: ModuleFilePath): Promise<ExternalCount> {
      const read = await ready(path);
      const res = await externalCounts.read(
        read.binding,
        read.module,
        read.opts,
      );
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

/**
 * `GET /api/val/external-content`: external entries, for the hooks of a page
 * in a browser. `?path=<module>` with `&cursor=` for one page of entries, or
 * with `&key=` (repeated) for those entries.
 *
 * PUBLIC, with no session required: a visitor's browser has none. A visitor
 * gets the store as the adapter answers a read with no `author`; an editor
 * in draft mode with an accepted session gets their draft on top. The
 * adapter is the boundary, so `cursor` and `key` reach it as anyone typed
 * them. A `"server-only"` record is a 404, as a module that is not external
 * is: the types stop a hook from asking for one, and this stops anyone else.
 *
 * Answered from the readers alone, before the API's server is loaded: a
 * visitor's read never starts Val's data layer.
 */
export async function externalReadResponse(
  readers: Pick<ExternalReaders, "page" | "byKey">,
  request: Request,
): Promise<Response> {
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "content-type": "application/json",
        // An editor's draft and a visitor's store are one url, and the store
        // changes on its own clock.
        "cache-control": "private, no-store",
      },
    });
  if (request.method !== "GET") {
    return answer(405, { message: "Only GET." });
  }
  const query = new URL(request.url).searchParams;
  const path = query.get("path");
  const keys = query.getAll("key");
  if (path === null || !isModuleFilePath(path)) {
    return answer(400, { message: "'path' must name a Val module." });
  }
  if (keys.length > PAGE_READ_MAX) {
    return answer(400, {
      message: `At most ${PAGE_READ_MAX} keys in one request.`,
    });
  }
  try {
    return answer(
      200,
      keys.length > 0
        ? await readers.byKey(path, keys)
        : await readers.page(path, query.get("cursor")),
    );
  } catch (error) {
    // The store's own words are for the app's developer, not its visitors.
    Internal.log.error(`could not answer a page's read of '${path}'`, error);
    if (error instanceof ExternalReadError && error.notExternal) {
      return answer(404, {
        message: `'${path}' is not an external record a page can read.`,
      });
    }
    return answer(502, {
      message: "This content could not be loaded right now.",
      retryable: error instanceof ExternalReadError && error.retryable,
    });
  }
}

function isModuleFilePath(path: string): path is ModuleFilePath {
  return path.startsWith("/");
}

export type ExternalReaders = ReturnType<typeof createExternalReaders>;

function isDevelopment(): boolean {
  return (
    typeof process === "undefined" || process.env?.NODE_ENV !== "production"
  );
}
