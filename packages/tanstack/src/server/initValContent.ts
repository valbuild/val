import {
  type JsonEntryContentOf,
  type Resolvable,
  type ResolvedVal,
  type RouteValueOf,
  SET_AUTO_TAG_JSX_ENABLED,
} from "@valbuild/react/stega";
import {
  type Ready,
  type ReadEnv,
  awaitResolved,
  externalReaders,
  fetchValFrom,
  recordReaders,
  type RecordReaderFunctions,
  viewedExternalModule,
  recordIn,
  type RecordModule,
  provideServerExternalFetch,
  isJsonValuesRecordSchema,
  resolveVal,
  resolveValEntry,
  snapshotSource,
} from "@valbuild/react/internal";
import {
  ModuleFilePath,
  ValConfig,
  ValModules,
  Internal,
  type Json,
  type ResolvableModule,
  SourceObject,
} from "@valbuild/core";
import {
  readerSchemaVersion,
  keptOnce,
  VAL_SESSION_COOKIE,
  type ContentSource,
} from "@valbuild/shared/internal";
import type {
  ExternalOptionFor,
  ExternalReaders,
} from "@valbuild/server/internal";
/*
 * `@valbuild/server/internal` and nothing heavier: this module is on every
 * page's path, so what it imports statically a cold isolate evaluates before
 * it answers a visitor. That entry reaches the data layer only through
 * `createValRuntime`, which loads it when a draft read first asks -- see its
 * header, and `servingPath.test.ts` beside this file.
 */
import {
  checkValEditor,
  createExternalReaders,
  createValRuntime,
  draftForRequest,
  externalReadContext,
  externalRegistryOf,
  layeredSnapshot,
  proposalAsBuilt,
  readerSnapshot,
  servingBuildOf,
  readDraftChanges,
  readBearerToken,
  type DraftToken,
  type ReaderRuntime,
  type ValEditor,
  type ValEditorRequirement,
  type ValPatchStore,
} from "@valbuild/server/internal";
import { VERSION } from "../version";
import { requestCookies } from "./requestCookies";
import { getValRouteUrlFromVal, initValRouteFromVal } from "../routeFromVal";
import { valDraftMode, type ValDraftMode } from "./valDraftMode";
import type { ValDraft } from "../ValDraft";
import type { ValHttpMode } from "./initValServer";

/*
 * NOTE: no `SET_RSC(true)` here, unlike the Next package.
 *
 * That flag marks elements as having been rendered by a React Server Component
 * — a tree the browser cannot re-render, only re-request. A TanStack Start page
 * is server-RENDERED and then hydrated, so every element it produces is a
 * normal client element and the distinction does not exist.
 */

/*
 * The readers below are `resolveVal` (`@valbuild/react/stega`) over this
 * request's sources: the draft (`serverDraftSource`, in `@valbuild/server`),
 * then the proposal's or content version's snapshot, then the bundle. Only
 * the sources are TanStack's; the rule that picks between them is the same in
 * `@valbuild/next` and in the hooks. See `docs/plans/one-content-model.md`,
 * "One way to load".
 */

/**
 * What the readers read: this process's runtime for the app's `val.modules`
 * (`createValRuntime`), the same one `initValServer`'s server is built on.
 * Its head is the draft, read with the request's session. Asked for by the
 * first draft read, never by a visitor's. A getter, which keeps the runtime
 * and not the promise of it: see `ReaderRuntime` in `@valbuild/server`.
 */
export type { ReaderRuntime };

/** What a misuse of a reader is told, beside what went wrong. */
const WHERE =
  "fetchVal can only be used server-side (in a loader, a server function, or a server route). Use useVal in components.";

/**
 * What a read in this request reads, in order: the draft (in draft mode),
 * then the snapshot, then -- added by every read -- the bundle. Edit tags
 * are decided here, once, from draft mode.
 */
