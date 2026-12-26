/** @jest-environment node */
import { initVal, modules, type PatchId } from "@valbuild/core";
import { randomUUID } from "crypto";
import {
  EXTERNAL_READ_PATH,
  externalModulePath,
} from "@valbuild/react/internal";
import { InMemoryPatchStore } from "@valbuild/server";
import { createValRuntime, defineExternal } from "@valbuild/server/internal";
import { encodeJwt } from "../../../server/src/jwt";
import { initValContent } from "./initValContent";
import { initValServer } from "./initValServer";

/**
 * `GET /api/val/external-content`, which a page's hooks read in the browser,
 * through the app's own API handler. It is PUBLIC, so what is tested is who
 * gets what: a visitor the store, as the adapter answers a read with no
 * author; an editor their draft on top, only with a session Val accepts.
 */

/** The request the framework is serving: the edge we stand in for. */
const request: { cookies: Record<string, string>; draftMode: boolean } = {
  cookies: {},
  draftMode: false,
};
jest.mock(
  "@tanstack/react-start/server",
  () => ({ getCookie: (name: string) => request.cookies[name] }),
  { virtual: true },
);

const SECRET = "a-secret";
const { s, c, config } = initVal();
const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
/** Bound to the same store as the posts, and not for a browser to read. */
const secretVal = c.define(
  "/content/secret.val.ts",
  s.record(s.object({ title: s.string() })).external("secret", "server-only"),
  c.external(),
);
const oneVal = c.define(
  "/content/one.val.ts",
  s.record(s.object({ title: s.string() })).external("one", "server-only"),
  c.external(),
);
const plainVal = c.define(
  "/content/plain.val.ts",
  s.record(s.object({ title: s.string() })),
  { secret: { title: "not external" } },
);
const PATH = externalModulePath(postsVal);
const valModules = modules(config, [
  { def: async () => ({ default: postsVal }) },
  { def: async () => ({ default: secretVal }) },
  { def: async () => ({ default: plainVal }) },
]);

/** 250 rows, and one only an editor is shown. */
function app() {
  const keys = Array.from(
    { length: 250 },
    (_, i) => `k${String(i).padStart(3, "0")}`,
  );
  const authors: (string | undefined)[] = [];
  const limits: number[] = [];
  let down = false;
  const { entry, modules: collect } = defineExternal();
  const external = collect([
    entry(secretVal, {
      keys: async (_args, { author }) => {
        authors.push(author?.id);
        return { keys: ["s"], cursor: null };
      },
      get: async (_keys, { author }) => {
        authors.push(author?.id);
        return { s: { title: "server-only words" } };
      },
      put: async () => {},
      delete: async () => {},
    }),
    entry(postsVal, {
      keys: async ({ cursor, limit }, { author }) => {
        if (down) throw new Error("password=hunter2 refused");
        authors.push(author?.id);
        limits.push(limit);
        const all = (author ? ["a-unlisted", ...keys] : keys).filter(
          (key) => cursor === null || key > cursor,
        );
        const page = all.slice(0, limit);
        return {
          keys: page,
          cursor: page.length < all.length ? page[page.length - 1] : null,
        };
      },
      get: async (asked, { author }) => {
        authors.push(author?.id);
        const out: Record<string, { title: string }> = {};
        for (const key of asked) {
          if (keys.includes(key) || (author && key === "a-unlisted")) {
            out[key] = { title: key };
          }
        }
        return out;
      },
      put: async () => {},
      delete: async () => {},
    }),
  ]);
  const patchStore = new InMemoryPatchStore();
  const options = { sourceFiles: {}, patchStore, external };
  const { valApiHandler } = initValServer(
    valModules,
    { ...config, external },
    {
      sourceFiles: options.sourceFiles,
      patchStore,
      draftMode: {
        isEnabled: async () => request.draftMode,
        enable: async () => {},
        disable: async () => {},
      },
    },
  );
  return {
    authors,
    limits,
    fail: () => (down = true),
    /** A pending edit, written as the API writes one. */
    edit: async () => {
      const { ops } = await createValRuntime(
        valModules,
        "/api/val",
        { ...config, ...options },
        config,
      );
      await ops.createPatch(
        PATH,
        [{ op: "replace", path: ["k000", "title"], value: "draft" }],
        randomUUID() as PatchId,
        { type: "head", headBaseSha: await ops.getBaseSha() },
        null,
        null,
      );
    },
    get: async (query: [string, string][]) => {
      const res = await valApiHandler(
        new Request(
          `http://localhost${EXTERNAL_READ_PATH}?${new URLSearchParams(query)}`,
        ),
      );
      return {
        status: res.status,
        headers: res.headers,
        json: await res.json(),
      };
    },
  };
}

const session = () =>
  encodeJwt(
    {
      sub: "editor-1",
      exp: Math.floor(Date.now() / 1000) + 3600,
      token: "t",
      org: "o",
      project: "p",
    },
    SECRET,
  );

beforeEach(() => {
  process.env.VAL_SECRET = SECRET;
  request.cookies = {};
  request.draftMode = false;
});
afterEach(() => {
  delete process.env.VAL_SECRET;
});

