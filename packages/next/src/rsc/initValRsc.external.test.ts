import { initVal, modules } from "@valbuild/core";
import { raw } from "@valbuild/react/stega";
import { InMemoryPatchStore, defineExternal } from "@valbuild/server";
import { cookies, draftMode, headers } from "next/headers";
import { initValRsc } from "./initValRsc";

/** The request, as Next's own functions answer for it: the edge we fake. */
const request = { draft: false };
jest.mock("next/headers", () => ({
  draftMode: async () => ({ isEnabled: request.draft }),
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({
    get: (name: string) => ({ name, value: "session" }),
  }),
}));

/**
 * External records through `initValRsc`, as a Next app sets it up: the
 * adapters in the config, Next's `draftMode`, `headers` and `cookies` stood in
 * for. The draft on top of the store, and the merge, are driven end to end in
 * `scenarios/src/external.scenario.test.ts` through the same shared readers
 * (`externalReaders` in `@valbuild/react/internal`).
 */
const { s, c, config } = initVal();
const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
/** The same posts, in the code: what a page reads does not say which. */
const codePostsVal = c.define(
  "/content/codePosts.val.ts",
  s.record(s.object({ title: s.string() })),
  { a: { title: "A" }, b: { title: "B" }, c: { title: "C" } },
);
const pageVal = c.define(
  "/content/page.val.ts",
  s.object({ posts: s.view(codePostsVal), stored: s.view(postsVal) }),
  {
    posts: { view: "/content/codePosts.val.ts" },
    stored: { view: "/content/posts.val.ts" },
  },
);
const valModules = modules(config, [
  { def: async () => ({ default: postsVal }) },
  { def: async () => ({ default: codePostsVal }) },
  { def: async () => ({ default: pageVal }) },
]);

const rows = new Map([
  ["a", { title: "A" }],
  ["b", { title: "B" }],
  ["c", { title: "C" }],
]);
const { entry, modules: collect } = defineExternal();
const external = collect([
  entry(postsVal, {
    keys: async ({ cursor, limit }) => {
      const all = [...rows.keys()].filter(
        (key) => cursor === null || key > cursor,
      );
      const keys = all.slice(0, limit);
      return {
        keys,
        cursor: keys.length < all.length ? keys[keys.length - 1] : null,
      };
    },
    get: async (keys) => {
      const out: Record<string, { title: string }> = {};
      for (const key of keys) {
        const row = rows.get(key);
        if (row !== undefined) out[key] = row;
      }
      return out;
    },
    put: async () => {},
    delete: async () => {},
    count: async () => rows.size,
  }),
]);

/**
 * A memory-mode server, so the draft reads need no working tree: options
 * initValRsc spreads into its runtime, beside the app's config.
 */
const appConfig = {
  ...config,
  external,
  sourceFiles: {},
  patchStore: new InMemoryPatchStore(),
  unsafelyAllowUnauthenticated: true,
};

function readers(draft: boolean) {
  request.draft = draft;
  return initValRsc(appConfig, valModules, { draftMode, headers, cookies });
}

const titles = (record: Record<string, { title: string }>) =>
  Object.fromEntries(
    Object.entries(record).map(([key, post]) => [key, raw(post.title)]),
  );

test("fetchVal reads the whole store, untagged for a visitor", async () => {
  const all = await readers(false).fetchValStega(postsVal);
  expect(titles(all)).toEqual({ a: "A", b: "B", c: "C" });
  expect(all.a.title).toBe("A");
});

test("what fetchVal gives can be passed to a Client Component", async () => {
  // React refuses an object of any other kind.
  expect(
    Object.getPrototypeOf(await readers(false).fetchValStega(postsVal)),
  ).toBe(Object.prototype);
});

test("a view of a store's record is read as the record", async () => {
  const read = readers(false);
  const { stored } = await read.fetchValStega(pageVal);
  expect(titles(await read.fetchValStega(stored))).toEqual({
    a: "A",
    b: "B",
    c: "C",
  });
  expect(await read.fetchValKeyStega(stored, "b")).toEqual({ title: "B" });
  expect((await read.fetchValKeys(stored, { limit: 2 })).keys).toEqual([
    "a",
    "b",
  ]);
  expect((await read.fetchValEntries(stored, ["c"])).get("c")).toEqual({
    title: "C",
  });
  expect(await read.fetchValCount(stored)).toEqual({ count: 3, exact: true });
});

test("in draft mode the entries carry edit tags", async () => {
  const all = await readers(true).fetchValStega(postsVal);
  expect(titles(all)).toEqual({ a: "A", b: "B", c: "C" });
  expect(all.a.title).not.toBe("A");
});

test("fetchValKeys pages, fetchValEntries and fetchValKey read by key, fetchValCount counts", async () => {
  const read = readers(false);
  expect(await read.fetchValKeys(postsVal, { limit: 2 })).toEqual({
    keys: ["a", "b"],
    cursor: "b",
  });
  expect(await read.fetchValKeys(postsVal, { cursor: "b", limit: 2 })).toEqual({
    keys: ["c"],
    cursor: null,
  });
  const entries = await read.fetchValEntries(postsVal, ["c", "zzz", "a"]);
  expect([...entries.keys()]).toEqual(["c", "a"]);
  expect((await read.fetchValKeyStega(postsVal, "b"))?.title).toBe("B");
  expect(await read.fetchValKeyStega(postsVal, "zzz")).toBeUndefined();
  expect(await read.fetchValCount(postsVal)).toEqual({
    count: 3,
    exact: true,
  });
});

test("a record in the code is read by page the same way, itself or through a view", async () => {
  const read = readers(false);
  const page = await read.fetchValStega(pageVal);
  for (const module of [codePostsVal, page.posts]) {
    const first = await read.fetchValKeys(module, { limit: 2 });
    expect(first.keys).toEqual(["a", "b"]);
    const second = await read.fetchValKeys(module, { cursor: first.cursor });
    expect(second).toEqual({ keys: ["c"], cursor: null });
    const entries = await read.fetchValEntries(module, ["c", "zzz", "a"]);
    expect([...entries.keys()]).toEqual(["c", "a"]);
    // Typed as the record's entries are.
    const title: string | undefined = entries.get("c")?.title;
    expect(title).toBe("C");
    expect(await read.fetchValCount(module)).toEqual({
      count: 3,
      exact: true,
    });
  }
});