function requestEnv(
  enabled: boolean,
  draft: ContentSource | null,
  snapshot: Snapshot | undefined,
): ReadEnv {
  if (enabled) {
    SET_AUTO_TAG_JSX_ENABLED(true);
  }
  return {
    sources:
      draft === null
        ? [snapshotSource(snapshot)]
        : [draft, snapshotSource(snapshot)],
    encode: enabled,
    schemaVersionOf: readerSchemaVersion,
  };
}

/** What a reader needs from the app and the request. */
export type ReaderDeps = {
  runtime: ReaderRuntime;
  isEnabled: () => Promise<boolean>;
  getHeaders: () => Promise<{ get(name: string): string | null }>;
  getCookies: () => Promise<{
    get(name: string): { name: string; value: string } | undefined;
  }>;
  /**
   * A proposal's saved Source; see `ValDraft.snapshot`. Possibly still being
   * read: see {@link snapshotForReaders}.
   */
  snapshot?: Snapshot | Promise<Snapshot | undefined>;
  /**
   * How `.external()` records are read: through the app's adapters, with a
   * draft on top for an editor. Absent where no reader of them was set up.
   */
  external?: ExternalReaders;
  /** A page read with a token Val Build signed: see {@link requestToken}. */
  token?: DraftToken;
};

/** The external readers, or why there are none, in the app's terms. */
function externalOf(deps: Pick<ReaderDeps, "external">): ExternalReaders {
  if (deps.external === undefined) {
    throw new Error(
      "This reader cannot read external records: it was built without the `external` option.",
    );
  }
  return deps.external;
}

/** `fetchVal`, with what it read: see `readsOfFetchVal`. */
function fetchValWithReads(deps: ReaderDeps) {
  return async <T extends Resolvable>(
    selector: T,
    opts?: { entries?: boolean },
  ): Promise<Ready<ResolvedVal<T>>> => {
    const viewed = viewedExternalModule(selector);
    if (viewed !== null) {
      // The whole record, through the adapter: every entry, every render.
      // `fetchValKeys` and `fetchValEntries` read a page at a time.
      const read = await externalReaders(() => externalOf(deps)).all(viewed);
      return {
        value: read.value,
        reads: [{ path: read.path, from: "external", version: null }],
      };
    }
    const { enabled, draft } = await draftForRequest({
      runtime: deps.runtime,
      isEnabled: deps.isEnabled,
      getCookies: deps.getCookies,
      modules: { getHeaders: deps.getHeaders },
      token: deps.token,
      where: WHERE,
    });
    const env = requestEnv(enabled, draft, await deps.snapshot);
    return awaitResolved((settled) =>
      resolveVal(selector, env, { settled, ...opts }),
    );
  };
}

export const initFetchValStega = (deps: ReaderDeps) =>
  fetchValFrom(fetchValWithReads(deps));

/** A proposal's saved Source, by module: see `ValProposal` in `@valbuild/server`. */
type Snapshot = Record<ModuleFilePath, Json>;

/**
 * What the readers render over the bundle: a proposal's saves over the
 * content version the site serves (`layeredSnapshot` in @valbuild/server),
 * either alone, or nothing.
 *
 * A promise because a saved `.jsonValues()` entry takes the compiler to place
 * (`readerSnapshot`), which is loaded only then: a snapshot without one is
 * ready at once, and no snapshot at all is `undefined`.
 */
export async function snapshotForReaders(
  http:
    | Pick<
        ValHttpMode,
        "proposal" | "contentVersion" | "projectSource" | "moduleDependencies"
      >
    | undefined,
): Promise<Snapshot | undefined> {
  const source = layeredSnapshot(
    // Not a module staged after the build serving the address -- its own
    // file, or a file it imports: its Source fits code these readers have
    // not got. See `proposalAsBuilt`.
    http?.proposal !== undefined
      ? proposalAsBuilt(http.proposal, servingBuildOf(http))
      : undefined,
    http?.contentVersion,
  );
  return source !== undefined
    ? readerSnapshot(source, http?.projectSource)
    : undefined;
}

