import {
  initVal,
  type Json,
  type ModuleFilePath,
  type SelectorSource,
} from "@valbuild/core";
import type { Schema } from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import {
  refusedEntryChanges,
  refusedEntryChangesMessage,
} from "./refusedEntryChanges";

const { s, c } = initVal();

function refusedIn(
  schema: Schema<SelectorSource>,
  source: Json,
  ...patch: Patch
): string[] {
  return refusedEntryChanges(source, schema["executeSerialize"](), patch).map(
    ({ action, list }) => `${action} ${list.join("/") || "(root)"}`,
  );
}

const videos = s.record(s.object({ title: s.string() }));
const noDelete = videos.allow({ delete: false });
const noAdd = videos.allow({ add: false });
const SOURCE = { a: { title: "A" }, b: { title: "B" } };

describe("a record", () => {
  test("an edit of an entry is neither adding nor deleting", () => {
    expect(
      refusedIn(videos.allow({ add: false, delete: false }), SOURCE, {
        op: "replace",
        path: ["a", "title"],
        value: "New",
      }),
    ).toEqual([]);
  });

  test("add", () => {
    const op: Patch[number] = {
      op: "add",
      path: ["c"],
      value: { title: "C" },
    };
    expect(refusedIn(noAdd, SOURCE, op)).toEqual(["add (root)"]);
    expect(refusedIn(noDelete, SOURCE, op)).toEqual([]);
  });

  test("an external record, whose Source is a marker and not its entries", () => {
    const marker: Json = JSON.parse(JSON.stringify(c.external()));
    const external = s
      .record(s.object({ title: s.string() }))
      .external("videos", "public");
    const add: Patch[number] = {
      op: "add",
      path: ["c"],
      value: { title: "C" },
    };
    const remove: Patch[number] = { op: "remove", path: ["a"] };
    const refusing = external.allow({ add: false, delete: false });
    expect(refusedIn(refusing, marker, add)).toEqual(["add (root)"]);
    expect(refusedIn(refusing, marker, remove)).toEqual(["delete (root)"]);
    expect(refusedIn(external, marker, add)).toEqual([]);
    expect(refusedIn(external, marker, remove)).toEqual([]);
  });

  test("add over an entry that is there changes it", () => {
    expect(
      refusedIn(noAdd, SOURCE, {
        op: "add",
        path: ["a"],
        value: { title: "New" },
      }),
    ).toEqual([]);
  });

  test("remove", () => {
    expect(refusedIn(noDelete, SOURCE, { op: "remove", path: ["a"] })).toEqual([
      "delete (root)",
    ]);
    expect(refusedIn(noAdd, SOURCE, { op: "remove", path: ["a"] })).toEqual([]);
  });

  test("a rename takes both", () => {
    const op: Patch[number] = { op: "move", from: ["a"], path: ["c"] };
    expect(refusedIn(noDelete, SOURCE, op)).toEqual(["delete (root)"]);
    expect(refusedIn(noAdd, SOURCE, op)).toEqual(["add (root)"]);
    expect(refusedIn(videos, SOURCE, op)).toEqual([]);
  });

  test("a copy is an add", () => {
    const op: Patch[number] = { op: "copy", from: ["a"], path: ["c"] };
    expect(refusedIn(noAdd, SOURCE, op)).toEqual(["add (root)"]);
    expect(refusedIn(noDelete, SOURCE, op)).toEqual([]);
  });

  test("replacing the whole of it with one that lacks a key deletes the entry", () => {
    const op: Patch[number] = {
      op: "replace",
      path: [],
      value: { a: { title: "A" }, c: { title: "C" } },
    };
    expect(refusedIn(noDelete, SOURCE, op)).toEqual(["delete (root)"]);
    expect(refusedIn(noAdd, SOURCE, op)).toEqual(["add (root)"]);
  });

  test("an op is judged by what the ones before it did", () => {
    // Deleted and put back: the second is an add.
    expect(
      refusedIn(
        noAdd,
        SOURCE,
        { op: "remove", path: ["a"] },
        { op: "add", path: ["a"], value: { title: "A" } },
      ),
    ).toEqual(["add (root)"]);
  });
});

