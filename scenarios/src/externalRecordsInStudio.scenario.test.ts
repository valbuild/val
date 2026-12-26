import { initVal, type SourcePath } from "@valbuild/core";
import { defineExternal, err } from "@valbuild/server";
import {
  createWorld,
  moduleFilePathOf,
  type Studio,
  type World,
} from "./world/createWorld";
import type { ExternalRows } from "../../packages/ui/spa/stores/ExternalRecords";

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
 * An external record as the Studio lists, searches and names its entries
 * (`ExternalRecords`): the store's answers through the real endpoints, with the
 * Studio's own edits on top. The same edits through the server's readers are
 * in `external.scenario.test.ts`.
 */
const { s, c, config } = initVal({});
const postsVal = c.define(
  "/content/posts.val.ts",
  s
    .record(
      s
        .object({ title: s.string().minLength(3) })
        .preview(({ val }) => ({ title: val.title.toUpperCase() })),
    )
    .external("posts", "server-only"),
  c.external(),
);
const POSTS = moduleFilePathOf(postsVal);

describe("an external record whose entries are still in the file", () => {
  test("is said to be, entry by entry", async () => {
    const inlineVal = c.define(
      "/content/inline.val.ts",
      s.record(s.object({ title: s.string() })).external("inline", "public"),
      // Compiles, on purpose: `.external()` was just added to it.
      { hello: { title: "Hello" } },
    );
    const { entry, modules } = defineExternal();
    const world = await createWorld({
      config,
      modules: [inlineVal],
      server: "memory",
      external: modules([
        entry(inlineVal, {
          keys: async () => ({ keys: [], cursor: null }),
          get: async () => ({}),
          put: async () => {},
          delete: async () => {},
        }),
      ]),
    });
    try {
      const { validationStore } = (await world.studio("editor")).system;
      await validationStore.validate(moduleFilePathOf(inlineVal));
      const errors = validationStore.surfacedErrors();
      expect(Object.keys(errors)).toEqual([
        `${moduleFilePathOf(inlineVal)}?p="hello"`,
      ]);
      expect(JSON.stringify(errors)).toContain("c.external()");
    } finally {
      await world.dispose();
    }
  });
});