/**
 * Where an isolate says which content version it applied, for the platform
 * serving it to read back after a render (valbuild/home: the loader answers it
 * as a header). A Val that predates content versions never sets it, which is
 * how the platform tells that an app cannot be served a version its build does
 * not bundle -- an unknown option is otherwise ignored, silently.
 */
export const CONTENT_APPLIED_GLOBAL = "__VAL_CONTENT_APPLIED";

/**
 * Name the content version this isolate renders, when it renders one -- at a
 * proposal's address too, where it is under the proposal's saves.
 */
export function markContentApplied(
  http: Pick<ValHttpMode, "proposal" | "contentVersion"> | undefined,
): void {
  if (http?.contentVersion === undefined) {
    return;
  }
  Reflect.set(globalThis, CONTENT_APPLIED_GLOBAL, http.contentVersion.id);
}

/** The runtime behind a reader: see {@link runtimeOfReaders}. */
const runtimesOf = new WeakMap<object, ReaderRuntime>();

/**
 * The runtime a set of readers reads through, by its `fetchValStega`: what
 * the scenario world (`scenarios/`) asks the head's size of. Nothing in the
 * product asks.
 */
export function runtimeOfReaders(fetchValStega: object): ReaderRuntime | null {
  return runtimesOf.get(fetchValStega) ?? null;
}

/** What the hooks' server render reads the draft from: see `fetchValDraft`. */
const draftReadsOf = new WeakMap<
  object,
  () => Promise<Ready<ValDraft | null>>
>();

/**
 * The read behind a `fetchValDraft`, with which modules it read and the
 * version of each: what the scenario world (`scenarios/`) records beside the
 * page it renders. Nothing in the product asks.
 */
export function readsOfFetchValDraft(
  fetchValDraft: object,
): (() => Promise<Ready<ValDraft | null>>) | null {
  return draftReadsOf.get(fetchValDraft) ?? null;
}

/**
 * The draft a page in this request should start from, or `null` for none.
 *
 * `null` -- and no read at all -- unless draft mode is on: a visitor pays one
 * cookie lookup. Otherwise the runtime's head, which every `fetchVal` reads,
 * cut down to the modules the draft changes, with the version of each. See
 * `ValDraft`. The read is `readDraftChanges` in
 * `@valbuild/server`, which `@valbuild/next/rsc`'s `fetchValDraft` is too;
 * this adds a proposal's snapshot, which Next has not.
 *
 * Exists because the hooks render on the server too, and had no draft there:
 * a draft page was rendered as the published site and only then replaced, in
 * the browser, by what the editor holds -- old text first on every load.
 */
export const initFetchValDraft = (
  deps: Omit<ReaderDeps, "getHeaders"> & {
    /** Whether this serves a proposal's address; see `ValDraft.atProposal`. */
    atProposal?: boolean;
  },
) => {
  const withReads = async (): Promise<Ready<ValDraft | null>> => {
    const snapshot = await deps.snapshot;
    const proposal: Pick<ValDraft, "atProposal"> =
      deps.atProposal === true ? { atProposal: true } : {};
    const changes = await readDraftChanges(deps);
    if (changes === null) {
      // At a proposal's address the page needs the snapshot whatever draft
      // mode says, so a reviewer who is not editing sees the proposal too.
      // So does a content version, which is the live site's content.
      return {
        value:
          snapshot !== undefined
            ? { sources: {}, snapshot, draftMode: false, ...proposal }
            : null,
        reads: [],
      };
    }
    return {
      value: {
        sources: changes.sources,
        versions: changes.versions,
        ...(snapshot !== undefined ? { snapshot } : {}),
        ...proposal,
      },
      reads: changes.reads,
    };
  };
  const fetchValDraft = async (): Promise<ValDraft | null> =>
    (await withReads()).value;
  draftReadsOf.set(fetchValDraft, withReads);
  return fetchValDraft;
};

