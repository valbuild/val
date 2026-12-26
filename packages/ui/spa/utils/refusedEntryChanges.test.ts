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

const { s } = initVal();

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

test("the assistant is told which list, and what it may not do to it", () => {
  const message = refusedEntryChangesMessage(
    "/content/page.val.ts" as ModuleFilePath,
    [{ action: "delete", list: ["videos"] }],
  );
  expect(message).toContain(
    'entries may not be deleted from /content/page.val.ts?p="videos"',
  );
});
