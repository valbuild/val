import { initVal } from "@valbuild/core";
import { externalReaders, recordReaders } from "./external";

const { s, c } = initVal();
const homeVal = c.define("/home.val.ts", s.object({ title: s.string() }), {
  title: "Home",
});
const postsVal = c.define("/posts.val.ts", s.record(s.string()), {});

/** Readers over a record whose keys the test changes between pages. */
function readersOf(record: () => Record<string, string>) {
  return recordReaders(
    () => {
      throw new Error("Nothing here is external.");
    },
    { record: async () => record(), entry: async () => undefined },
  );
}

const record = (...keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, key]));

test("a page goes on after its last key, whatever is added or removed before it", async () => {
  let now = record("a", "b", "c", "d");
  const read = readersOf(() => now);
  const first = await read.fetchValKeys(postsVal, { limit: 2 });
  expect(first.keys).toEqual(["a", "b"]);

  now = record("new", "a", "b", "c", "d");
  expect(
    await read.fetchValKeys(postsVal, { cursor: first.cursor, limit: 2 }),
  ).toEqual({ keys: ["c", "d"], cursor: null });

  // The key the page ended on is gone: what took its place is next.
  now = record("a", "c", "d");
  expect(
    (await read.fetchValKeys(postsVal, { cursor: first.cursor })).keys,
  ).toEqual(["c", "d"]);
});

test("a cursor that is not ours says to start again", async () => {
  await expect(
    readersOf(() => record("a")).fetchValKeys(postsVal, { cursor: "nope" }),
  ).rejects.toThrow("start again without one");
});

test("a module that is not a record is named", async () => {
  await expect(readersOf(() => ({})).fetchValCount(homeVal)).rejects.toThrow(
    "'/home.val.ts' is not a record",
  );
});

test("an entry keyed __proto__ is an entry of the plain object fetchVal gives", async () => {
  const storeVal = c.define(
    "/store.val.ts",
    s.record(s.string()).external("store", "public"),
    c.external(),
  );
  const { value } = await externalReaders(() => ({
    all: async () => ({
      entries: [
        ["a", "A"],
        ["__proto__", "P"],
      ],
      draft: false,
    }),
    keys: async () => ({ keys: [], cursor: null }),
    entries: async () => ({ entries: [], draft: false }),
    count: async () => "unavailable",
  })).all(storeVal);
  expect(Object.entries(value)).toEqual([
    ["a", "A"],
    ["__proto__", "P"],
  ]);
  expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
});
