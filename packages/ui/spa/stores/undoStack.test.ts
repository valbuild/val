import { initVal, type ModuleFilePath, type PatchId } from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import { createSystem, type System } from "./createSystem";
import { writePatch } from "./react/writePatch";

/**
 * The one undo history, against the real stores, with edits written through
 * `writePatch`: what every field writes through.
 */
jest.mock("../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => ({
    validate: async () => ({ errors: false }),
    dispose: () => {},
  }),
}));

const PAGE = "/page.val.ts" as ModuleFilePath;
const OTHER = "/other.val.ts" as ModuleFilePath;

function open() {
  const { c, s } = initVal();
  let next = 0;
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: () => `patch-${++next}` as PatchId,
  });
  system.host.receive([
    c.define(
      PAGE,
      s.object({
        title: s.string(),
        subtitle: s.string().nullable(),
        sections: s.array(s.object({ name: s.string() })),
        links: s.record(s.string()),
      }),
      {
        title: "Hello",
        subtitle: null,
        sections: [{ name: "A" }, { name: "B" }, { name: "C" }],
        links: { home: "/" },
      },
    ),
    c.define(OTHER, s.object({ title: s.string() }), { title: "Other" }),
  ]);
  const content = (module: ModuleFilePath = PAGE) =>
    system.sourceStore.allSources()[module];
  return { system, content };
}

const edit = (system: System, patch: Patch, module = PAGE) =>
  writePatch(system, module, patch);

const title = (value: string): Patch => [
  { op: "replace", path: ["title"], value },
];

describe("one undo for every edit", () => {
  test("goes back in the order the edits were made, across modules", async () => {
    const { system, content } = open();
    const start = content();

    await edit(system, title("Hello you"));
    await edit(system, [{ op: "remove", path: ["sections", "1"] }]);
    await edit(system, title("Changed"), OTHER);

    expect(system.undoStack.undo()).toBe("done");
    expect(content(OTHER)).toEqual({ title: "Other" });
    expect(content()).toMatchObject({
      title: "Hello you",
      sections: [{ name: "A" }, { name: "C" }],
    });

    expect(system.undoStack.undo()).toBe("done");
    expect(content()).toMatchObject({
      title: "Hello you",
      sections: [{ name: "A" }, { name: "B" }, { name: "C" }],
    });

    expect(system.undoStack.undo()).toBe("done");
    expect(content()).toEqual(start);

    expect(system.undoStack.undo()).toBe("empty");
  });

  test("redo goes forward again, and a new edit clears it", async () => {
    const { system, content } = open();
    await edit(system, title("One"));
    await edit(system, title("Two"));

    system.undoStack.undo();
    system.undoStack.undo();
    system.undoStack.redo();
    expect(content()).toMatchObject({ title: "One" });

    await edit(system, title("Three"));
    expect(system.undoStack.redo()).toBe("empty");
    expect(content()).toMatchObject({ title: "Three" });
  });

  test("adds a patch, and leaves the edit's own in the chain", async () => {
    const { system } = open();
    await edit(system, title("One"));
    system.undoStack.undo();
    expect(
      system.patchStore.allRecords().map((record) => record.patch),
    ).toEqual([title("One"), title("Hello")]);
  });

  test("never overwrites what somebody else wrote since", async () => {
    const { system, content } = open();
    await edit(system, title("Mine"));
    // Not through `writePatch`: not an edit made with this Studio's fields.
    await system.patchStore.createPatch(PAGE, title("Theirs"));

    expect(system.undoStack.undo()).toBe("conflict");
    expect(content()).toMatchObject({ title: "Theirs" });
  });

  test("somebody else's edit in another field is no conflict", async () => {
    const { system, content } = open();
    await edit(system, title("Mine"));
    await system.patchStore.createPatch(PAGE, [
      { op: "replace", path: ["links", "home"], value: "/theirs" },
    ]);

    expect(system.undoStack.undo()).toBe("done");
    expect(content()).toMatchObject({
      title: "Hello",
      links: { home: "/theirs" },
    });
  });

  test("an edit discarded in Review is passed over", async () => {
    const { system, content } = open();
    await edit(system, title("One"));
    const removed = await edit(system, [
      { op: "remove", path: ["sections", "0"] },
    ]);
    if (removed.status !== "ok") throw new Error(removed.message);
    system.patchStore.drop([removed.patchId]);

    expect(system.undoStack.undo()).toBe("done");
    expect(content()).toMatchObject({ title: "Hello" });
  });

  const everyKind: [string, Patch][] = [
    ["replace", title("New")],
    ["replace null", [{ op: "replace", path: ["subtitle"], value: "Sub" }]],
    [
      "insert in a list",
      [{ op: "add", path: ["sections", "1"], value: { name: "X" } }],
    ],
    [
      "append to a list",
      [{ op: "add", path: ["sections", "-"], value: { name: "X" } }],
    ],
    ["remove the first", [{ op: "remove", path: ["sections", "0"] }]],
    ["remove the last", [{ op: "remove", path: ["sections", "2"] }]],
    [
      "move down",
      [{ op: "move", from: ["sections", "0"], path: ["sections", "2"] }],
    ],
    [
      "move up",
      [{ op: "move", from: ["sections", "2"], path: ["sections", "0"] }],
    ],
    [
      "duplicate",
      [{ op: "copy", from: ["sections", "0"], path: ["sections", "1"] }],
    ],
    ["add an entry", [{ op: "add", path: ["links", "blog"], value: "/blog" }]],
    ["remove an entry", [{ op: "remove", path: ["links", "home"] }]],
    [
      "rename an entry",
      [{ op: "move", from: ["links", "home"], path: ["links", "start"] }],
    ],
    [
      "several at once",
      [
        { op: "add", path: ["sections", "0"], value: { name: "X" } },
        { op: "replace", path: ["sections", "0", "name"], value: "Y" },
        { op: "move", from: ["sections", "0"], path: ["sections", "3"] },
        { op: "remove", path: ["sections", "1"] },
      ],
    ],
  ];
  test.each(everyKind)("%s: undo, then redo", async (_name, patch) => {
    const { system, content } = open();
    const before = content();
    await edit(system, patch);
    const after = content();
    expect(after).not.toEqual(before);

    expect(system.undoStack.undo()).toBe("done");
    expect(content()).toEqual(before);
    expect(system.undoStack.redo()).toBe("done");
    expect(content()).toEqual(after);
  });
});