const initFetchValRouteStega = (deps: ReaderDeps) => {
  const fetchVal = fetchValWithReads(deps);
  const fetchValKey = initFetchValKeyStega(deps);
  return async <T extends ResolvableModule>(
    selector: T,
    params:
      | Promise<Record<string, string | string[]>>
      | Record<string, string | string[]>
      | unknown,
  ): Promise<RouteValueOf<T>> => {
    const resolvedParams = await Promise.resolve(params);
    // A view is a pointer: everything below reads a path, a schema and a source
    // off this, and a pointer has none of them. See `resolveViewedModule`.
    const valModule = Internal.resolveViewedModule<SourceObject>(selector);
    const path = valModule && Internal.getValPath(valModule);
    const schema = valModule && Internal.getSchema(valModule);
    // `.jsonValues()` router: map params → the entry key and load ONLY that
    // entry, instead of the whole record.
    if (isJsonValuesRecordSchema(schema)) {
      const url = getValRouteUrlFromVal(
        resolvedParams,
        "fetchValRoute",
        path,
        schema,
        valModule && Internal.getSource(valModule),
      );
      if (!url) {
        return null as RouteValueOf<T>;
      }
      const content = await fetchValKey(valModule, url);
      return (content === undefined ? null : content) as RouteValueOf<T>;
    }
    const val = valModule && (await fetchVal(valModule)).value;
    return initValRouteFromVal(
      resolvedParams,
      "fetchValRoute",
      path,
      schema,
      val,
    );
  };
};

/**
 * Resolves ONE `.jsonValues()` entry by key, loading only that entry instead of
 * the whole record — the runtime-scaling counterpart to the eager `fetchVal`.
 *
 * Production (Val disabled): the entry's lazy import from the bundle (one
 * dynamic import, no server round-trip), unless a proposal's snapshot has it.
 *
 * Draft mode: the entry from the runtime's head, with the pending patches the
 * draft holds for it, so uncommitted Studio edits show up; an entry the draft
 * deleted is not there. An entry of a record no patch touched is the bundle's
 * (or the snapshot's).
 */
export const initFetchValKeyStega = (deps: Omit<ReaderDeps, "getHeaders">) => {
  /**
   * One entry by key: of a `.jsonValues()` record from the bundle (or a
   * draft), or of an external record from its store (with a draft on top).
   * `undefined` when there is no such entry.
   */
  function fetchValKey<T extends RecordModule>(
    selector: T,
    key: string,
  ): Promise<JsonEntryContentOf<T> | undefined>;
  /*
   * A widened implementation signature rather than assertions in the body,
   * as `resolveViewedModule` does: a check on a generic `T` narrows nothing
   * in its other branch, so the two kinds of module are told apart here, on
   * the union, and the overload above says what each gives back.
   */
  async function fetchValKey(
    selector: RecordModule,
    key: string,
  ): Promise<unknown> {
    const at = recordIn(selector);
    return at.external !== null
      ? externalReaders(() => externalOf(deps)).one(at.external, key)
      : fetchJsonValuesKey(at.repository, key);
  }

  const fetchJsonValuesKey = async (
    selector: ResolvableModule,
    key: string,
  ) => {
    const { enabled, draft } = await draftForRequest({
      runtime: deps.runtime,
      isEnabled: deps.isEnabled,
      getCookies: deps.getCookies,
      token: deps.token,
    });
    const env = requestEnv(enabled, draft, await deps.snapshot);
    return (
      await awaitResolved((settled) =>
        resolveValEntry(selector, key, env, { settled }),
      )
    ).value;
  };
  return fetchValKey;
};

const initFetchValRouteUrl = (deps: ReaderDeps) => {
  const fetchVal = fetchValWithReads(deps);
  return async <T extends ResolvableModule>(
    selector: T,
    params?:
      | Promise<Record<string, string | string[]>>
      | Record<string, string | string[]>
      | unknown,
  ): Promise<string | null> => {
    const resolvedParams =
      params === undefined ? undefined : await Promise.resolve(params);
    // A view is a pointer: everything below reads a path, a schema and a source
    // off this, and a pointer has none of them. See `resolveViewedModule`.
    const valModule = Internal.resolveViewedModule<SourceObject>(selector);
    // The url is made of the params and the module's path: a `.jsonValues()`
    // router's entries are not imported for it.
    const val =
      valModule && (await fetchVal(valModule, { entries: false })).value;
    return getValRouteUrlFromVal(
      resolvedParams,
      "fetchValRouteUrl",
      valModule && Internal.getValPath(valModule),
      valModule && Internal.getSchema(valModule),
      val,
    );
  };
};

