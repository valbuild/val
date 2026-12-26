import { initVal, type PatchId } from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import {
  applyChain,
  baseModuleContent,
  entryState,
  resolveEntry,
  type ModuleContent,
} from "./applyChain";
import {
  classifyExternalOverlay,
  externalStoreLimit,
  mergeExternalCount,
  mergeExternalKeyPage,
  touchedExternalKeys,
} from "./externalOverlay";

const { s, c } = initVal();

const schema = s
  .record(s.object({ title: s.string(), tags: s.array(s.string()) }))
  .external("posts", "public")
  ["executeSerialize"]();
const marker = c.external();

/** The store, as a test controls it. */
const store = new Map<string, { title: string; tags: string[] }>([
  ["a", { title: "A", tags: [] }],
  ["b", { title: "B", tags: [] }],
  ["c", { title: "C", tags: [] }],
]);

function chain(...patches: Patch[]): ModuleContent {
  const res = applyChain(
    baseModuleContent(marker),
    patches.map((patch, i) => ({ patchId: `p${i}` as PatchId, patch })),
    schema,
  );
  if (res.failed !== null) throw new Error(res.failed.message);
  return res.module;
}

function inStoreOf(module: ModuleContent): Map<string, boolean> {
  return new Map(
    touchedExternalKeys(module).map((key) => [key, store.has(key)]),
  );
}

/** Every key, paging the store two at a time. */
function allKeys(module: ModuleContent): string[] {
  const overlay = classifyExternalOverlay(module, inStoreOf(module));
  const sorted = [...store.keys()].sort();
  const keys: string[] = [];
  let cursor: string | null = null;
  do {
    const limit = externalStoreLimit(cursor, overlay, 2);
    const from: string | null = cursor;
    const rest = sorted.filter((key) => from === null || key > from);
    const page = rest.slice(0, limit);
    const storePage = {
      keys: page,
      cursor: page.length < rest.length ? page[page.length - 1] : null,
    };
    const merged = mergeExternalKeyPage(storePage, cursor, overlay);
    keys.push(...merged.keys);
    cursor = merged.cursor;
  } while (cursor !== null);
  return keys;
}

function countOf(module: ModuleContent) {
  return mergeExternalCount(
    { status: "counted", count: store.size, exact: true },
    classifyExternalOverlay(module, inStoreOf(module)),
  );
}

describe("the engine on an external record", () => {
  test("the marker Source is never written", () => {
    const module = chain(
      [{ op: "add", path: ["d"], value: { title: "D", tags: [] } }],
      [{ op: "remove", path: ["a"] }],
    );
    expect(module.source).toBe(marker);
  });

  test("an untouched key waits on itself", () => {
    expect(entryState(chain(), "a")).toEqual({
      kind: "waiting",
      from: "a",
      ops: null,
    });
  });

  test("an edit inside an entry is held until the store is read", () => {
    const module = chain([
      { op: "replace", path: ["a", "title"], value: "A!" },
    ]);
    expect(
      resolveEntry("a", entryState(module, "a"), (key) => store.get(key)),
    ).toEqual({ kind: "content", content: { title: "A!", tags: [] } });
  });

  test("a write of the whole record is refused", () => {
    const res = applyChain(
      baseModuleContent(marker),
      [
        {
          patchId: "p0" as PatchId,
          patch: [{ op: "replace", path: [], value: {} }],
        },
      ],
      schema,
    );
    expect(res.failed?.message).toMatch(/one at a time/);
  });

  test("keys named like Object.prototype members are keys like any other", () => {
    const module = chain([
      { op: "add", path: ["constructor"], value: { title: "K", tags: [] } },
    ]);
    expect(entryState(module, "constructor")).toEqual({
      kind: "content",
      content: { title: "K", tags: [] },
    });
    expect(entryState(chain(), "valueOf")).toEqual({
      kind: "waiting",
      from: "valueOf",
      ops: null,
    });
  });
});

describe("keys and count agree", () => {
  test("an add and a remove", () => {
    const module = chain(
      [{ op: "add", path: ["d"], value: { title: "D", tags: [] } }],
      [{ op: "remove", path: ["a"] }],
    );
    const keys = allKeys(module);
    expect(keys).toEqual(["d", "b", "c"]);
    expect(countOf(module)).toEqual({
      status: "counted",
      count: keys.length,
      exact: true,
    });
  });

  test("replacing a whole entry the store has is not an add", () => {
    const module = chain([
      { op: "replace", path: ["b"], value: { title: "B!", tags: [] } },
    ]);
    const keys = allKeys(module);
    expect(keys).toEqual(["a", "b", "c"]);
    expect(countOf(module)).toMatchObject({ count: 3 });
  });

  test("removing a key the store does not have removes nothing", () => {
    const module = chain([{ op: "remove", path: ["zzz"] }]);
    expect(allKeys(module)).toEqual(["a", "b", "c"]);
    expect(countOf(module)).toMatchObject({ count: 3 });
  });

  test("an edit inside an entry does not change the key set", () => {
    const module = chain([
      { op: "replace", path: ["c", "title"], value: "C!" },
    ]);
    expect(allKeys(module)).toEqual(["a", "b", "c"]);
    expect(countOf(module)).toMatchObject({ count: 3 });
  });

  test("a move is a remove and an add", () => {
    const module = chain([{ op: "move", from: ["a"], path: ["z"] }]);
    expect(allKeys(module)).toEqual(["z", "b", "c"]);
    expect(countOf(module)).toMatchObject({ count: 3 });
  });

  test("a new entry the store gained meanwhile is listed once", () => {
    const module = chain([
      { op: "add", path: ["b"], value: { title: "B", tags: [] } },
    ]);
    // `b` is in the store, so this is a replace: listed once, in store order.
    expect(allKeys(module)).toEqual(["a", "b", "c"]);
  });

  test("new entries lead the first page only", () => {
    const module = chain([
      { op: "add", path: ["x"], value: { title: "X", tags: [] } },
      { op: "add", path: ["y"], value: { title: "Y", tags: [] } },
    ]);
    const keys = allKeys(module);
    expect(keys).toEqual(["x", "y", "a", "b", "c"]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("a declined count stays declined with edits on top", () => {
    const module = chain([
      { op: "add", path: ["d"], value: { title: "D", tags: [] } },
    ]);
    expect(
      mergeExternalCount(
        { status: "declined" },
        classifyExternalOverlay(module, inStoreOf(module)),
      ),
    ).toEqual({ status: "declined" });
  });
});
