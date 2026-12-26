import { initVal } from "@valbuild/core";
import { createWorld, type World } from "./world/createWorld";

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
 * A record read a page at a time (`fetchValKeys`, `fetchValEntries`,
 * `fetchValCount`), with its entries in the code or in JSON files. An
 * external record answers the same: `external.scenario.test.ts`, "a page
 * reads it".
 */

const { s, c, config } = initVal({});
const post = s.object({ title: s.string() });

const codeVal = c.define("/content/code.val.ts", s.record(post), {
  a: { title: "A" },
  b: { title: "B" },
  c: { title: "C" },
});
const jsonVal = c.define("/content/json.val.ts", s.record(post).jsonValues(), {
  a: c.json(() => Promise.resolve({ default: { title: "A" } })),
  b: c.json(() => Promise.resolve({ default: { title: "B" } })),
  c: c.json(() => Promise.resolve({ default: { title: "C" } })),
});

type PageReads = Parameters<
  Parameters<ReturnType<World["page"]>["reads"]>[1]
>[0];

describe.each(["memory", "fs"] as const)("a record by page (%s)", (server) => {
  let world: World | undefined;
  afterEach(async () => {
    await world?.dispose();
    world = undefined;
  });

  describe.each([
    ["in the code", codeVal],
    ["in JSON files", jsonVal],
  ])("%s", (_where, recordVal) => {
    /** Every page of keys, one at a time. */
    const allKeys = async (val: PageReads) => {
      const keys: string[] = [];
      let cursor: string | null = null;
      do {
        const page: { keys: string[]; cursor: string | null } =
          await val.fetchValKeys(recordVal, { cursor, limit: 1 });
        keys.push(...page.keys);
        cursor = page.cursor;
      } while (cursor !== null);
      return keys;
    };

    async function readWhileEdited(draftMode: boolean) {
      world = await createWorld({
        config,
        modules: [codeVal, jsonVal],
        server,
      });
      const page = world.page("/", { draftMode });
      page.reads("keys", allKeys);
      page.reads("entries", async (val) =>
        val.fetchValEntries(recordVal, ["d", "b", "a", "zzz", "toString"]),
      );
      page.reads("count", async (val) => val.fetchValCount(recordVal));
      const studio = await world.studio("editor");
      await studio.write(recordVal, [
        { op: "replace", path: ["a", "title"], value: "A!" },
      ]);
      await studio.write(recordVal, [
        { op: "add", path: ["d"], value: { title: "D" } },
      ]);
      await studio.write(recordVal, [{ op: "remove", path: ["b"] }]);
      await world.settle();
      await world.observe();
      return world.frames;
    }

    test("a visitor reads what is published, whatever is pending", async () => {
      const frames = await readWhileEdited(false);
      expect(frames.last("keys")).toEqual(["a", "b", "c"]);
      expect(frames.last("entries")).toEqual({
        a: { title: "A" },
        b: { title: "B" },
      });
      expect(frames.last("count")).toEqual({ count: 3, exact: true });
    });

    test("an editor in draft mode reads their edits", async () => {
      const frames = await readWhileEdited(true);
      expect(frames.last("keys")).toEqual(["a", "c", "d"]);
      expect(frames.last("entries")).toEqual({
        a: { title: "A!" },
        d: { title: "D" },
      });
      expect(frames.last("count")).toEqual({ count: 3, exact: true });
    });
  });
});