const valApiEndpoints = "/api/val";

/**
 * The request's headers, as the readers above want them.
 *
 * TanStack resolves the current request out of async local storage, so there
 * is nothing to pass in — and nothing to read outside a request, which is what
 * the throw is: the callers catch it and fall back to published content.
 */
async function requestHeaders(): Promise<{
  get(name: string): string | null;
}> {
  const { getRequestHeaders } = await import("@tanstack/react-start/server");
  const headers = getRequestHeaders();
  return {
    get(name: string) {
      return headers.get(name) ?? null;
    },
  };
}

/**
 * A page read with a token Val Build signed for this site: admin.val.build's
 * `view_draft_page`, which reads a page with its drafts for an agent. The
 * token is checked by the runtime (`authorizeToken` in `@valbuild/server`),
 * for the site's root as this request sees it.
 *
 * Accepted, the answer is `private, no-store`, so no cache in front of the
 * site keeps a draft page and hands it to a visitor. Once the draft is read it
 * says so (`x-val-draft: shown`), which is how Val Build tells a page with the
 * drafts from a published one; when reading it failed and the page fell back
 * to published content, `x-val-draft: failed`.
 */
export const requestToken: DraftToken = {
  async read() {
    const { getRequestHeaders, getRequestUrl } =
      await import("@tanstack/react-start/server");
    let authorization: string | null;
    try {
      authorization = getRequestHeaders().get("authorization");
    } catch {
      // Outside a request (a loader re-run in the browser): no token, and
      // nothing wrong.
      return null;
    }
    const token = readBearerToken(authorization);
    if (token === null) return null;
    return { token, audience: `${getRequestUrl().origin}/` };
  },
  async accepted() {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("cache-control", "private, no-store");
  },
  async shown(read) {
    const { getResponseHeader, setResponseHeader } =
      await import("@tanstack/react-start/server");
    // A page makes many reads, and one that failed is what it says: with one
    // part published content, the page does not show the draft.
    if (read && getResponseHeader("x-val-draft") === "failed") return;
    setResponseHeader("x-val-draft", read ? "shown" : "failed");
  },
};

/**
 * Val's content readers for the server side of a TanStack Start app.
 *
 * Use them where the server runs: a route `loader` during SSR, a
 * `createServerFn`, or a server route handler. In the browser — a client
 * navigation re-running a loader, say — there is no request to read draft
 * state from, so they resolve the published content, which is the same answer
 * the visitor would get.
 *
 * @example
 * // src/val/server.ts
 * import { initValContent } from "@valbuild/tanstack/server";
 * import { config } from "../val.config";
 * import valModules from "../val.modules";
 *
 * export const {
 *   fetchValStega: fetchVal,
 *   fetchValRouteStega: fetchValRoute,
 * } = initValContent(config, valModules);
 *
 * `external` is required when `val.modules.ts` registers a `.external(label, access)`
 * module, and has to bind every such label: see `ExternalOptionFor`. A project
 * with none is asked for nothing. Pass the SAME value `initValServer` got.
 */
