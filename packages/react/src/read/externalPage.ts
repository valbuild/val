import { Internal, type ModuleFilePath } from "@valbuild/core";
import type { ContentSource } from "@valbuild/shared/internal";

/*
 * `.external()` records, as a page's HOOKS read them: `useVal` and
 * `useValKey`. The entries are in the app's own store, behind an adapter that
 * only exists on the server, so a hook asks for them and suspends:
 *
 * - on the server, through the adapter, in this process (`serverExternalFetch`);
 * - in the browser, from {@link EXTERNAL_READ_PATH} (`browserExternalFetch`).
 *
 * What the server render read is written into the page (`externalSeedScript`)
 * and the browser starts from it, so hydration fetches nothing again. A read
 * that is not in the seed is fetched, so a missing seed costs a request and
 * never a wrong page.
 *
 * See "Reading it in a page" in `architecture/content-versions.md`.
 */

/**
 * Where the browser reads external entries. PUBLIC: a visitor's browser has
 * no session, so whatever the adapter answers a read with no `author` is
 * published content, as a `.val.ts` in the bundle is. Under Val's own route,
 * so an app mounts nothing for it, and answered before Val's data layer is
 * loaded (`externalReadResponse` in `@valbuild/server/internal`).
 */
export const EXTERNAL_READ_PATH = "/api/val/external-content";

/** The most keys one request names: a url has a length. */
const KEYS_PER_REQUEST = 25;

/** Past this many entries, `useVal` of a whole record says so once. */
const LARGE_RECORD = 1000;

/** How long a failed read is a failure before a new render may ask again. */
const FAILED_FOR_MS = 1000;

/** What one request answers: entries, and where the next page starts. */
export type ExternalPage = {
  entries: [key: string, content: unknown][];
  /** `null` on the last page, and for a read by key. */
  cursor: string | null;
};

/** How the store asks: in this process on the server, over HTTP in a browser. */
export type ExternalFetch = {
  page(path: ModuleFilePath, cursor: string | null): Promise<ExternalPage>;
  keys(path: ModuleFilePath, keys: readonly string[]): Promise<ExternalPage>;
};

/** One read that is over, as the server hands it to the browser. */
export type ExternalSeed = {
  path: ModuleFilePath;
  /** The key read, or `null` for the whole record. */
  key: string | null;
  /** The entries read: none for a key the store does not have. */
  entries: [key: string, content: unknown][];
};

/** What a hook is told: the entries, a wait, or why there are none. */
export type ExternalPageRead<T> =
  | { status: "ready"; value: T }
  | { status: "pending"; ready: Promise<void> }
  | { status: "failed"; error: unknown };

type Entries = ReadonlyMap<string, unknown>;

type Kept = {
  path: ModuleFilePath;
  key: string | null;
  /** The latest answer. Kept while a newer one is being read. */
  value: Entries | null;
  failure: { error: unknown; at: number } | null;
  /** Settles, never rejects, when the first answer (or failure) is in. */
  ready: Promise<void>;
  /** Counts the reads made, so an older answer never replaces a newer one. */
  asked: number;
};

/**
 * What this page has read of external records.
 *
 * Per request on the server. One per page load in the browser
 * ({@link browserExternalStore}), and not in the provider's state: React
 * throws state away when a tree suspends before it is first committed, and
 * a store thrown away with it would ask again on every try, forever.
 */
export class ExternalPageStore {
  private readonly kept = new Map<string, Kept>();
  private readonly listeners = new Map<ModuleFilePath, Set<() => void>>();
  private readonly revisions = new Map<ModuleFilePath, number>();
  private readonly warned = new Set<ModuleFilePath>();
  /** Keys asked for in this tick, by module: they go out as one request. */
  private readonly queued = new Map<
    ModuleFilePath,
    Map<string, (page: Promise<ExternalPage>) => void>
  >();

  /** Wakes a first read when its seed arrives. */
  private readonly arrivals = new Map<string, () => void>();
  private readonly answered: ExternalSeed[] = [];

  constructor(
    private readonly fetcher: ExternalFetch,
    private readonly options: {
      /**
       * While more of the page may still arrive, and a seed with it: settles
       * once it is all here. `null` when it is.
       */
      arriving?: () => Promise<void> | null;
      now?: () => number;
    } = {},
  ) {}

