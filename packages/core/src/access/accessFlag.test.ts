import { initVal } from "../initVal";
import { deserializeSchema } from "../schema/deserialize";
import type { Schema } from "../schema";
import type { SelectorSource } from "../selector";
import {
  AccessFlag,
  accessFlagApplies,
  accessFlagOf,
  serializeAccessFlags,
  toAccessFlag,
} from "./accessFlag";
import { resolveAccess } from "./resolveAccess";

const { s, c } = initVal();

function serialize(schema: Schema<SelectorSource>) {
  return schema["executeSerialize"]();
}

describe("hidden({ unless }) and readonly({ unless })", () => {
  test("a plain flag serializes exactly as it did before", () => {
    expect(serialize(s.string().hidden())).toEqual(
      serialize(s.string().hidden(true)),
    );
    const plain = serialize(s.string().hidden().readonly());
    expect(plain).toMatchObject({ hidden: true, readonly: true });
    expect(plain).not.toHaveProperty("hiddenUnless");
    expect(plain).not.toHaveProperty("readonlyUnless");
  });

  test("unless goes beside the flag, and the flag itself says false", () => {
    // Every reader that tests `schema.hidden` is then right about the fields
    // hidden from everyone, and shows this one until it resolves access.
    expect(serialize(s.string().hidden({ unless: "seo:edit" }))).toMatchObject({
      hidden: false,
      hiddenUnless: ["seo:edit"],
    });
    expect(
      serialize(s.number().readonly({ unless: ["pricing:edit", "admin:x"] })),
    ).toMatchObject({
      readonly: false,
      readonlyUnless: ["pricing:edit", "admin:x"],
    });
  });

  test("the last call on one field wins", () => {
    expect(
      serialize(s.string().hidden().hidden({ unless: "a" })),
    ).toMatchObject({ hidden: false, hiddenUnless: ["a"] });
    expect(
      serialize(s.string().hidden({ unless: "a" }).hidden({ unless: "b" })),
    ).toMatchObject({ hiddenUnless: ["b"] });
    const cleared = serialize(s.string().hidden({ unless: "a" }).hidden(false));
    expect(cleared.hidden).toBe(false);
    expect(cleared).not.toHaveProperty("hiddenUnless");
  });

  test("other builder calls keep the flag", () => {
    expect(
      serialize(s.string().hidden({ unless: "a" }).maxLength(3).nullable()),
    ).toMatchObject({ hiddenUnless: ["a"] });
    expect(
      serialize(s.string().nullable().readonly({ unless: "b" })),
    ).toMatchObject({ readonlyUnless: ["b"] });
  });

  test("a repeated permission is stored once, and none at all means everyone", () => {
    expect(toAccessFlag({ unless: ["a", "a", "b"] })).toEqual({
      unless: ["a", "b"],
    });
    expect(toAccessFlag({ unless: [] })).toBe(true);
  });

  test("every kind of schema takes it, and it survives a round trip", () => {
    const pages = c.define(
      "/pages.val.ts",
      s.record(s.object({ title: s.string() })),
      {},
    );
    const flagged: Schema<SelectorSource>[] = [
      s.string(),
      s.number(),
      s.boolean(),
      s.date(),
      s.datetime(),
      s.color(),
      s.literal("a"),
      s.enum("a", "b"),
      s.locale(),
      s.route(),
      s.richtext({}),
      s.image(),
      s.file(),
      s.video(),
      s.keyOf(pages),
      s.view(pages),
      s.array(s.string()),
      s.object({ a: s.string() }),
      s.record(s.string()),
      s.discriminatedUnion(
        "type",
        s.object({ type: s.literal("a"), x: s.string() }),
      ),
    ].map((schema) =>
      schema.hidden({ unless: "seo:edit" }).readonly({ unless: "seo:write" }),
    );
    for (const schema of flagged) {
      const serialized = serialize(schema);
      expect(serialized).toMatchObject({
        hidden: false,
        readonly: false,
        hiddenUnless: ["seo:edit"],
        readonlyUnless: ["seo:write"],
      });
      expect(serialize(deserializeSchema(serialized))).toEqual(serialized);
    }
  });

  test("a record read-only unless a permission stays writable for the adapter", () => {
    // A type-level fact as much as a runtime one: someone can write, so an
    // `.external()` adapter has to implement writes.
    const record = s.record(s.string()).readonly({ unless: "x:edit" });
    expect(serialize(record)).toMatchObject({ readonlyUnless: ["x:edit"] });
  });
});

describe("accessFlagOf and serializeAccessFlags", () => {
  test("are each other's inverse", () => {
    const flags: AccessFlag[] = [true, false, { unless: ["a", "b"] }];
    for (const flag of flags) {
      const wire = serializeAccessFlags(flag, flag);
      expect(accessFlagOf(wire, "hidden")).toEqual(flag);
      expect(accessFlagOf(wire, "readonly")).toEqual(flag);
    }
  });

  test("an older schema with no unless reads as its boolean", () => {
    expect(accessFlagOf({ hidden: true }, "hidden")).toBe(true);
    expect(accessFlagOf({}, "readonly")).toBe(false);
  });
});

describe("accessFlagApplies", () => {
  const settings = {
    access: {
      roles: { seo: ["seo:edit"] },
      members: { usr_siri: { roles: ["seo"] } },
      default: [],
    },
  };
  const siri = resolveAccess(settings, {
    kind: "user",
    profileId: "usr_siri",
    email: null,
  });
  const anna = resolveAccess(settings, {
    kind: "user",
    profileId: "usr_anna",
    email: null,
  });
  const unrestricted = resolveAccess(undefined, {
    kind: "user",
    profileId: "usr_anna",
    email: null,
  });

  test("a plain flag is the same for everyone", () => {
    expect(accessFlagApplies(true, siri)).toBe(true);
    expect(accessFlagApplies(false, anna)).toBe(false);
  });

  test("unless lifts the flag for holders of any one permission", () => {
    expect(accessFlagApplies({ unless: ["seo:edit"] }, siri)).toBe(false);
    expect(accessFlagApplies({ unless: ["seo:edit"] }, anna)).toBe(true);
    expect(accessFlagApplies({ unless: ["other", "seo:edit"] }, siri)).toBe(
      false,
    );
  });

  test("a project that has said nothing about access passes every unless", () => {
    expect(accessFlagApplies({ unless: ["seo:edit"] }, unrestricted)).toBe(
      false,
    );
    expect(accessFlagApplies(true, unrestricted)).toBe(true);
  });
});
