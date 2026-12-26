import { initVal } from "@valbuild/core";
import { defineExternal, type ExternalKeyPage } from "@valbuild/server";
import { createWorld, moduleFilePathOf, type World } from "./world/createWorld";

// See `smoke.scenario.test.ts` and the README for these two.
jest.mock(
  "@tanstack/react-start/server",
  () => jest.requireActual("./world/tanstackStart"),
  { virtual: true },
);
jest.mock("../../packages/ui/spa/validation/schemaValidationBridge", () =>
  jest.requireActual("./world/noWorkerBridge"),
);

/**
 * External records: entries in the app's own store, behind an adapter,
 * read and edited through Val's real server and the Studio's real client.
 * See "External records" in architecture/content-versions.md.
 *
 * Each `describe` below is one of the bugs reproduced against the first
 * implementation (valbuild/val#612), written so it fails on that code.
 */

const { s, c, config } = initVal({});

const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
const frozenVal = c.define(
  "/content/frozen.val.ts",
  s
    .record(s.object({ title: s.string() }))
    .readonly()
    .external("frozen", "public"),
  c.external(),
);

type Post = { title: string };

/**
 * An app's store, in memory: keyset paging over sorted keys, counting the
 * calls made of it. `empty` makes the listing answer empty pages with a live
 * cursor before each real one, as a filtered scan over a sparse table does.
 */
function memoryStore(
  initial: Record<string, Post>,
  options: {
    pageSize?: number;
    empty?: boolean;
    count?: boolean;
    search?: boolean;
  } = {},
) {
  const rows = new Map(Object.entries(initial));
  const calls = { keys: 0, get: 0, count: 0 };
  const listing = (cursor: string | null, limit: number): ExternalKeyPage => {
    const sorted = [...rows.keys()].sort();
    if (options.empty && cursor !== null && !cursor.startsWith("gap:")) {
      return { keys: [], cursor: `gap:${cursor}` };
    }
    const from = cursor?.startsWith("gap:") ? cursor.slice(4) : cursor;
    const rest = sorted.filter((key) => from === null || key > from);
    const keys = rest.slice(0, Math.min(limit, options.pageSize ?? limit));
    return {
      keys,
      cursor: keys.length < rest.length ? keys[keys.length - 1] : null,
    };
  };
  const adapter = {
    keys: async ({
      cursor,
      limit,
    }: {
      cursor: string | null;
      limit: number;
    }) => {
      calls.keys++;
      return listing(cursor, limit);
    },
    get: async (keys: string[]) => {
      calls.get++;
      // A plain object holding the rows found, as an adapter written over a
      // `WHERE key IN (...)` returns one: it leaves an absent key out (the
      // binding answers `null` for it), and it inherits `valueOf`,
      // `constructor` and `toString`.
      const out: Record<string, Post> = {};
      for (const key of keys) {
        const row = rows.get(key);
        if (row !== undefined) out[key] = row;
      }
      return out;
    },
    put: async (entries: Record<string, Post>) => {
      for (const [key, value] of Object.entries(entries)) rows.set(key, value);
    },
    delete: async (keys: string[]) => {
      for (const key of keys) rows.delete(key);
    },
    ...(options.search
      ? {
          // Offset-paged, over PUBLISHED rows: the store cannot see a draft.
          search: async ({
            text,
            cursor,
            limit,
          }: {
            text: string;
            cursor: string | null;
            limit: number;
          }) => {
            const matching = [...rows.entries()]
              .filter(([, row]) =>
                row.title.toLowerCase().includes(text.toLowerCase()),
              )
              .map(([key, value]) => ({ key, value }))
              .sort((a, b) => a.key.localeCompare(b.key));
            const offset = cursor === null ? 0 : Number(cursor);
            const hits = matching.slice(offset, offset + limit);
            return {
              hits,
              cursor:
                offset + hits.length < matching.length
                  ? String(offset + hits.length)
                  : null,
            };
          },
        }
      : {}),
    ...(options.count
      ? {
          count: async () => {
            calls.count++;
            return rows.size;
          },
        }
      : {}),
  };
  return { rows, calls, adapter };
}

function registry(posts: ReturnType<typeof memoryStore>) {
  const frozen = memoryStore({ a: { title: "A" } });
  const { entry, modules } = defineExternal();
  return modules({
    posts: entry(postsVal, posts.adapter),
    frozen: entry(frozenVal, {
      keys: frozen.adapter.keys,
      get: frozen.adapter.get,
    }),
  });
}