  /** Every entry of a record: `useVal`. */
  record(path: ModuleFilePath): ExternalPageRead<Entries> {
    return this.read(path, null);
  }

  /** One entry: `useValKey`. `undefined` when the store does not have it. */
  entry(
    path: ModuleFilePath,
    key: string,
  ): ExternalPageRead<{ content: unknown } | undefined> {
    const whole = this.kept.get(idOf(path, null))?.value;
    const read: ExternalPageRead<Entries> = whole
      ? { status: "ready", value: whole }
      : this.read(path, key);
    if (read.status !== "ready") return read;
    return {
      status: "ready",
      value: read.value.has(key) ? { content: read.value.get(key) } : undefined,
    };
  }

  /** Take what the server render read. */
  seed(seed: ExternalSeed): void {
    const id = idOf(seed.path, seed.key);
    const kept = this.kept.get(id);
    if (kept === undefined) {
      this.kept.set(id, {
        path: seed.path,
        key: seed.key,
        value: new Map(seed.entries),
        failure: null,
        ready: Promise.resolve(),
        asked: 0,
      });
    } else if (kept.value === null) {
      // A hook is waiting for it: this is the answer.
      kept.value = new Map(seed.entries);
      this.arrivals.get(id)?.();
    }
  }

  /** The first read still on its way, or `null`: what the seed waits on. */
  waiting(): Promise<void> | null {
    for (const kept of this.kept.values()) {
      if (kept.value === null && kept.failure === null) return kept.ready;
    }
    return null;
  }

  /** Every first answer so far, each once: what the seed is written from. */
  takeAnswered(): ExternalSeed[] {
    return this.answered.splice(0);
  }

  /**
   * Read again everything this page has read: an editor's change reached the
   * server, or draft mode was switched. What is on screen stays until the new
   * answer is in, and nothing suspends.
   */
  async refresh(): Promise<void> {
    await Promise.all(
      [...this.kept.values()].map(async (kept) => {
        // A first read still on its way is what a hook is suspended on: let
        // it answer, then ask again.
        if (kept.value === null) await kept.ready;
        await this.ask(kept);
      }),
    );
  }

  /**
   * This store as a source of a read: it answers no module (an external
   * record is read by {@link record} and {@link entry}), and says when a read
   * of one would answer differently.
   */
  readonly source: ContentSource = {
    name: "external",
    module: () => ({ status: "pass" }),
    entry: () => ({ status: "pass" }),
    subscribe: (paths, onChange) => {
      for (const path of paths) {
        const listeners = this.listeners.get(path) ?? new Set();
        listeners.add(onChange);
        this.listeners.set(path, listeners);
      }
      return () => {
        for (const path of paths) this.listeners.get(path)?.delete(onChange);
      };
    },
    revision: (paths) =>
      paths.map((path) => this.revisions.get(path) ?? 0).join(","),
  };

  private read(
    path: ModuleFilePath,
    key: string | null,
  ): ExternalPageRead<Entries> {
    const id = idOf(path, key);
    let kept = this.kept.get(id);
    if (
      kept?.failure &&
      kept.value === null &&
      this.now() - kept.failure.at > FAILED_FOR_MS
    ) {
      // An error boundary's Try again renders the hook anew: ask anew.
      this.kept.delete(id);
      kept = undefined;
    }
    if (kept === undefined) {
      kept = {
        path,
        key,
        value: null,
        failure: null,
        ready: Promise.resolve(),
        asked: 0,
      };
      this.kept.set(id, kept);
      kept.ready = this.ask(kept);
    }
    if (kept.value !== null) return { status: "ready", value: kept.value };
    if (kept.failure !== null) {
      return { status: "failed", error: kept.failure.error };
    }
    return { status: "pending", ready: kept.ready };
  }

