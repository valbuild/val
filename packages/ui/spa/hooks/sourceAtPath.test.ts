import { patchPathHint, valueAtPath } from "./sourceAtPath";

describe("valueAtPath", () => {
  const source = { posts: [{ title: "First" }, { title: "Second" }] };

  test("no path is the whole source", () => {
    expect(valueAtPath(source, undefined)).toEqual({
      status: "found",
      value: source,
    });
  });

  test("walks keys and indexes, as create_patch's path does", () => {
    expect(valueAtPath(source, ["posts", "1", "title"])).toEqual({
      status: "found",
      value: "Second",
    });
  });

  test("a path to nothing says where to look instead", () => {
    const missing = valueAtPath(source, ["posts", "7"]);
    expect(missing).toMatchObject({
      status: "invalid",
      message: expect.stringContaining('["posts"]'),
    });
    expect(valueAtPath(source, ["toString"]).status).toBe("invalid");
    expect(valueAtPath(source, "posts").status).toBe("invalid");
  });

  test("only a canonical index reads an item", () => {
    const list = { items: ["a", "b"] };
    for (const index of ["", "1.0", " 1", "01", "-0", "1e0"]) {
      expect(valueAtPath(list, ["items", index]).status).toBe("invalid");
    }
    expect(valueAtPath(list, ["items", "0"])).toEqual({
      status: "found",
      value: "a",
    });
  });
});

describe("patchPathHint", () => {
  // A page module: a record keyed by the page's URL, as a router's is.
  const page = { "/": { sections: [{ title: "Hello" }] } };

  test("names the first step that is not there, and what is there instead", () => {
    // What a small model writes: the URL key left out.
    const hint = patchPathHint(page, [
      { op: "replace", path: ["sections", "0", "title"], value: "Hi" },
    ]);
    expect(hint).toContain('["sections"]');
    expect(hint).toContain('"/"');
  });

  test("an add needs only its parent to be there", () => {
    expect(
      patchPathHint(page, [
        { op: "add", path: ["/", "sections", "1"], value: { title: "New" } },
      ]),
    ).toBeNull();
    expect(
      patchPathHint(page, [
        { op: "add", path: ["/", "blocks", "0"], value: { title: "New" } },
      ]),
    ).toContain('"sections"');
  });

  test("each operation is checked on what the ones before it made", () => {
    // An add, then a change inside what it added: the second is there.
    const hint = patchPathHint(page, [
      { op: "add", path: ["/", "created"], value: { title: "New" } },
      { op: "replace", path: ["/", "created", "title"], value: "Newer" },
      { op: "replace", path: ["/", "missing", "title"], value: "x" },
    ]);
    expect(hint).toContain('["/","missing"]');
    expect(hint).not.toContain('"created"]');
  });

  test("gives no hint it cannot stand behind: an operation other than replace, add or remove", () => {
    // `move` reads `from`: its destination need not be there.
    expect(
      patchPathHint(page, [
        { op: "move", from: ["/", "titel"], path: ["/", "subtitle"] },
      ]),
    ).toBeNull();
  });

  test("a patch whose paths are all there has no hint", () => {
    expect(
      patchPathHint(page, [
        { op: "replace", path: ["/", "sections", "0", "title"], value: "Hi" },
      ]),
    ).toBeNull();
  });
});
