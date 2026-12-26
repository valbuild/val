import { initVal, type SourcePath } from "@valbuild/core";
import { defineExternal, err } from "@valbuild/server";
import {
  createWorld,
  moduleFilePathOf,
  type Studio,
  type World,
} from "./world/createWorld";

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
 * Publishing edits to an external record, which go to the app's own store,
 * together with content that goes to the repository. In this order: what is
 * added or changed is put in the store, the content is committed, and what is
 * removed is deleted. See `externalPublish.ts` in `@valbuild/server`.
 */
const { s, c, config } = initVal({});

const productsVal = c.define(
  "/content/products.val.ts",
  s
    .record(s.object({ title: s.string(), tags: s.array(s.string()) }))
    .external("products", "public"),
  c.external(),
);
const shopVal = c.define(
  "/content/shop.val.ts",
  s.object({ title: s.string(), featured: s.keyOf(productsVal) }),
  { title: "Shop", featured: "coffee" },
);
/** A page that has nothing to do with the products. */
const aboutVal = c.define(
  "/content/about.val.ts",
  s.object({ title: s.string() }),
  { title: "About" },
);

/** Their files: a publish rewrites the shop's, and never the products'. */
const productsText = `import { c, s } from "../val.config";

export default c.define(
  "/content/products.val.ts",
  s
    .record(s.object({ title: s.string(), tags: s.array(s.string()) }))
    .external("products", "public"),
  c.external(),
);
`;
const shopText = `import { c, s } from "../val.config";
import productsVal from "./products.val";

export default c.define(
  "/content/shop.val.ts",
  s.object({ title: s.string(), featured: s.keyOf(productsVal) }),
  { title: "Shop", featured: "coffee" },
);
`;
const aboutText = `import { c, s } from "../val.config";

export default c.define(
  "/content/about.val.ts",
  s.object({ title: s.string() }),
  { title: "About" },
);
`;
const PRODUCTS = moduleFilePathOf(productsVal);

type Product = { title: string; tags: string[] };