test("a visitor's read reaches the adapter with no author, and is a bounded page", async () => {
  const { get, authors, limits } = app();
  const first = await get([["path", PATH]]);
  expect(first.status).toBe(200);
  expect(first.json.entries).toHaveLength(100);
  expect(first.json.entries[0]).toEqual(["k000", { title: "k000" }]);
  expect(first.json.cursor).toBe("k099");
  expect(first.headers.get("cache-control")).toBe("private, no-store");
  const unlisted = await get([
    ["path", PATH],
    ["key", "a-unlisted"],
    ["key", "k001"],
  ]);
  expect(unlisted.json.entries).toEqual([["k001", { title: "k001" }]]);
  expect(new Set(authors)).toEqual(new Set([undefined]));
  expect(Math.max(...limits)).toBeLessThanOrEqual(100);
});

test("more keys than one request may name are refused", async () => {
  const { get, authors } = app();
  const res = await get([
    ["path", PATH],
    ...Array.from({ length: 101 }, (_, i): [string, string] => [
      "key",
      `k${i}`,
    ]),
  ]);
  expect(res.status).toBe(400);
  expect(authors).toEqual([]);
});

test("an editor in draft mode with a session reads their draft, as themselves", async () => {
  const { get, edit, authors } = app();
  await edit();
  request.draftMode = true;
  request.cookies = { val_session: session() };
  const res = await get([
    ["path", PATH],
    ["key", "k000"],
    ["key", "a-unlisted"],
  ]);
  expect(res.json.entries).toEqual([
    ["k000", { title: "draft" }],
    ["a-unlisted", { title: "a-unlisted" }],
  ]);
  expect(new Set(authors)).toEqual(new Set(["editor-1"]));
});

test.each([
  ["no session", {}],
  ["a session signed with another secret", "forged"],
])("draft mode with %s reads the published store", async (_, cookie) => {
  const { get, edit, authors } = app();
  await edit();
  request.draftMode = true;
  if (cookie === "forged") {
    request.cookies = { val_session: encodeJwt({ sub: "x" }, "another") };
  }
  const res = await get([
    ["path", PATH],
    ["key", "k000"],
    ["key", "a-unlisted"],
  ]);
  expect(res.json.entries).toEqual([["k000", { title: "k000" }]]);
  expect(new Set(authors)).toEqual(new Set([undefined]));
});

test("a session without draft mode reads the published store", async () => {
  const { get, edit } = app();
  await edit();
  request.cookies = { val_session: session() };
  const res = await get([
    ["path", PATH],
    ["key", "k000"],
  ]);
  expect(res.json.entries).toEqual([["k000", { title: "k000" }]]);
});

test("a module that is not external is not readable here", async () => {
  const { get } = app();
  const res = await get([["path", "/content/plain.val.ts"]]);
  expect(res.status).toBe(404);
  expect((await get([])).status).toBe(400);
});

test.each([["a visitor"], ["an editor in draft mode"]])(
  "a server-only record is as good as not there, for %s",
  async (who) => {
    const { get, authors } = app();
    if (who !== "a visitor") {
      request.draftMode = true;
      request.cookies = { val_session: session() };
    }
    const path = externalModulePath(secretVal);
    const plain = await get([["path", "/content/plain.val.ts"]]);
    for (const query of [[], [["key", "s"]]] as [string, string][][]) {
      const res = await get([["path", path], ...query]);
      expect(res.status).toBe(404);
      // Word for word what a module that is not external gets.
      expect(res.json.message.replace(path, "")).toBe(
        plain.json.message.replace("/content/plain.val.ts", ""),
      );
    }
    expect(authors).toEqual([]);
  },
);

test("a visitor is not told the store's own words when it fails", async () => {
  const { get, fail } = app();
  fail();
  const res = await get([["path", PATH]]);
  expect(res.status).toBe(502);
  expect(res.json).toEqual({
    message: "This content could not be loaded right now.",
    retryable: false,
  });
});

test("the server's readers read a view of a store's record as the record", async () => {
  const pageVal = c.define(
    "/content/page.val.ts",
    s.object({ posts: s.view(oneVal) }),
    { posts: { view: "/content/one.val.ts" } },
  );
  const { entry, modules: collect } = defineExternal();
  const external = collect([
    entry(oneVal, {
      keys: async () => ({ keys: ["a"], cursor: null }),
      get: async () => ({ a: { title: "A" } }),
      put: async () => {},
      delete: async () => {},
    }),
  ]);
  const read = initValContent(
    { ...config, external },
    modules(config, [
      { def: async () => ({ default: oneVal }) },
      { def: async () => ({ default: pageVal }) },
    ]),
  );
  const { posts } = await read.fetchValStega(pageVal);
  expect(await read.fetchValStega(posts)).toEqual({ a: { title: "A" } });
  expect(await read.fetchValKeyStega(posts, "a")).toEqual({ title: "A" });
  expect(await read.fetchValCount(posts)).toEqual({ count: 1, exact: true });
});