  private async ask(kept: Kept): Promise<void> {
    const asked = ++kept.asked;
    const again = asked > 1;
    const first = kept.value === null;
    if (first && (await this.seeded(kept))) return;
    try {
      const entries =
        kept.key === null
          ? await this.everyPage(kept.path)
          : (await this.oneKey(kept.path, kept.key)).entries;
      if (asked !== kept.asked) return;
      kept.value = new Map(entries);
      kept.failure = null;
      if (first) {
        this.answered.push({ path: kept.path, key: kept.key, entries });
      }
      // A hook waiting on the first answer is woken by its promise.
      if (again) this.changed(kept.path);
    } catch (error) {
      if (asked !== kept.asked) return;
      if (first) {
        kept.failure = { error, at: this.now() };
      } else {
        // What is on screen is still what was last read.
        Internal.log.warn(
          `could not read '${kept.path}' again; the page shows what it had`,
          error,
        );
      }
    }
  }

  /**
   * Whether the server's own read of it came with the page, waiting for the
   * rest of the page while it is still arriving: a boundary can hydrate
   * before the script that carries what it was rendered with.
   */
  private async seeded(kept: Kept): Promise<boolean> {
    const arriving = this.options.arriving?.() ?? null;
    if (arriving === null) return false;
    const id = idOf(kept.path, kept.key);
    await Promise.race([
      arriving,
      new Promise<void>((resolve) => this.arrivals.set(id, resolve)),
    ]);
    this.arrivals.delete(id);
    return kept.value !== null;
  }

  private async everyPage(
    path: ModuleFilePath,
  ): Promise<ExternalPage["entries"]> {
    const entries: ExternalPage["entries"] = [];
    let cursor: string | null = null;
    do {
      const page: ExternalPage = await this.fetcher.page(path, cursor);
      entries.push(...page.entries);
      cursor = page.cursor;
    } while (cursor !== null);
    if (entries.length > LARGE_RECORD && !this.warned.has(path)) {
      this.warned.add(path);
      Internal.log.warn(
        `useVal read all ${entries.length} entries of ${path}, one request per page of them. To read one entry use useValKey; to read a page of them use fetchValKeys and fetchValEntries in a loader.`,
      );
    }
    return entries;
  }

  /** One key, with the others asked for in the same tick. */
  private oneKey(path: ModuleFilePath, key: string): Promise<ExternalPage> {
    return new Promise((resolve) => {
      let queue = this.queued.get(path);
      if (queue === undefined) {
        queue = new Map();
        this.queued.set(path, queue);
        queueMicrotask(() => this.flush(path));
      }
      queue.set(key, resolve);
    });
  }

  private flush(path: ModuleFilePath): void {
    const queue = [...(this.queued.get(path) ?? [])];
    this.queued.delete(path);
    for (let at = 0; at < queue.length; at += KEYS_PER_REQUEST) {
      const batch = queue.slice(at, at + KEYS_PER_REQUEST);
      const answer = this.fetcher.keys(
        path,
        batch.map(([key]) => key),
      );
      for (const [key, resolve] of batch) {
        resolve(
          answer.then((page) => ({
            entries: page.entries.filter(([found]) => found === key),
            cursor: null,
          })),
        );
      }
    }
  }

