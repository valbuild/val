import { initVal, type SourcePath } from "@valbuild/core";
import { defineExternal, err } from "@valbuild/server";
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
 * `s.keyOf()` of an external record. The entries are in the app's store, so
 * whether a reference holds is the store's to say: in the Studio, at a
 * publish and in the server's own check. See `externalReferences.ts` in
 * `@valbuild/shared`.
 */
const { s, c, config } = initVal({});

const videosVal = c.define(
  "/content/videos.val.ts",
  s.record(s.object({ title: s.string() })).external("videos", "public"),
  c.external(),
);
const pageVal = c.define(
  "/content/page.val.ts",
  s.object({
    title: s.string(),
    video: s.keyOf(videosVal),
    others: s.array(s.keyOf(videosVal)),
  }),
  { title: "Page", video: "a", others: ["b"] },
);
const PAGE = moduleFilePathOf(pageVal);
const VIDEO = `${PAGE}?p="video"` as SourcePath;

function store() {
  const rows = new Map(
    ["a", "b", "c"].map((key) => [key, { title: `Video ${key}` }]),
  );
  const calls: string[][] = [];
  let down: { retryable: boolean } | null = null;
  const { entry, modules } = defineExternal({ retry: false });
  const external = modules([
    entry(videosVal, {
      keys: async () => ({ keys: [...rows.keys()], cursor: null }),
      get: async (keys) => {
        calls.push(keys);
        if (down !== null) return err({ message: "connection reset", ...down });
        const found: Record<string, { title: string }> = {};
        for (const key of keys) {
          const row = rows.get(key);
          if (row !== undefined) found[key] = row;
        }
        return found;
      },
      put: async () => {},
      delete: async () => {},
    }),
  ]);
  return {
    rows,
    calls,
    external,
    goDown: (retryable: boolean) => (down = { retryable }),
    comeBack: () => (down = null),
  };
}

describe("a reference into an external record", () => {
  let world: World | undefined;
  afterEach(async () => {
    await world?.dispose();
    world = undefined;
  });

  async function start() {
    const videos = store();
    world = await createWorld({
      config,
      modules: [videosVal, pageVal],
      server: "memory",
      external: videos.external,
    });
    const studio = await world.studio("editor");
    /** What a person is shown, once the page has been checked. */
    const shown = async () => {
      await studio.system.validationStore.validate(PAGE);
      return Object.fromEntries(
        Object.entries(studio.system.validationStore.surfacedErrors()).map(
          ([path, errors]) => [path, errors.map((e) => e.message)],
        ),
      );
    };
    return { world, videos, studio, shown };
  }

  test("is valid when the store has it, asked once for all of them", async () => {
    const { videos, shown } = await start();
    expect(await shown()).toEqual({});
    expect(videos.calls.map((keys) => [...keys].sort())).toEqual([["a", "b"]]);
  });

  test("typing beside it does not ask the store again", async () => {
    const { world, videos, studio, shown } = await start();
    await shown();
    const asked = videos.calls.length;
    await studio.edit(pageVal, ["title"], "Another title");
    await world.settle();
    expect(await shown()).toEqual({});
    expect(videos.calls).toHaveLength(asked);
  });

  test("to a missing entry says which, at the field, and blocks the publish", async () => {
    const { world, studio, shown } = await start();
    await studio.write(pageVal, [
      { op: "replace", path: ["video"], value: "gone" },
    ]);
    await world.settle();
    expect(await shown()).toEqual({
      [VIDEO]: [
        "There is no 'gone' in videos. Pick another entry, or remove this reference.",
      ],
    });
    expect(await studio.publish()).toMatchObject({
      status: "refused",
      reason: "validation-errors",
      modules: [PAGE],
    });
  });

  test("to a row deleted after it was checked is found by the publish", async () => {
    const { world, videos, studio, shown } = await start();
    await studio.edit(pageVal, ["title"], "Another title");
    await world.settle();
    expect(await shown()).toEqual({});
    videos.rows.delete("a");
    expect(await studio.publish()).toMatchObject({
      status: "refused",
      reason: "validation-errors",
    });
    expect(await shown()).toEqual({
      [VIDEO]: [expect.stringContaining("There is no 'a' in videos")],
    });
  });

  test.each([
    ["offers Try again when the adapter says it can help", true],
    ["and does not when it cannot", false],
  ])(
    "a store that does not answer is not a missing entry: %s",
    async (_name, retryable) => {
      const { videos, studio, shown } = await start();
      videos.goDown(retryable);
      expect((await shown())[VIDEO]).toEqual([
        "Could not check that 'a' is in videos. The store for it did not answer.",
      ]);
      const [error] = studio.system.validationStore.surfacedErrors()[VIDEO];
      expect(error.retryable === true).toBe(retryable);

      videos.comeBack();
      // What the button does.
      studio.system.validationStore.recheckExternalReferences();
      expect(await shown()).toEqual({});
    },
  );

  test("an entry the draft adds counts, and one it removes does not", async () => {
    const { world, studio, shown } = await start();
    await studio.write(pageVal, [
      { op: "replace", path: ["video"], value: "new" },
    ]);
    await world.settle();
    expect(Object.keys(await shown())).toEqual([VIDEO]);
    // The page itself is not touched again: it is the record that changes.
    await studio.write(videosVal, [
      { op: "add", path: ["new"], value: { title: "New" } },
    ]);
    await world.settle();
    expect(await shown()).toEqual({});
    await studio.write(videosVal, [{ op: "remove", path: ["b"] }]);
    await world.settle();
    expect(Object.keys(await shown())).toEqual([`${PAGE}?p="others".0`]);
  });
});