describe("an array in an object", () => {
  const schema = s.object({
    list: s.array(s.string()).allow({ delete: false }).nullable(),
    other: s.array(s.string()),
  });
  const source = { list: ["a", "b"], other: ["c"] };

  test("reordering is a change", () => {
    expect(
      refusedIn(schema, source, {
        op: "move",
        from: ["list", "0"],
        path: ["list", "1"],
      }),
    ).toEqual([]);
  });

  test("an item moved to another list is deleted from this one", () => {
    expect(
      refusedIn(schema, source, {
        op: "move",
        from: ["list", "0"],
        path: ["other", "0"],
      }),
    ).toEqual(["delete list"]);
  });

  test("a shorter list, or null, has lost items", () => {
    for (const value of [["a"], null]) {
      expect(
        refusedIn(schema, source, { op: "replace", path: ["list"], value }),
      ).toEqual(["delete list"]);
    }
    expect(
      refusedIn(schema, source, {
        op: "replace",
        path: [],
        value: { list: ["a"], other: ["c"] },
      }),
    ).toEqual(["delete list"]);
  });

  test("a read-only list takes neither", () => {
    const readonly = s.object({ list: s.array(s.string()).readonly() });
    expect(
      refusedIn(
        readonly,
        { list: ["a"] },
        { op: "remove", path: ["list", "0"] },
      ),
    ).toEqual(["delete list"]);
  });
});

describe("a list inside an entry", () => {
  const schema = s.array(
    s.discriminatedUnion(
      "type",
      s.object({
        type: s.literal("logos"),
        logos: s.array(s.string()).allow({ delete: false }),
      }),
      s.object({ type: s.literal("text"), body: s.string() }),
    ),
  );
  const source = [{ type: "logos", logos: ["a", "b"] }];

  test("is found through the variant", () => {
    expect(
      refusedIn(schema, source, { op: "remove", path: ["0", "logos", "0"] }),
    ).toEqual(["delete 0/logos"]);
    expect(
      refusedIn(schema, source, {
        op: "replace",
        path: ["0"],
        value: { type: "logos", logos: [] },
      }),
    ).toEqual(["delete 0/logos"]);
  });

  test("goes with the entry, or with a switch to another variant", () => {
    expect(refusedIn(schema, source, { op: "remove", path: ["0"] })).toEqual(
      [],
    );
    expect(
      refusedIn(schema, source, {
        op: "replace",
        path: ["0"],
        value: { type: "text", body: "" },
      }),
    ).toEqual([]);
  });
});

describe("a list inside something read-only", () => {
  const schema = s.object({
    group: s.object({ list: s.array(s.string()) }).readonly(),
    open: s.array(s.string()),
  });
  const source = { group: { list: ["a"] }, open: ["b"] };

  test("takes no adding and no deleting", () => {
    expect(
      refusedIn(
        schema,
        source,
        { op: "add", path: ["group", "list", "1"], value: "c" },
        { op: "remove", path: ["group", "list", "0"] },
      ),
    ).toEqual(["add group/list", "delete group/list"]);
  });

  test("nor when what is around it is replaced", () => {
    expect(
      refusedIn(schema, source, {
        op: "replace",
        path: [],
        value: { group: { list: [] }, open: [] },
      }),
    ).toEqual(["delete group/list"]);
  });
});

test("a read-only list is not reordered either, by itself or by what it is in", () => {
  const op: Patch[number] = { op: "move", from: ["l", "0"], path: ["l", "1"] };
  const source = { l: ["a", "b"] };
  expect(
    refusedIn(s.object({ l: s.array(s.string()).readonly() }), source, op),
  ).toEqual(["move l"]);
  expect(
    refusedIn(s.object({ l: s.array(s.string()) }).readonly(), source, op),
  ).toEqual(["move l"]);
  expect(
    refusedIn(
      s.object({ l: s.array(s.string()).allow({ add: false, delete: false }) }),
      source,
      op,
    ),
  ).toEqual([]);
});

