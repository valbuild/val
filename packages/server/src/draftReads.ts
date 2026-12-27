import { Internal, type Json, type ModuleFilePath } from "@valbuild/core";
import {
  VAL_SESSION_COOKIE,
  type ContentSource,
  type EntryRead,
  type ModuleRead,
  type ModuleVersion,
} from "@valbuild/shared/internal";
import type { Draft, HeadChain } from "./head";
import type { ValRuntime } from "./valRuntime";

/*
 * The draft a server-side reader reads (`fetchVal` and friends, in
 * `@valbuild/next/rsc` and `@valbuild/tanstack/server`): the HEAD of this
 * process's runtime (`valRuntime`, `ValHead`), read directly with the
 * request's session. One copy, for both frameworks.
 *
 * Before phase 6 of `docs/plans/one-content-model.md` each framework built a
 * private Val server and asked it `PUT /sources/~` -- the whole tree,
 * previewed and validated -- once per request, then `/patches` and `/json`
 * for the entries a draft edits, and `/json` again per key read. Now a read
 * asks the head "has the chain moved?" (`seq`) and is answered from modules
 * made once per version: an unpatched module is the reader's own bundle, and
 * nothing is read for it at all.
 */

type Cookies = {
  get(name: string): { name: string; value: string } | undefined;
};
type Headers = { get(name: string): string | null };

/**
 * The runtime a reader reads the draft through, asked for when a read first
 * needs it (`createValRuntime`). A function rather than a promise, so that
 * building the readers does not build the runtime: the runtime is the data
 * layer, and a visitor -- draft mode off -- never needs it. A caller that
 * already has one passes `() => runtime`; it is asked at most once a read.
 *
 * The frameworks' getter keeps the runtime once it is made (`settledOnce`),
 * never the promise of it: the readers are made once per process, and a
 * promise made in one request and awaited in another is what workerd fails a
 * request for (see `SettledCache` in `@valbuild/shared/internal`).
 */
export type ReaderRuntime = () => Promise<ValRuntime>;

/**
 * A page read with a token Val Build signed for this site, rather than with
 * an editor's session: admin.val.build's `view_draft_page`, which reads a
 * page for an agent so it can check an edit it made. The runtime checks the
 * token (`ValRuntime.authorizeToken`): Val Build's signature, this project,
 * the site's root as its audience, and `val:read`. Such a request reads the
 * draft as an editor's does, draft mode or not.
 *
 * A framework passes one where it can say so in the response (TanStack);
 * without one, a bearer token is ignored, as it always was.
 */
export type DraftToken = {
  /**
   * The request's bearer token, and the audience it has to be for: the site's
   * root, `<origin>/`. `null` when the request has none, which costs a visitor
   * one header lookup and never builds the runtime.
   */
  read: () => Promise<{ token: string; audience: string } | null>;
  /**
   * The token was accepted and this request reads the draft: the framework
   * keeps the response out of shared caches (`private, no-store`). Called at
   * most once a read, as soon as the token is accepted, so it holds even when
   * reading the draft then fails.
   */
  accepted: () => void | Promise<void>;
  /**
   * Whether the draft was in fact read: `true` once it was, `false` when
   * reading it failed and the page falls back to published content. The
   * framework says which in the response (`x-val-draft: shown`, or `failed`),
   * which is how Val Build tells a page with the drafts from a published one.
   * Never `true` after `false`, and each at most once a read.
   */
  shown: (read: boolean) => void | Promise<void>;
};

/**
 * {@link DraftToken.shown} for one read, held to its rule: `true` at most
 * once, `false` at most once, and never `true` once `false` was said.
 */
function draftReport(token: DraftToken): (read: boolean) => Promise<void> {
  let said: boolean | null = null;
  return async (read) => {
    if (said === false || said === read) return;
    said = read;
    await token.shown(read);
  };
}

/**
 * Whether this request reads the draft, and the runtime to read it through:
 * an editor's session in draft mode, or a token Val Build signed
 * ({@link DraftToken}). `null` builds no runtime unless there was something
 * to check.
 */