describe.each(["memory", "fs", "http"] as const)(
  "publishing to an external record (%s)",
  (server) => {
    let world: World | undefined;
    afterEach(async () => {
      jest.restoreAllMocks();
      await world?.dispose();
      world = undefined;
    });

    async function start(proposal?: { open: string }) {
      const rows = new Map<string, Product>([
        ["coffee", { title: "Coffee", tags: ["hot"] }],
        ["mug", { title: "Mug", tags: [] }],
      ]);
      /** What was done to the store, and to the repository, in order. */
      const log: string[] = [];
      let failing: "put" | "delete" | "everything" | null = null;
      const { entry, modules } = defineExternal({
        retry: false,
        onPublished: ({ label, keys }) => {
          log.push(`published ${label} ${keys.join()}`);
        },
      });
      world = await createWorld({
        config,
        modules: [productsVal, shopVal, aboutVal],
        server,
        ...(proposal !== undefined ? { proposal } : {}),
        sourceText: {
          [PRODUCTS]: productsText,
          [moduleFilePathOf(shopVal)]: shopText,
          [moduleFilePathOf(aboutVal)]: aboutText,
        },
        external: modules([
          entry(productsVal, {
            keys: async () => ({ keys: [...rows.keys()], cursor: null }),
            get: async (keys) => {
              if (failing === "everything") {
                return err({ message: "ECONNREFUSED", retryable: true });
              }
              const found: Record<string, Product> = {};
              for (const key of keys) {
                const row = rows.get(key);
                if (row !== undefined) found[key] = row;
              }
              return found;
            },
            put: async (entries) => {
              if (failing === "put") return err({ message: "disk full" });
              log.push(`put ${Object.keys(entries).join()}`);
              for (const [key, row] of Object.entries(entries)) {
                rows.set(key, row);
              }
            },
            delete: async (keys) => {
              if (failing === "delete") return err({ message: "locked" });
              log.push(`delete ${keys.join()}`);
              for (const key of keys) rows.delete(key);
            },
          }),
        ]),
      });
      const studio = await world.studio("editor");
      return {
        world,
        studio,
        rows,
        log,
        fail: (what: typeof failing) => (failing = what),
      };
    }

    const addTea = (studio: Studio) =>
      studio.write(productsVal, [
        { op: "add", path: ["tea"], value: { title: "Tea", tags: [] } },
      ]);
    const feature = (studio: Studio, key: string) =>
      studio.edit(shopVal, ["featured"], key);
    const remove = (studio: Studio, key: string) =>
      studio.write(productsVal, [{ op: "remove", path: [key] }]);
    /** What is still to be published, once the server has said so. */
    const pending = (studio: Studio) =>
      studio.system.patchStore
        .allRecords()
        .filter(
          ({ patchId }) =>
            !studio.system.patchStore.publishedPatchIds().has(patchId),
        )
        .map((record) => record.patchId);
    const read = async (studio: Studio, path: string) => {
      const answer = await studio.system.sourceStore.get(
        `${PRODUCTS}?p=${path}` as SourcePath,
        null,
      );
      return answer.status === "resolved-head" ? answer.data : answer.status;
    };

    test("an edit is in the store, and no longer pending, for every editor", async () => {
      const { world, studio, rows, log } = await start();
      const other = await world.studio("other");
      expect(await read(other, '"coffee"."title"')).toBe("Coffee");
      await studio.edit(productsVal, ["coffee", "title"], "Espresso");
      await world.settle();
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(rows.get("coffee")).toEqual({ title: "Espresso", tags: ["hot"] });
      expect(log).toEqual(["put coffee", "published products coffee"]);
      for (const one of [studio, other]) {
        expect(pending(one)).toEqual([]);
        expect(await read(one, '"coffee"."title"')).toBe("Espresso");
        expect(one.errors()).toEqual([]);
      }
    });

    test("an entry and the page that features it are published together", async () => {
      const { world, studio, rows } = await start();
      await addTea(studio);
      await feature(studio, "tea");
      await world.settle();
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(rows.get("tea")).toEqual({ title: "Tea", tags: [] });
      expect(pending(studio)).toEqual([]);
      const page = world.page("/", { draftMode: true });
      page.reads("shop", async (val) => (await val.fetchVal(shopVal)).featured);
      page.reads("tea", async (val) => val.fetchValKey(productsVal, "tea"));
      await world.observe();
      expect(world.frames.last("shop")).toBe("tea");
      expect(world.frames.last("tea")).toEqual({ title: "Tea", tags: [] });
    });

    test("an entry a page still features is not removed", async () => {
      const { world, studio, rows, log } = await start();
      await addTea(studio);
      const removed = await remove(studio, "coffee");
      await world.settle();
      const result = await studio.publish();
      const why = `'coffee' cannot be removed from 'products': it is used in /content/shop.val.ts?p="featured". Pick another entry there, or discard the removal.`;
      await world.settle();
      if (server === "http") {
        expect(result).toMatchObject({
          status: "failed",
          message: `${why} Nothing was published.`,
        });
        expect(log).toEqual([]);
        expect(pending(studio)).toHaveLength(2);
      } else {
        // Saved as people type: the rest goes, and the removal is kept.
        expect(result).toMatchObject({
          status: "published",
          kept: [{ patchIds: [removed], message: why }],
        });
        expect(pending(studio)).toEqual([removed]);
      }
      expect(rows.has("coffee")).toBe(true);
      // What the message says to do works.
      await studio.discard([removed]);
      await world.settle();
      expect(await studio.publish()).toMatchObject({
        status: server === "http" ? "published" : "nothing-to-publish",
      });
      expect([...rows.keys()]).toEqual(["coffee", "mug", "tea"]);
    });

    test("another editor is not told that a published entry is missing", async () => {
      const { world, studio } = await start();
      const other = await world.studio("other");
      const { validationStore } = other.system;
      const shown = async () => {
        await validationStore.validate(moduleFilePathOf(shopVal));
        return validationStore.surfacedErrors();
      };
      await addTea(studio);
      await world.settle();
      await feature(other, "tea");
      await world.settle();
      // Not in the store yet, and there all the same: it is a pending change.
      expect(await shown()).toEqual({});
      const tea = studio.system.patchStore
        .allRecords()
        .filter((record) => record.moduleFilePath === PRODUCTS)
        .map((record) => record.patchId);
      await studio.system.publish(tea, undefined, { exact: true });
      await world.settle();
      expect(await shown()).toEqual({});
    });

    test("an entry nothing features is removed, after the rest", async () => {
      const { world, studio, rows, log } = await start();
      await addTea(studio);
      await remove(studio, "mug");
      await studio.edit(shopVal, ["title"], "New shop");
      await world.settle();
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(log).toEqual([
        "put tea",
        "published products tea",
        "delete mug",
        "published products mug",
      ]);
      expect([...rows.keys()]).toEqual(["coffee", "tea"]);
      expect(pending(studio)).toEqual([]);
      expect(await read(studio, '"mug"."title"')).toBe("absent");
    });

    test("a store that fails publishes nothing, and the same publish works later", async () => {
      const { world, studio, rows, fail } = await start();
      await addTea(studio);
      await feature(studio, "tea");
      await world.settle();
      fail("put");
      expect(await studio.publish()).toMatchObject({
        status: "failed",
        message: expect.stringContaining("publish again to retry"),
      });
      await world.settle();
      expect(pending(studio)).toHaveLength(2);
      fail(null);
      expect(await studio.publish()).toMatchObject({ status: "published" });
      expect(rows.has("tea")).toBe(true);
    });

    test("a removal the store refuses stays pending, and is said", async () => {
      const { world, studio, rows, fail } = await start();
      await studio.edit(shopVal, ["title"], "New shop");
      const removed = await remove(studio, "mug");
      await world.settle();
      fail("delete");
      expect(await studio.publish()).toMatchObject({
        status: "published",
        kept: [{ patchIds: [removed] }],
      });
      await world.settle();
      expect(pending(studio)).toEqual([removed]);
      expect(rows.has("mug")).toBe(true);
      expect(studio.errors().join()).toContain("not published yet");
      fail(null);
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(rows.has("mug")).toBe(false);
      expect(pending(studio)).toEqual([]);
    });

    test("a renamed entry is there under one name or the other throughout", async () => {
      const { world, studio, rows, log } = await start();
      await studio.write(productsVal, [
        { op: "move", from: ["mug"], path: ["cup"] },
      ]);
      await studio.edit(productsVal, ["cup", "title"], "Cup");
      await world.settle();
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(log.filter((line) => !line.startsWith("published"))).toEqual([
        "put cup",
        "delete mug",
      ]);
      expect(rows.get("cup")).toEqual({ title: "Cup", tags: [] });
      expect(pending(studio)).toEqual([]);
    });

    test("a store that is down stops what needs it, and locally nothing else", async () => {
      const { world, studio, rows, fail } = await start();
      const tea = await addTea(studio);
      const renamed = await studio.edit(shopVal, ["title"], "New shop");
      await world.settle();
      fail("put");
      const result = await studio.publish();
      await world.settle();
      if (server === "http") {
        expect(result).toMatchObject({ status: "failed" });
        expect(pending(studio)).toEqual([tea, renamed]);
      } else {
        expect(result).toMatchObject({
          status: "published",
          kept: [
            {
              patchIds: [tea],
              message: expect.stringContaining("disk full"),
            },
          ],
        });
        expect(pending(studio)).toEqual([tea]);
      }
      expect(rows.has("tea")).toBe(false);
      fail(null);
      expect(await studio.publish()).toMatchObject({ status: "published" });
      expect(rows.has("tea")).toBe(true);
    });

    test("a store that is down stops no local save of a page that already used it", async () => {
      const { world, studio, rows, fail } = await start();
      // The shop features the coffee, and this save says nothing about it.
      const espresso = await studio.edit(
        productsVal,
        ["coffee", "title"],
        "Espresso",
      );
      const about = await studio.edit(aboutVal, ["title"], "About us");
      await world.settle();
      fail("everything");
      const result = await studio.publish();
      await world.settle();
      if (server === "http") {
        expect(result).toMatchObject({ status: "failed" });
        expect(pending(studio)).toEqual([espresso, about]);
      } else {
        expect(result).toMatchObject({
          status: "published",
          kept: [{ patchIds: [espresso] }],
        });
        expect(pending(studio)).toEqual([espresso]);
      }
      expect(rows.get("coffee")?.title).toBe("Coffee");
    });

    test("a page counts the entries again after a publish", async () => {
      const { world, studio } = await start();
      const page = world.page("/", { draftMode: false });
      page.reads("count", async (val) => val.fetchValCount(productsVal));
      await world.observe();
      expect(world.frames.last("count")).toMatchObject({ count: 2 });
      await addTea(studio);
      await world.settle();
      await studio.publish();
      await world.observe();
      expect(world.frames.last("count")).toMatchObject({ count: 3 });
    });

    if (server !== "http") return;

    /** The content service refuses the next commit. */
    function failNextCommit() {
      const real = global.fetch;
      let failed = false;
      jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
        const url = String(input instanceof Request ? input.url : input);
        if (!failed && init?.method === "POST" && url.endsWith("/commit")) {
          failed = true;
          return new Response(JSON.stringify({ message: "no disk" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
        return real(input, init);
      });
      return () => failed;
    }

    test("an edit is not applied twice when the commit fails and is retried", async () => {
      const { world, studio, rows } = await start();
      await studio.write(productsVal, [
        { op: "add", path: ["coffee", "tags", "1"], value: "strong" },
      ]);
      await studio.edit(shopVal, ["title"], "New shop");
      await world.settle();
      const failed = failNextCommit();
      expect(await studio.publish()).toMatchObject({
        status: "failed",
        message: expect.stringContaining("are live"),
      });
      expect(failed()).toBe(true);
      expect(rows.get("coffee")?.tags).toEqual(["hot", "strong"]);
      await world.settle();
      expect(await read(studio, '"coffee"."tags"')).toEqual(["hot", "strong"]);
      expect(pending(studio)).toHaveLength(1);
      expect(await studio.publish()).toMatchObject({ status: "published" });
      expect(rows.get("coffee")?.tags).toEqual(["hot", "strong"]);
    });

    test("a removal waits while the deployed site features the entry", async () => {
      const { world, studio, rows, log } = await start();
      await addTea(studio);
      await feature(studio, "tea");
      const removed = await remove(studio, "coffee");
      await world.settle();
      expect(await studio.publish()).toMatchObject({
        status: "published",
        kept: [
          {
            patchIds: [removed],
            message: expect.stringContaining("until the new version is live"),
          },
        ],
      });
      await world.settle();
      expect(rows.has("coffee")).toBe(true);
      expect(pending(studio)).toEqual([removed]);

      // The build of that commit is what answers from here on.
      world.deployCode([
        productsVal,
        c.define(
          "/content/shop.val.ts",
          s.object({ title: s.string(), featured: s.keyOf(productsVal) }),
          { title: "Shop", featured: "tea" },
        ),
      ]);
      await world.settle();
      expect(await studio.publish()).toMatchObject({ status: "published" });
      await world.settle();
      expect(log.at(-2)).toBe("delete coffee");
      expect(pending(studio)).toEqual([]);
    });

    test("an entry cannot be changed in a proposal", async () => {
      const { world, studio, rows } = await start({ open: "Spring" });
      await addTea(studio).catch(() => undefined);
      await world.settle();
      expect((await world.externalDraft(productsVal)).keys).toEqual([
        "coffee",
        "mug",
      ]);
      expect(JSON.stringify(studio.system.status.current().errors)).toContain(
        "cannot be changed in a proposal",
      );
      expect(rows.has("tea")).toBe(false);
    });

    describe("where a publish is a job", () => {
      async function startJobs() {
        const started = await start();
        const host = started.world.server;
        if (host.mode !== "http") throw new Error("not http");
        await fetch(`${host.contentUrl}/__test__/publish-jobs`, {
          method: "POST",
          body: "{}",
        });
        const jobs = async () => {
          const res = await fetch(`${host.contentUrl}/__test__/state`);
          return (await res.json()).publishJobs;
        };
        return { ...started, jobs };
      }

      test("the store is written first, and the job has the rest", async () => {
        const { world, studio, rows, jobs } = await startJobs();
        await addTea(studio);
        await remove(studio, "mug");
        const featured = await feature(studio, "tea");
        await world.settle();
        expect(await studio.requestPublish()).toMatchObject({
          status: "requested",
          patchIds: [featured],
        });
        expect([...rows.keys()]).toEqual(["coffee", "tea"]);
        expect(await jobs()).toHaveLength(1);
        await world.settle();
        expect(pending(studio)).toEqual([featured]);
      });

      test("a removal the store refuses is said, rather than sent to a job that refuses it", async () => {
        const { world, studio, fail, jobs } = await startJobs();
        await remove(studio, "mug");
        await studio.edit(shopVal, ["title"], "New shop");
        await world.settle();
        fail("delete");
        expect(await studio.requestPublish()).toMatchObject({
          status: "failed",
          message: expect.stringContaining("locked"),
          retryable: true,
        });
        expect(await jobs()).toEqual([]);
        fail(null);
        expect(await studio.requestPublish()).toMatchObject({
          status: "requested",
        });
      });

      test("a deployment that cannot make the job does not write to the store", async () => {
        // Not switched to jobs: what this project's server refuses.
        const { world, studio, log } = await start();
        await addTea(studio);
        await world.settle();
        expect(await studio.requestPublish()).toMatchObject({
          status: "failed",
          message: expect.stringContaining("cannot prepare a publish job"),
        });
        expect(log).toEqual([]);
      });

      test("there is no job for the store alone", async () => {
        const { world, studio, rows, jobs } = await startJobs();
        await addTea(studio);
        await world.settle();
        expect(await studio.requestPublish()).toMatchObject({
          status: "published",
        });
        expect(rows.has("tea")).toBe(true);
        expect(await jobs()).toEqual([]);
      });

      test("a removal the live site is not ready for stops it all", async () => {
        const { world, studio, log, jobs } = await startJobs();
        await addTea(studio);
        await feature(studio, "tea");
        await remove(studio, "coffee");
        await world.settle();
        expect(await studio.requestPublish()).toMatchObject({
          status: "failed",
          message: expect.stringContaining("Nothing was published"),
        });
        expect(log).toEqual([]);
        expect(await jobs()).toEqual([]);
      });
    });
  },
);

/**
 * The Studio does not offer the removal, but one can still be pending: it was
 * made before the schema said so. There is no `delete` to send it to.
 */
describe.each(["memory", "fs", "http"] as const)(
  "publishing to a record that is .allow({ delete: false }) (%s)",
  (server) => {
    test("a change is published, and a removal is refused by name", async () => {
      const keptVal = c.define(
        "/content/kept.val.ts",
        s
          .record(s.object({ title: s.string() }))
          .external("kept", "public")
          .allow({ delete: false }),
        c.external(),
      );
      const KEPT = moduleFilePathOf(keptVal);
      const rows = new Map([
        ["a", { title: "A" }],
        ["b", { title: "B" }],
      ]);
      const { entry, modules } = defineExternal({ retry: false });
      const world = await createWorld({
        config,
        modules: [keptVal],
        server,
        sourceText: {
          [KEPT]: `import { c, s } from "../val.config";

export default c.define(
  "/content/kept.val.ts",
  s
    .record(s.object({ title: s.string() }))
    .external("kept", "public")
    .allow({ delete: false }),
  c.external(),
);
`,
        },
        external: modules([
          entry(keptVal, {
            keys: async () => ({ keys: [...rows.keys()], cursor: null }),
            get: async (keys) =>
              Object.fromEntries(
                keys.map((key) => [key, rows.get(key) ?? null]),
              ),
            put: async (entries) => {
              for (const [key, row] of Object.entries(entries)) {
                rows.set(key, row);
              }
            },
          }),
        ]),
      });
      try {
        const studio = await world.studio("editor");
        await studio.edit(keptVal, ["a", "title"], "New A");
        await world.settle();
        expect(await studio.publish()).toMatchObject({ status: "published" });
        expect(rows.get("a")).toEqual({ title: "New A" });

        await studio.write(keptVal, [{ op: "remove", path: ["b"] }]);
        await world.settle();
        expect(JSON.stringify(await studio.publish())).toContain(
          "'b' cannot be removed from 'kept': its schema says nobody may remove an entry.",
        );
        await world.settle();
        expect(rows.has("b")).toBe(true);
      } finally {
        await world.dispose();
      }
    });
  },
);