export function initValContent<Modules extends ValModules>(
  config: ValConfig & ExternalOptionFor<Modules>,
  valModules: Modules,
  opts?: {
    /**
     * How preview mode is stored for a browser.
     *
     * Defaults to Val's own cookie. Pass the SAME object `initValServer` got:
     * the API turns preview on and these readers are what has to notice.
     */
    draftMode?: ValDraftMode;
    /**
     * The project's source, for a host that holds it rather than having it on
     * a disk. Pass the SAME record `initValServer` got.
     *
     * These readers have a Val server of their own -- they resolve content by
     * asking it, not by calling the API over HTTP -- so the mode question is
     * put to them separately, and answering it only for `initValServer` left
     * the readers inferring `fs` mode. On a host with no filesystem that is
     * a reader looking for a working tree that is not there.
     */
    sourceFiles?: Record<string, string>;
    /**
     * Where pending patches live, with {@link sourceFiles}. Pass the SAME
     * store `initValServer` got.
     *
     * Two stores are two sets of pending edits: the API would write a patch
     * into one and a draft render would read the other and show none of it.
     * Left out, this reader gets its own, which is correct for published
     * content and empty for drafts.
     */
    patchStore?: ValPatchStore;
    /**
     * Serve memory mode without authenticating. Pass the SAME value
     * `initValServer` got.
     *
     * This reader's server checks a session like the API's does, so a host
     * that authenticates outside Val -- and therefore sends no Val session
     * cookie -- gets 401 from its own reader and silently falls back to
     * PUBLISHED content. A draft render that shows the live site is the
     * hardest kind of wrong to notice.
     */
    unsafelyAllowUnauthenticated?: boolean;
    /**
     * Put these readers in `http` mode. Pass the SAME object `initValServer`
     * got.
     *
     * Separate for the same reason {@link sourceFiles} is: these readers have
     * a Val server of their own, so the mode question is put to them
     * independently. Answering it only for `initValServer` leaves them
     * inferring -- and on a host that hands Val its credentials in code rather
     * than through the environment, there is nothing to infer FROM, since
     * `process.env.VAL_API_KEY` is undefined in a bundle built separately from
     * its dependencies.
     *
     * `git`, where the project has a repository, is what makes this more than
     * bookkeeping: it decides which commit the `.val.ts` mirror is produced
     * against, so these readers and the API have to be given the same one or a
     * publish patches a different version of the file than the site is
     * running. A project with no repository passes no `git` at all, and there
     * is nothing here that can then disagree.
     */
    http?: ValHttpMode;
  },
): {
  fetchValStega: ReturnType<typeof initFetchValStega>;
  fetchValKeyStega: ReturnType<typeof initFetchValKeyStega>;
  /** A page of a record's keys, with a draft on top. */
  fetchValKeys: RecordReaderFunctions["fetchValKeys"];
  /** Entries of a record, by key, with a draft on top. */
  fetchValEntries: RecordReaderFunctions["fetchValEntries"];
  /** How many entries a record has, with a draft counted. */
  fetchValCount: RecordReaderFunctions["fetchValCount"];
  fetchValRouteStega: ReturnType<typeof initFetchValRouteStega>;
  fetchValRouteUrl: ReturnType<typeof initFetchValRouteUrl>;
  /**
   * The draft for `<ValProvider draft>`, or `null`. Call it from a server
   * function in the site layout's loader -- see `ValDraft`.
   */
  fetchValDraft: ReturnType<typeof initFetchValDraft>;
  /**
   * EXPERIMENTAL. Who is signed in to Val in this request, or `null`: their
   * id (the author of their changes), email, name, roles and permissions.
   */
  getValEditor: () => Promise<ValEditor | null>;
  /**
   * EXPERIMENTAL. {@link getValEditor}, or an error (`ValEditorError`) when
   * nobody is signed in, or the person has none of the roles or permissions
   * asked for. Call it FIRST in every server function an editor component
   * calls: a server function is a public address, and this is what keeps a
   * visitor from spending the service's key.
   *
   * @example
   * const searchProducts = createServerFn()
   *   .validator((query: string) => query)
   *   .handler(async ({ data }) => {
   *     await requireValEditor();
   *     return shop.search(data);
   *   });
   */
  requireValEditor: (requirement?: ValEditorRequirement) => Promise<ValEditor>;
} {
  const coreVersion = Internal.VERSION.core;
  if (!coreVersion) {
    throw new Error("Could not get @valbuild/core package version");
  }
  const tanstackVersion = VERSION;
  if (!tanstackVersion) {
    throw new Error("Could not get @valbuild/tanstack package version");
  }
  const snapshot = snapshotForReaders(opts?.http);
  // Read once per process and awaited by every read; a failure is each
  // read's to report, not an unhandled rejection at startup.
  snapshot.catch(() => {});
  markContentApplied(opts?.http);
  const draftMode = opts?.draftMode ?? valDraftMode();
  const isEnabled = () => draftMode.isEnabled();

  // One runtime per process for these modules: `initValServer`'s server is
  // built on the same one when it is given the same options, so a save
  // through the API moves what these read. Built by the first draft read and
  // not before: building it evaluates the data layer, which a visitor's page
  // never needs. Kept once it is made -- the runtime, never the promise of it:
  // these readers outlive the request that made them, and on workerd a promise
  // made in a request that has ended fails every request that awaits it.
  // Built once (`keptOnce`), and one that fails is made again by the next read.
  const runtime: ReaderRuntime = keptOnce(() =>
    createValRuntime(
      valModules,
      valApiEndpoints,
      {
        versions: {
          // `next` is the field name in the wire contract; see initValServer.
          next: tanstackVersion,
          core: coreVersion,
          framework: "tanstack",
        },
        ...config,
        // Present only when the host supplied them: `sourceFiles` is what
        // selects memory mode, so a key set to `undefined` would be a different
        // thing from an absent one.
        ...(opts?.sourceFiles !== undefined
          ? { sourceFiles: opts.sourceFiles }
          : {}),
        ...(opts?.patchStore !== undefined
          ? { patchStore: opts.patchStore }
          : {}),
        ...(opts?.unsafelyAllowUnauthenticated !== undefined
          ? { unsafelyAllowUnauthenticated: opts.unsafelyAllowUnauthenticated }
          : {}),
        ...(opts?.http !== undefined ? opts.http : {}),
      },
      config,
    ),
  );
  const deps: ReaderDeps = {
    runtime,
    isEnabled,
    getHeaders: requestHeaders,
    getCookies: requestCookies,
    snapshot,
    // Built from the config alone: a visitor's read of an external record
    // never starts the runtime above.
    external: createExternalReaders(
      externalReadContext({
        registry: externalRegistryOf(
          typeof config === "object" && config !== null && "external" in config
            ? config.external
            : undefined,
        ),
        runtime,
        isEnabled,
        getCookies: requestCookies,
        token: requestToken,
      }),
    ),
    token: requestToken,
  };
  const fetchRecord = fetchValWithReads(deps);
  const fetchEntry = initFetchValKeyStega(deps);
  const records = recordReaders(() => externalOf(deps), {
    record: async (module) =>
      (await fetchRecord(module, { entries: false })).value,
    entry: (module, key) => fetchEntry(module, key),
  });
  // For `useVal` of an external record while a page renders on the server.
  provideServerExternalFetch({
    page: (path, cursor) => externalOf(deps).page(path, cursor),
    keys: (path, keys) => externalOf(deps).byKey(path, keys),
  });
  const fetchValStega = initFetchValStega(deps);
  runtimesOf.set(fetchValStega, runtime);
  const getValEditor = async () => {
    const session = (await requestCookies()).get(VAL_SESSION_COOKIE)?.value;
    return (await runtime()).editorOf(session);
  };
  return {
    fetchValStega,
    fetchValKeyStega: initFetchValKeyStega(deps),
    fetchValKeys: records.fetchValKeys,
    fetchValEntries: records.fetchValEntries,
    fetchValCount: records.fetchValCount,
    fetchValRouteStega: initFetchValRouteStega(deps),
    fetchValRouteUrl: initFetchValRouteUrl(deps),
    fetchValDraft: initFetchValDraft({
      ...deps,
      atProposal: opts?.http?.proposal !== undefined,
    }),
    getValEditor,
    requireValEditor: async (requirement) =>
      checkValEditor(await getValEditor(), requirement),
  };
}