test("a read-only variant is read-only inside, whether or not the union is", () => {
  const schema = s.discriminatedUnion(
    "type",
    s
      .object({ type: s.literal("locked"), sections: s.array(s.string()) })
      .readonly(),
    s.object({ type: s.literal("open"), sections: s.array(s.string()) }),
  );
  const op: Patch[number] = { op: "remove", path: ["sections", "0"] };
  expect(refusedIn(schema, { type: "locked", sections: ["a"] }, op)).toEqual([
    "delete sections",
  ]);
  expect(refusedIn(schema, { type: "open", sections: ["a"] }, op)).toEqual([]);
});

test("the patch is still the one it was given", () => {
  const patch: Patch = [
    { op: "add", path: ["a"], value: { items: [] } },
    { op: "add", path: ["a", "items", "0"], value: "one" },
  ];
  const before = JSON.stringify(patch);
  refusedIn(s.record(s.object({ items: s.array(s.string()) })), {}, ...patch);
  expect(JSON.stringify(patch)).toBe(before);
});

test.each([null, false, 0, ""])("%p is an entry like any other", (item) => {
  const schema = s.object({
    from: s.array(s.string().nullable()).allow({ delete: false }),
    to: s.array(s.string().nullable()).allow({ add: false }),
  });
  const source = { from: [item], to: [] };
  expect(
    refusedIn(schema, source, {
      op: "copy",
      from: ["from", "0"],
      path: ["to", "0"],
    }),
  ).toEqual(["add to"]);
  expect(
    refusedIn(schema, source, {
      op: "move",
      from: ["from", "0"],
      path: ["to", "0"],
    }),
  ).toEqual(["delete from", "add to"]);
});

test("a move lands where the path points once the item is gone from where it was", () => {
  const schema = s.array(
    s.discriminatedUnion(
      "type",
      s.object({ type: s.literal("leaf") }),
      s.object({ type: s.literal("open"), children: s.array(s.string()) }),
      s.object({
        type: s.literal("locked"),
        children: s.array(s.string()).allow({ add: false }),
      }),
    ),
  );
  const source: Json = [
    { type: "leaf" },
    { type: "open", children: [] },
    { type: "locked", children: [] },
  ];
  expect(
    refusedIn(schema, source, {
      op: "move",
      from: ["0"],
      path: ["1", "children", "0"],
    }),
  ).toEqual(["add 1/children"]);
  expect(
    refusedIn(schema, source, {
      op: "move",
      from: ["0"],
      path: ["0", "children", "0"],
    }),
  ).toEqual([]);
});

describe("an array replaced by a longer or shorter one", () => {
  const group = s.object({
    logos: s.array(s.string()).allow({ delete: false }),
  });
  const keepsEntries = s.array(group).allow({ delete: false });
  const replaceWith = (
    schema: Schema<SelectorSource>,
    had: Json,
    value: Json,
  ) =>
    refusedIn(schema, had, {
      op: "replace",
      path: [],
      value: JSON.parse(JSON.stringify(value)),
    });

  test("does not hide what was deleted inside an entry", () => {
    expect(
      replaceWith(
        keepsEntries,
        [{ logos: ["a"] }],
        [{ logos: [] }, { logos: ["b"] }],
      ),
    ).toEqual(["delete 0/logos"]);
  });

  test("an entry that is still there is itself, wherever it is", () => {
    expect(
      replaceWith(
        keepsEntries,
        [{ logos: ["a"] }, { logos: ["b", "c"] }],
        [{ logos: [] }, { logos: ["b", "c"] }, { logos: ["a"] }],
      ),
    ).toEqual([]);
    expect(
      replaceWith(
        s.array(group),
        [{ logos: ["a", "b"] }, { logos: ["c"] }],
        [{ logos: ["c"] }],
      ),
    ).toEqual([]);
  });
});

test("the assistant is told which list, and what it may not do to it", () => {
  const message = refusedEntryChangesMessage(
    "/content/page.val.ts" as ModuleFilePath,
    [{ action: "delete", list: ["videos"] }],
  );
  expect(message).toContain(
    'entries may not be deleted from /content/page.val.ts?p="videos"',
  );
});