describe("an external record in the Studio", () => {
  let world: World | undefined;
  afterEach(async () => {
    await world?.dispose();
    world = undefined;
  });

  async function start(search: "delegated" | "declined" | "absent") {
    const rows = new Map(
      Array.from({ length: 120 }, (_, i): [string, { title: string }] => {
        const n = String(i).padStart(3, "0");
        return [`k${n}`, { title: `post ${n}` }];
      }),
    );
    let down = false;
    const { entry, modules } = defineExternal({ retry: false });
    const page = (keys: string[], cursor: string | null, limit: number) => {
      const rest = keys.filter((key) => cursor === null || key > cursor);
      const found = rest.slice(0, limit);
      return {
        keys: found,
        cursor: found.length < rest.length ? found[found.length - 1] : null,
      };
    };
    world = await createWorld({
      config,
      modules: [postsVal],
      server: "memory",
      external: modules([
        entry(postsVal, {
          keys: async ({ cursor, limit }) =>
            down
              ? err({ message: "reset", retryable: true })
              : page([...rows.keys()], cursor, limit),
          get: async (keys) => {
            const found: Record<string, { title: string }> = {};
            for (const key of keys) {
              // Found by its key, and never listed.
              const row =
                key === "unlisted" ? { title: "unlisted" } : rows.get(key);
              if (row !== undefined) found[key] = row;
            }
            return found;
          },
          put: async () => {},
          delete: async () => {},
          ...(search === "absent"
            ? {}
            : {
                search:
                  search === "declined"
                    ? false
                    : async ({ text, cursor, limit }) => {
                        const found = page(
                          [...rows]
                            .filter(([, row]) => row.title.includes(text))
                            .map(([key]) => key),
                          cursor,
                          limit,
                        );
                        return {
                          hits: found.keys.map((key) => ({ key })),
                          cursor: found.cursor,
                        };
                      },
              }),
        }),
      ]),
    });
    const studio = await world.studio("editor");
    const records = studio.system.externalRecords;
    if (records === null) throw new Error("the Studio has no external records");
    return {
      world,
      studio,
      records,
      goDown: () => (down = true),
      edit: async () => {
        await studio.write(postsVal, [
          { op: "add", path: ["new"], value: { title: "post 11 drafted" } },
        ]);
        await studio.write(postsVal, [{ op: "remove", path: ["k001"] }]);
        await studio.write(postsVal, [
          { op: "replace", path: ["k110", "title"], value: "renamed" },
        ]);
      },
    };
  }

  const titles = (page: ExternalRows) => page.rows.map((r) => r.preview?.title);

  /** Every page, as "Load more" reads them. */
  async function all(
    read: (cursor: string | null) => Promise<ExternalRows | null>,
  ) {
    const pages: ExternalRows[] = [];
    let cursor: string | null = null;
    do {
      const page = await read(cursor);
      if (page === null) throw new Error("no page");
      pages.push(page);
      cursor = page.cursor;
    } while (cursor !== null);
    return pages;
  }
  function success<T>(
    answer: { status: "success"; value: T } | { status: "error" },
  ): T {
    if (answer.status !== "success") throw new Error("the store failed");
    return answer.value;
  }

  test("is listed a page at a time, by what its entries are called", async () => {
    const { records } = await start("absent");
    const pages = await all(async (at) =>
      success(await records.list(POSTS, at)),
    );
    expect(pages.map((page) => page.rows.length)).toEqual([50, 50, 20]);
    expect(titles(pages[0])[0]).toBe("POST 000");
  });

  test("with the edits on top: new first, removed gone, changed as changed", async () => {
    const { records, edit } = await start("absent");
    await edit();
    const pages = await all(async (at) =>
      success(await records.list(POSTS, at)),
    );
    const rows = pages.flatMap((page) => page.rows);
    expect(rows).toHaveLength(120);
    expect(rows[0]).toMatchObject({
      key: "new",
      preview: { title: "POST 11 DRAFTED" },
    });
    expect(rows.map((row) => row.key)).not.toContain("k001");
    expect(rows.find((row) => row.key === "k110")?.preview?.title).toBe(
      "RENAMED",
    );
  });

  test("a search is the store's, and finds the edits too", async () => {
    const { records, edit } = await start("delegated");
    await edit();
    const found = success(await records.search(POSTS, "post 11", null));
    // Not k110: its draft no longer matches.
    expect(found?.rows.map((row) => row.key)).toEqual([
      "new",
      ...Array.from({ length: 9 }, (_, i) => `k11${i + 1}`),
    ]);
  });

  test.each(["declined", "absent"] as const)(
    "a store with search %s says so rather than finding nothing",
    async (search) => {
      const { records } = await start(search);
      expect(success(await records.search(POSTS, "post", null))).toBeNull();
    },
  );

  test("an entry is found by its key though the store never lists it", async () => {
    const { records } = await start("absent");
    expect(success(await records.row(POSTS, "unlisted"))).toMatchObject({
      preview: { title: "UNLISTED" },
    });
    expect(success(await records.row(POSTS, "nowhere"))).toBeNull();
  });

  test("a store that is down is an error that can be tried again", async () => {
    const { records, goDown } = await start("absent");
    goDown();
    expect(await records.list(POSTS, null)).toEqual({
      status: "error",
      message: "The store for it did not answer.",
      retryable: true,
    });
  });

  /** A field's read: what it shows, waiting for the store when it has to. */
  const read = async (studio: Studio, path: string) => {
    const answer = await studio.system.sourceStore.get(
      `${POSTS}?p=${path}` as SourcePath,
      null,
    );
    return answer.status === "resolved-head" ? answer.data : answer.status;
  };

  test("an entry is opened by its address, listed or not, and edited", async () => {
    const { world, studio } = await start("absent");
    const path = '"k070"."title"';
    expect(
      studio.system.sourceStore.peek(`${POSTS}?p=${path}` as SourcePath),
    ).toMatchObject({ status: "entry-missing" });
    expect(await read(studio, path)).toBe("post 070");
    await studio.edit(postsVal, ["k070", "title"], "Changed");
    await world.settle();
    expect(await read(studio, path)).toBe("Changed");
    // And it is the server's draft too.
    expect((await world.externalDraft(postsVal)).entries).toMatchObject({
      k070: { title: "Changed" },
    });
  });

  test("many long keys are asked for in urls that arrive", async () => {
    const { world, records } = await start("absent");
    const keys = Array.from(
      { length: 90 },
      (_, i) => `/blog/2026/${i}/a-title-as-long-as-titles-are`,
    );
    expect((await records.ask(POSTS, keys)).status).toBe("answered");
    const asked = world.network.log.filter((exchange) =>
      exchange.path.startsWith("/api/val/external/entries"),
    );
    expect(asked.length).toBeGreaterThan(1);
    for (const { path } of asked) expect(path.length).toBeLessThan(2000);
  });

  test("an entry nobody has is absent, and not waited for", async () => {
    const { studio } = await start("absent");
    expect(await read(studio, '"nowhere"."title"')).toBe("absent");
    expect(
      studio.system.sourceStore.peek(
        `${POSTS}?p="nowhere"."title"` as SourcePath,
      ),
    ).toMatchObject({ status: "absent" });
  });

  test("an edited entry is checked against the item schema, and only it", async () => {
    const { world, studio } = await start("absent");
    await studio.edit(postsVal, ["k070", "title"], "no");
    await world.settle();
    await studio.system.validationStore.validate(POSTS);
    expect(Object.keys(studio.system.validationStore.surfacedErrors())).toEqual(
      [`${POSTS}?p="k070"."title"`],
    );
    await studio.edit(postsVal, ["k070", "title"], "fine now");
    await world.settle();
    await studio.system.validationStore.validate(POSTS);
    expect(studio.system.validationStore.surfacedErrors()).toEqual({});
  });

  test("a renamed entry keeps its content, and its old key is gone", async () => {
    const { world, studio } = await start("absent");
    await studio.write(postsVal, [
      { op: "move", from: ["k070"], path: ["renamed"] },
    ]);
    await world.settle();
    expect(await read(studio, '"renamed"."title"')).toBe("post 070");
    expect(await read(studio, '"k070"."title"')).toBe("absent");
  });
});