export async function draftAccess(opts: {
  runtime: ReaderRuntime;
  enabled: boolean;
  session: () => Promise<string | undefined>;
  token?: DraftToken;
}): Promise<{ runtime: ValRuntime; via: "token" | "session" } | null> {
  // The token first: a request that carries one is answered as a token's
  // (cache headers, `x-val-draft`) whatever its cookies say, and a request
  // without one pays a header lookup.
  const token = await opts.token?.read();
  if (token !== undefined && token !== null) {
    const runtime = await opts.runtime();
    if (await runtime.authorizeToken(token.token, token.audience)) {
      await opts.token?.accepted();
      return { runtime, via: "token" };
    }
  }
  if (opts.enabled) {
    // Possibly absent: a local `fs` server answers without one. The runtime
    // decides, as the API does.
    const session = await opts.session();
    const runtime = await opts.runtime();
    if (runtime.authorize(session)) return { runtime, via: "session" };
  }
  return null;
}

/** One module {@link readDraftChanges} read: what a reader's `reads` record. */
export type DraftModuleRead = {
  path: ModuleFilePath;
  from: "server-draft";
  version: ModuleVersion | null;
};

const SERVER_DRAFT = "server-draft";
const PASS: ModuleRead & EntryRead = { status: "pass" };

/**
 * The modules the editor's draft CHANGES, for this request: what
 * `fetchValDraft` hands to `<ValProvider draft>`, in `@valbuild/tanstack/server`
 * and `@valbuild/next/rsc` alike -- this is the whole of the read, and the
 * frameworks add only where draft mode and the cookies come from (and, in
 * TanStack, a proposal's snapshot).
 *
 * `null` -- and no read at all -- unless draft mode is on or the request
 * carries a token Val Build signed ({@link DraftToken}): a visitor pays one
 * cookie lookup and one header lookup. Otherwise the head's modules a patch touches or a publish
 * wrote and the host has not rebuilt since, with the `.jsonValues()` entries
 * the draft changes in place of their markers, and the version of each (so
 * the page compares versions with what the Studio relays, not content).
 *
 * Also `null` when the session is not one the server accepts, and when the
 * draft could not be read at all (logged): published content, as before this
 * existed -- a draft page that renders the site is a degraded preview, one
 * that fails to render is an outage.
 */
export async function readDraftChanges(opts: {
  runtime: ReaderRuntime;
  isEnabled: () => Promise<boolean>;
  getCookies: () => Promise<Cookies>;
  token?: DraftToken;
}): Promise<{
  sources: Record<ModuleFilePath, Json>;
  versions: Record<ModuleFilePath, ModuleVersion>;
  reads: DraftModuleRead[];
} | null> {
  let report: ((read: boolean) => Promise<void>) | null = null;
  const failed = async (what: unknown) => {
    Internal.log.error("could not read the draft", what);
    await report?.(false);
    return null;
  };
  try {
    const access = await draftAccess({
      runtime: opts.runtime,
      enabled: await opts.isEnabled(),
      session: async () =>
        (await opts.getCookies()).get(VAL_SESSION_COOKIE)?.value,
      token: opts.token,
    });
    if (access === null) {
      return null;
    }
    const { runtime } = access;
    if (access.via === "token" && opts.token !== undefined) {
      report = draftReport(opts.token);
    }
    // One chain for the whole answer: asked "has it moved?" once.
    const synced = await runtime.ops.head.sync();
    if ("error" in synced) {
      return failed(synced.error.message);
    }
    const chain = synced.ok;
    const changed = await runtime.ops.head.changed(chain);
    if ("error" in changed) {
      return failed(changed.error.message);
    }
    const sources: Record<ModuleFilePath, Json> = {};
    const versions: Record<ModuleFilePath, ModuleVersion> = {};
    const reads: DraftModuleRead[] = [];
    for (const path of changed.ok) {
      const draft = await runtime.ops.head.draft(path, chain);
      if ("error" in draft) {
        return failed(draft.error.message);
      }
      // Left out when its entries cannot all be read: the published render
      // that existed before the draft did is worse than this, and never
      // wrong for long.
      if (draft.ok?.kind !== "draft" || draft.ok.entriesFailed) continue;
      sources[path] = draft.ok.source;
      versions[path] = draft.ok.version;
      reads.push({ path, from: SERVER_DRAFT, version: draft.ok.version });
    }
    await report?.(true);
    return { sources, versions, reads };
  } catch (err) {
    return failed(err);
  }
}

/** A request's runtime, and the one chain it reads at. */
type Pinned = { runtime: ValRuntime; chain: HeadChain };

/** One thing this source has started to read, or has read. */
type Loading<T> =
  | { done: false; ready: Promise<void> }
  | { done: true; value: T };

