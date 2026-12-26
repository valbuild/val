import { initVal } from "../initVal";
import { deserializeSchema } from "../schema/deserialize";
import {
  mayAddEntries,
  mayDeleteEntries,
  mayRenameEntries,
  mergeAllow,
} from "./allow";
import { collectPermissions } from "./collectPermissions";
import { schemaAsSeenBy } from "./schemaAsSeen";
import type { ResolvedAccess } from "./resolveAccess";

const { s } = initVal();

function holding(...permissions: string[]): ResolvedAccess {
  return {
    kind: "restricted",
    permissions: new Set(permissions),
    locales: null,
  };
}

describe(".allow() on the wire", () => {
  test("a list that restricts nothing serializes as if .allow() was never called", () => {
    expect(s.array(s.string())["executeSerialize"]()).not.toHaveProperty(
      "allow",
    );
    expect(s.record(s.string())["executeSerialize"]()).not.toHaveProperty(
      "allow",
    );
    expect(
      s
        .array(s.string())
        .allow({ add: true, delete: true })
        ["executeSerialize"](),
    ).toStrictEqual(s.array(s.string())["executeSerialize"]());
    expect(s.record(s.string()).allow({})["executeSerialize"]()).toStrictEqual(
      s.record(s.string())["executeSerialize"](),
    );
  });

  test("only what is not for everyone is written", () => {
    expect(
      s
        .array(s.string())
        .allow({ add: "steps:add", delete: false })
        ["executeSerialize"]().allow,
    ).toStrictEqual({ add: "steps:add", delete: false });
    expect(
      s
        .record(s.string())
        .allow({ add: true, delete: false })
        ["executeSerialize"]().allow,
    ).toStrictEqual({ delete: false });
  });

  test("each key is its own setting, and the last call wins for it", () => {
    expect(mergeAllow({ add: false }, { delete: false })).toStrictEqual({
      add: false,
      delete: false,
    });
    expect(
      mergeAllow({ add: false, delete: "a:b" }, { add: true }),
    ).toStrictEqual({ delete: "a:b" });
    expect(mergeAllow({ add: false }, { add: true })).toBeUndefined();
    expect(mergeAllow(undefined, { add: "" })).toStrictEqual({ add: false });
  });

  test("every other call on the chain keeps it", () => {
    const allow = { add: false, delete: "x:delete" } as const;
    const array = s
      .array(s.string())
      .allow(allow)
      .describe("d")
      .validate(() => false)
      .nullable()
      .readonly({ unless: "x:edit" })
      .hidden({ unless: "x:see" })
      .preview(() => ({ title: "t" }))
      .render({ as: "inline" });
    expect(array["executeSerialize"]().allow).toStrictEqual(allow);
    const record = s
      .record(s.string())
      .allow(allow)
      .describe("d")
      .validate(() => false)
      .nullable()
      .readonly({ unless: "x:edit" })
      .hidden({ unless: "x:see" })
      .preview(() => ({ title: "t" }))
      .render({ as: "inline" });
    expect(record["executeSerialize"]().allow).toStrictEqual(allow);
    expect(
      s.record(s.string()).allow(allow).jsonValues()["executeSerialize"]()
        .allow,
    ).toStrictEqual(allow);
    expect(
      s
        .imagedir("/public/val/images", { accept: "image/*" })
        .allow(allow)
        .remote()
        ["executeSerialize"]().allow,
    ).toStrictEqual(allow);
  });

  test("it can come before .external() and after it", () => {
    const allow = { add: "videos:add", delete: false } as const;
    expect(
      s
        .record(s.string())
        .external("videos", "public")
        .allow(allow)
        ["executeSerialize"](),
    ).toStrictEqual(
      s
        .record(s.string())
        .allow(allow)
        .external("videos", "public")
        ["executeSerialize"](),
    );
  });

  test("it survives a round trip through the serialized schema", () => {
    const serialized = s
      .record(s.array(s.string()).allow({ add: false }))
      .allow({ delete: "x:delete" })
      ["executeSerialize"]();
    const back = deserializeSchema(serialized)["executeSerialize"]();
    expect(back).toMatchObject({
      allow: { delete: "x:delete" },
      item: { allow: { add: false } },
    });
  });
});

describe(".allow() for one person", () => {
  const schema = s
    .record(s.array(s.string()).allow({ add: "steps:add" }))
    .allow({ add: false, delete: "guides:delete" })
    ["executeSerialize"]();

  test("a permission they lack is not allowed, one they hold is", () => {
    const without = schemaAsSeenBy(schema, holding("steps:add"));
    expect(without).toMatchObject({
      allow: { add: false, delete: false },
      item: { allow: { add: "steps:add" } },
    });
    const holder = schemaAsSeenBy(schema, holding("guides:delete"));
    expect(holder).toMatchObject({
      allow: { add: false, delete: "guides:delete" },
      item: { allow: { add: false } },
    });
  });

  test("nothing moves when they hold everything, or access is unrestricted", () => {
    expect(schemaAsSeenBy(schema, holding("guides:delete", "steps:add"))).toBe(
      schema,
    );
    expect(schemaAsSeenBy(schema, { kind: "unrestricted" })).toBe(schema);
  });

  test("a restriction is the list's own: it does not reach a list inside an entry", () => {
    const outer = s
      .array(s.object({ tags: s.array(s.string()) }))
      .allow({ delete: "x:delete" })
      ["executeSerialize"]();
    const seen = schemaAsSeenBy(outer, holding());
    if (seen.type !== "array") throw new Error("Expected an array");
    expect(mayDeleteEntries(seen)).toBe(false);
    expect(seen.item).toBe(outer.item);
  });

  test("renaming takes both, and read-only turns off all of it", () => {
    expect(mayRenameEntries({})).toBe(true);
    expect(mayRenameEntries({ allow: { add: false } })).toBe(false);
    expect(mayRenameEntries({ allow: { delete: false } })).toBe(false);
    expect(mayRenameEntries({ allow: { add: "a:b", delete: "c:d" } })).toBe(
      true,
    );
    expect(mayAddEntries({ readonly: true })).toBe(false);
    expect(mayDeleteEntries({ readonly: true })).toBe(false);
    expect(mayAddEntries({ allow: { delete: false } })).toBe(true);
  });

  test("a permission named only in .allow() is one the project has", () => {
    const { project, undefinedVal } = collectPermissions({
      "/guides.val.ts": schema,
      "/typo.val.ts": s
        .array(s.string())
        .allow({ add: "val:typo", delete: "val:publish" })
        ["executeSerialize"](),
    });
    expect([...project]).toStrictEqual([
      [
        "guides:delete",
        [
          {
            moduleFilePath: "/guides.val.ts",
            schemaPath: [],
            annotation: "delete",
          },
        ],
      ],
      [
        "steps:add",
        [
          {
            moduleFilePath: "/guides.val.ts",
            schemaPath: ["*"],
            annotation: "add",
          },
        ],
      ],
    ]);
    expect([...undefinedVal.keys()]).toStrictEqual(["val:typo"]);
  });
});