  private changed(path: ModuleFilePath): void {
    this.revisions.set(path, (this.revisions.get(path) ?? 0) + 1);
    for (const listener of [...(this.listeners.get(path) ?? [])]) listener();
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

function idOf(path: ModuleFilePath, key: string | null): string {
  return JSON.stringify([path, key]);
}

// #region in the browser

/** Why the browser could not read an external record. */
export class ExternalFetchError extends Error {
  constructor(
    message: string,
    /** The adapter's word on whether asking again can help. */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ExternalFetchError";
  }
}

/** Reads {@link EXTERNAL_READ_PATH}, with the browser's own cookies. */
export function browserExternalFetch(
  send: (url: string) => Promise<Response> = (url) => fetch(url),
): ExternalFetch {
  const get = async (
    path: ModuleFilePath,
    params: [string, string][],
  ): Promise<ExternalPage> => {
    const query = new URLSearchParams([["path", path], ...params]);
    let res: Response;
    try {
      res = await send(`${EXTERNAL_READ_PATH}?${query}`);
    } catch {
      throw new ExternalFetchError(
        `Could not reach the site to read '${path}'.`,
        true,
      );
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.ok && isExternalPage(body)) return body;
    throw new ExternalFetchError(
      messageOf(body) ?? `Could not read '${path}' (${res.status}).`,
      isRetryable(body),
    );
  };
  return {
    page: (path, cursor) =>
      get(path, cursor === null ? [] : [["cursor", cursor]]),
    keys: (path, keys) =>
      get(
        path,
        keys.map((key) => ["key", key]),
      ),
  };
}

function isExternalPage(body: unknown): body is ExternalPage {
  return (
    typeof body === "object" &&
    body !== null &&
    "entries" in body &&
    Array.isArray(body.entries) &&
    body.entries.every(
      (entry: unknown) =>
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === "string",
    ) &&
    "cursor" in body &&
    (body.cursor === null || typeof body.cursor === "string")
  );
}

function messageOf(body: unknown): string | null {
  return typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
    ? body.message
    : null;
}

function isRetryable(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    "retryable" in body &&
    body.retryable === true
  );
}

/** Where the seed scripts leave what the server read. */
const SEED = "__val_external";

/**
 * The script that hands the browser what the server read: a push onto a list
 * the browser's store takes from, and then listens on. `<` is escaped, so
 * nothing in the content can end the element. It removes itself, so the
 * browser hydrates the nothing that {@link ExternalSeedScript} renders there.
 */
export function externalSeedScript(seeds: readonly ExternalSeed[]): string {
  const json = JSON.stringify(seeds).replace(/</g, "\\u003c");
  return `(self.${SEED}=self.${SEED}||[]).push(...${json});document.currentScript.remove()`;
}

/** Takes the seeds that are here, and each one that comes after. */
function listenForSeeds(store: ExternalPageStore): void {
  const take = (...seeds: unknown[]) => {
    for (const seed of seeds) if (isSeed(seed)) store.seed(seed);
  };
  const here: unknown = Reflect.get(globalThis, SEED);
  if (Array.isArray(here)) take(...here);
  Reflect.set(globalThis, SEED, { push: take });
}

function isSeed(value: unknown): value is ExternalSeed {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    typeof value.path === "string" &&
    "key" in value &&
    (value.key === null || typeof value.key === "string") &&
    "entries" in value &&
    Array.isArray(value.entries)
  );
}

/** Settles when the page's HTML is all here; `null` when it already is. */
function pageArriving(): Promise<void> | null {
  if (document.readyState !== "loading") return null;
  return new Promise((resolve) =>
    document.addEventListener("DOMContentLoaded", () => resolve(), {
      once: true,
    }),
  );
}

let pageStore: ExternalPageStore | null = null;

/** This page's store, starting from what the server wrote into the HTML. */
export function browserExternalStore(): ExternalPageStore {
  if (pageStore === null) {
    pageStore = new ExternalPageStore(browserExternalFetch(), {
      arriving: pageArriving,
    });
    listenForSeeds(pageStore);
  }
  return pageStore;
}

// #region on the server

/**
 * Where the server's readers leave themselves for the hooks of a page this
 * process renders. On `globalThis` because the hooks' module is the browser's
 * too, and must not import the server's; a `Symbol.for` key because the two
 * are bundled apart (Next's server and client-component layers, vite's).
 */
const SERVER_FETCH: unique symbol = Symbol.for("@valbuild/externalFetch");

export function provideServerExternalFetch(fetcher: ExternalFetch): void {
  Reflect.set(globalThis, SERVER_FETCH, fetcher);
}

function isExternalFetch(value: unknown): value is ExternalFetch {
  return (
    typeof value === "object" &&
    value !== null &&
    "page" in value &&
    typeof value.page === "function" &&
    "keys" in value &&
    typeof value.keys === "function"
  );
}

/** The store of ONE server render. */
export function serverExternalStore(): ExternalPageStore {
  const asked = async (): Promise<ExternalFetch> => {
    const fetcher: unknown = Reflect.get(globalThis, SERVER_FETCH);
    if (!isExternalFetch(fetcher)) {
      // React shows the boundary's fallback, and the browser reads it.
      throw new Error(
        "useVal read an external record while rendering on the server, before this app's Val readers were set up, so the browser reads it instead. Import the file that calls initValContent (TanStack) or initValRsc (Next) from your layout, e.g. by calling fetchValDraft there.",
      );
    }
    return fetcher;
  };
  return new ExternalPageStore({
    page: async (path, cursor) => (await asked()).page(path, cursor),
    keys: async (path, keys) => (await asked()).keys(path, keys),
  });
}