describe.each(["memory", "fs"] as const)("external records (%s)", (server) => {
  let world: World | undefined;
  afterEach(async () => {
    await world?.dispose();
    world = undefined;
  });

  async function start(store: ReturnType<typeof memoryStore>) {
    world = await createWorld({
      config,
      modules: [postsVal, frozenVal],
      server,
      external: registry(store),
    });
    return world;
  }

  describe("1: keys named like Object.prototype members", () => {
    test("are absent from the store's answer unless the store has them", async () => {
      const w = await start(memoryStore({ a: { title: "A" } }));
      const res = await w.externalStore.entries(postsVal, [
        "valueOf",
        "constructor",
        "toString",
        "a",
      ]);
      expect(res).toEqual({
        status: 200,
        json: {
          path: "/content/posts.val.ts",
          entries: [
            { key: "valueOf", content: null },
            { key: "constructor", content: null },
            { key: "toString", content: null },
            { key: "a", content: { title: "A" } },
          ],
        },
      });
    });

    test("and are entries like any other once written", async () => {
      const w = await start(memoryStore({ a: { title: "A" } }));
      const studio = await w.studio("editor");
      await studio.write(postsVal, [
        { op: "add", path: ["valueOf"], value: { title: "V" } },
      ]);
      await w.settle();
      const draft = await w.externalDraft(postsVal);
      expect(draft.keys).toEqual(["valueOf", "a"]);
      expect(draft.entries).toEqual({
        valueOf: { title: "V" },
        a: { title: "A" },
      });
    });
  });

  describe("2: .readonly() is enforced", () => {
    test("an edit to a read-only external record is refused when it is made", async () => {
      const w = await start(memoryStore({}));
      const studio = await w.studio("editor");
      const before = await w.manifest();
      await studio
        .write(frozenVal, [
          { op: "replace", path: ["a", "title"], value: "changed" },
        ])
        .catch(() => undefined);
      await w.settle();
      const after = await w.manifest();
      expect(after.modules[moduleFilePathOf(frozenVal)]?.chain).toBe(
        before.modules[moduleFilePathOf(frozenVal)]?.chain,
      );
      expect(before.modules[moduleFilePathOf(frozenVal)]).toBeDefined();
    });
  });

  describe("3: the count agrees with the keys while drafts are pending", () => {
    test("an add and a remove", async () => {
      const w = await start(
        memoryStore({
          a: { title: "A" },
          b: { title: "B" },
          c: { title: "C" },
        }),
      );
      const studio = await w.studio("editor");
      await studio.write(postsVal, [
        { op: "add", path: ["d"], value: { title: "D" } },
      ]);
      await studio.write(postsVal, [{ op: "remove", path: ["a"] }]);
      await w.settle();
      const draft = await w.externalDraft(postsVal, { pageSize: 2 });
      expect(draft.keys).toEqual(["d", "b", "c"]);
      expect(draft.count).toEqual({
        status: "counted",
        count: draft.keys.length,
        exact: true,
      });
    });

    test("a whole-entry replace of an existing entry is not an add", async () => {
      const w = await start(
        memoryStore({
          a: { title: "A" },
          b: { title: "B" },
          c: { title: "C" },
        }),
      );
      const studio = await w.studio("editor");
      await studio.write(postsVal, [
        { op: "replace", path: ["b"], value: { title: "B!" } },
      ]);
      await w.settle();
      const draft = await w.externalDraft(postsVal);
      expect(draft.keys).toEqual(["a", "b", "c"]);
      expect(draft.count).toMatchObject({ count: 3 });
      expect(draft.entries).toMatchObject({ b: { title: "B!" } });
    });
  });

  describe("4: listing does not recount", () => {
    test("paging 5,000 keys asks the store for each page once, and counts once", async () => {
      const rows: Record<string, Post> = {};
      for (let i = 0; i < 5000; i++) {
        rows[`k${String(i).padStart(4, "0")}`] = { title: `${i}` };
      }
      const store = memoryStore(rows);
      const w = await start(store);
      let cursor: string | null = null;
      let pages = 0;
      let listed = 0;
      do {
        const res = await w.externalStore.keys(postsVal, {
          cursor,
          limit: 100,
        });
        const json = res.json as { keys: string[]; cursor: string | null };
        listed += json.keys.length;
        cursor = json.cursor;
        pages++;
      } while (cursor !== null);
      expect(listed).toBe(5000);
      expect(store.calls.keys).toBe(pages);

      // The count is its own request, derived by paging (no `count` on the
      // adapter), and kept: the second costs the store nothing.
      const first = await w.externalStore.count(postsVal);
      expect(first.json).toMatchObject({
        count: { status: "counted", count: 5000, exact: true },
      });
      const afterFirst = store.calls.keys;
      await w.externalStore.count(postsVal);
      expect(store.calls.keys).toBe(afterFirst);
    });
  });

  describe("5: an empty page with a live cursor does not end the listing", () => {
    test("every key is listed", async () => {
      const store = memoryStore(
        { a: { title: "A" }, b: { title: "B" }, c: { title: "C" } },
        { pageSize: 1, empty: true },
      );
      const w = await start(store);
      const draft = await w.externalDraft(postsVal, { pageSize: 1 });
      expect(draft.keys).toEqual(["a", "b", "c"]);
    });
  });

  describe("6: delegated search lists a draft hit once", () => {
    test("however many pages there are", async () => {
      const w = await start(
        memoryStore(
          {
            a: { title: "hello a" },
            b: { title: "hello b" },
            c: { title: "hello c" },
            d: { title: "goodbye" },
          },
          { search: true },
        ),
      );
      const studio = await w.studio("editor");
      // A new entry that matches, and an edit that makes `b` stop matching:
      // the store sees neither.
      await studio.write(postsVal, [
        { op: "add", path: ["x"], value: { title: "hello x" } },
      ]);
      await studio.write(postsVal, [
        { op: "replace", path: ["b", "title"], value: "bye b" },
      ]);
      await w.settle();
      expect(
        await w.externalDraftSearch(postsVal, "hello", { pageSize: 1 }),
      ).toEqual({
        keys: ["x", "a", "c"],
        partial: false,
      });
    });
  });

  describe("a page reads it", () => {
    const abc = () =>
      memoryStore({
        a: { title: "A" },
        b: { title: "B" },
        c: { title: "C" },
      });

    /** Every page of keys, one at a time, through `fetchValKeys`. */
    const allKeys = async (
      val: Parameters<Parameters<ReturnType<World["page"]>["reads"]>[1]>[0],
    ) => {
      const keys: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { keys: string[]; cursor: string | null } =
          await val.fetchValKeys(postsVal, { cursor, limit: 1 });
        keys.push(...page.keys);
        cursor = page.cursor;
      } while (cursor !== null);
      return keys;
    };

    async function editAll(w: World) {
      const studio = await w.studio("editor");
      await studio.write(postsVal, [
        { op: "replace", path: ["a", "title"], value: "A!" },
      ]);
      await studio.write(postsVal, [
        { op: "add", path: ["d"], value: { title: "D" } },
      ]);
      await studio.write(postsVal, [{ op: "remove", path: ["b"] }]);
      await w.settle();
    }

    test("a visitor reads the store as it is, whatever is pending", async () => {
      const w = await start(abc());
      const page = w.page("/", { draftMode: false });
      page.reads("all", async (val) => val.fetchVal(postsVal));
      page.reads("keys", allKeys);
      page.reads("count", async (val) => val.fetchValCount(postsVal));
      await editAll(w);
      await w.observe();
      expect(w.frames.last("all")).toEqual({
        a: { title: "A" },
        b: { title: "B" },
        c: { title: "C" },
      });
      expect(w.frames.last("keys")).toEqual(["a", "b", "c"]);
      expect(w.frames.last("count")).toEqual({ count: 3, exact: true });
    });

    test("an editor in draft mode reads the store with the draft on top", async () => {
      const w = await start(abc());
      const page = w.page("/", { draftMode: true });
      page.reads("all", async (val) => {
        const all = await val.fetchVal(postsVal);
        return { keys: Object.keys(all), all };
      });
      page.reads("keys", allKeys);
      page.reads("entries", async (val) =>
        val.fetchValEntries(postsVal, ["a", "b", "d", "zzz"]),
      );
      page.reads("key", async (val) => val.fetchValKey(postsVal, "a"));
      page.reads("count", async (val) => val.fetchValCount(postsVal));
      await editAll(w);
      await w.observe();
      expect(w.frames.last("all")).toEqual({
        keys: ["d", "a", "c"],
        all: { d: { title: "D" }, a: { title: "A!" }, c: { title: "C" } },
      });
      expect(w.frames.last("keys")).toEqual(["d", "a", "c"]);
      expect(w.frames.last("entries")).toEqual({
        a: { title: "A!" },
        d: { title: "D" },
      });
      expect(w.frames.last("key")).toEqual({ title: "A!" });
      expect(w.frames.last("count")).toEqual({ count: 3, exact: true });
    });
  });
});