/**
 * The draft, as a source: this process's head, for this request's session.
 * Created per request. A module whose newest version is the bundle's own
 * passes, so the reader's bundle answers it and nothing is read; any other is
 * the head's (with the `.jsonValues()` entries the draft changes filled in).
 * An entry is the head's, resolved once per version.
 *
 * Every error is a `pass`, logged: a draft that cannot be read is the
 * published content, which a page can render.
 *
 * The request reads ONE chain: the head is asked "has the chain moved?" once,
 * at the first read, and every module and entry after it is read at that
 * chain. In http mode that question is a request to the content service, and
 * a page reads tens of modules and entries; and a page is one answer, never
 * half of one chain and half of the next.
 *
 * `modules: false` (the single-entry readers): every module passes.
 */
export function serverDraftSource(opts: {
  runtime: ReaderRuntime;
  session: string | undefined;
  /**
   * The request was let in another way already (a token Val Build signed:
   * {@link DraftToken}), so the session is not asked.
   */
  verified?: boolean;
  /**
   * With `verified`: told whether the draft was read
   * ({@link DraftToken.shown}), `true` once the chain is read and `false` on
   * any read that falls back to published content.
   */
  report?: (read: boolean) => Promise<void>;
  modules: boolean;
}): ContentSource {
  const failed = async (what: string, err: unknown) => {
    Internal.log.error(what, err);
    await opts.report?.(false);
  };
  const drafts = new Map<ModuleFilePath, Loading<Draft | null>>();
  const entries = new Map<string, Loading<EntryRead>>();
  /**
   * The runtime and the chain this request reads, once this session may read
   * the draft (asked once per request); `null` when it may not, or the
   * chain could not be read, which reads as published content.
   */
  let allowed: Promise<Pinned | null> | null = null;
  const runtime = (): Promise<Pinned | null> => {
    allowed ??= opts.runtime().then(
      async (runtime) => {
        if (opts.verified !== true && !runtime.authorize(opts.session)) {
          return null;
        }
        const synced = await runtime.ops.head.sync();
        if ("error" in synced) {
          await failed("could not read the draft", synced.error);
          return null;
        }
        await opts.report?.(true);
        return { runtime, chain: synced.ok };
      },
      async (err: unknown) => {
        await failed("could not start Val's runtime", err);
        return null;
      },
    );
    return allowed;
  };

  return {
    name: SERVER_DRAFT,
    module(path) {
      if (!opts.modules) return PASS;
      let state = drafts.get(path);
      if (state === undefined) {
        const ready = runtime()
          .then((pinned) =>
            pinned === null
              ? null
              : pinned.runtime.ops.head.draft(path, pinned.chain),
          )
          .then(
            async (read) => {
              if (read !== null && "error" in read) {
                await failed("could not read the draft", read.error);
              }
              drafts.set(path, {
                done: true,
                value: read === null || "error" in read ? null : read.ok,
              });
            },
            async (err: unknown) => {
              drafts.set(path, { done: true, value: null });
              await failed("could not read the draft", err);
            },
          );
        state = { done: false, ready };
        drafts.set(path, state);
      }
      if (!state.done) return { status: "pending", ready: state.ready };
      const draft = state.value;
      if (draft === null || draft.kind === "bundle") return PASS;
      return {
        status: "ready",
        source: draft.source,
        from: SERVER_DRAFT,
        version: draft.version,
      };
    },
    entry(path, key) {
      const id = `${path}\u0000${key}`;
      let state = entries.get(id);
      if (state === undefined) {
        const ready = runtime()
          .then((pinned) =>
            pinned === null ? PASS : readEntry(pinned, path, key, failed),
          )
          .then(
            (read) => {
              entries.set(id, { done: true, value: read });
            },
            async (err: unknown) => {
              entries.set(id, { done: true, value: PASS });
              await failed("could not load draft JSON entry: ", err);
            },
          );
        state = { done: false, ready };
        entries.set(id, state);
      }
      return state.done
        ? state.value
        : { status: "pending", ready: state.ready };
    },
  };
}

/**
 * ONE `.jsonValues()` entry's DRAFT content, from the head. `gone` is
 * authoritative -- the draft has no such entry, removed by a pending patch or
 * never there -- and is not a reason to fall back to the published entry;
 * `pass` means the bundle's entry is the draft's (the record is the bundle's
 * own), or it could not be read.
 */
async function readEntry(
  { runtime, chain }: Pinned,
  path: ModuleFilePath,
  key: string,
  failed: (what: string, err: unknown) => Promise<void>,
): Promise<EntryRead> {
  const draft = await runtime.ops.head.draft(path, chain);
  if ("error" in draft) {
    await failed("could not load draft JSON entry: ", draft.error);
    return PASS;
  }
  if (draft.ok === null) return { status: "gone", from: SERVER_DRAFT };
  if (draft.ok.kind === "bundle") return PASS;
  const read = await runtime.ops.head.entries(path, [key], chain);
  if (read.status === "not-found")
    return { status: "gone", from: SERVER_DRAFT };
  if (read.status !== "success") {
    await failed("could not load draft JSON entry: ", read.message);
    return PASS;
  }
  const entry = read.value.entries[0];
  if (entry !== undefined) {
    return {
      status: "ready",
      content: entry.content,
      from: SERVER_DRAFT,
      version: read.value.entryVersions[key] ?? null,
    };
  }
  const error = read.value.errors[0];
  if (error !== undefined) {
    await failed("could not load draft JSON entry: ", error.message);
    return PASS;
  }
  return { status: "gone", from: SERVER_DRAFT };
}

/**
 * Whether this request reads the draft, and the source to read it from.
 *
 * `enabled` is draft mode; it decides edit tags whether or not the draft can
 * be read. A request with a token Val Build signed ({@link DraftToken}) is in
 * draft mode when the token is accepted, and only then. The draft is `null`
 * when draft mode is off, or the request's cookies cannot be read (outside a
 * request: published content).
 *
 * `where` names where these readers may be called, for the errors a misuse
 * gets; without it (the single-entry readers) they stay quiet, as they were.
 */
export async function draftForRequest(opts: {
  runtime: ReaderRuntime;
  isEnabled: () => Promise<boolean>;
  getCookies: () => Promise<Cookies>;
  /**
   * For module reads (`fetchVal`). They ask for the request's host first, as
   * `fetchVal` always did, and a request without one reads no module from
   * the draft.
   */
  modules?: { getHeaders: () => Promise<Headers> };
  /** See {@link DraftToken}. */
  token?: DraftToken;
  where?: string;
}): Promise<{ enabled: boolean; draft: ContentSource | null }> {
  const fail = (what: string, err: unknown) => {
    if (opts.where !== undefined) {
      Internal.log.error(`${what} ${opts.where}`, err);
    }
  };
  let enabled = false;
  try {
    enabled = await opts.isEnabled();
  } catch (err) {
    fail(
      "could not check if Val is enabled! This might be due to an error reading draft mode.",
      err,
    );
  }
  let verified = false;
  if (opts.token !== undefined) {
    // Checked now rather than at the first read, as a session is: the
    // signature is a request to nobody once the keys are cached, and whether
    // the page shows the draft decides its edit tags. Checked in draft mode
    // too: a token is answered as a token whatever the cookies say.
    try {
      const access = await draftAccess({
        runtime: opts.runtime,
        enabled: false,
        session: async () => undefined,
        token: opts.token,
      });
      verified = access !== null;
    } catch (err) {
      fail("could not check the request's token!", err);
    }
    enabled = enabled || verified;
  }
  if (!enabled) {
    return { enabled, draft: null };
  }
  let host: string | null = null;
  if (opts.modules !== undefined) {
    try {
      const headers = await opts.modules.getHeaders();
      if (typeof headers.get !== "function") {
        throw new Error("Invalid headers");
      }
      host = getHost(headers);
    } catch (err) {
      fail("could not read headers!", err);
    }
  }
  let session: string | undefined;
  if (!verified) {
    try {
      session = (await opts.getCookies()).get(VAL_SESSION_COOKIE)?.value;
    } catch (err) {
      fail("could not read cookies!", err);
      return { enabled, draft: null };
    }
  }
  return {
    enabled,
    draft: serverDraftSource({
      runtime: opts.runtime,
      session,
      verified,
      ...(verified && opts.token !== undefined
        ? { report: draftReport(opts.token) }
        : {}),
      modules: opts.modules !== undefined && host !== null,
    }),
  };
}

function getHost(headers: Headers): string | null {
  const host = headers.get("host");
  let proto = "https";
  if (headers.get("x-forwarded-proto") === "http") {
    proto = "http";
  } else if (headers.get("referer")?.startsWith("http://")) {
    proto = "http";
  } else if (host?.startsWith("localhost")) {
    proto = "http";
  }
  return host ? `${proto}://${host}` : null;
}
