import { initVal } from "../initVal";
import type { SerializedSchema } from "../schema";
import type { SettingsSource } from "../source/settings";
import { resolveAccess } from "./resolveAccess";
import { schemaAsSeenBy } from "./schemaAsSeen";

const { s } = initVal();

const settings: SettingsSource = {
  access: {
    roles: { seo: ["seo:edit"], finance: ["pricing:edit"] },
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

const page = s
  .object({
    title: s.string(),
    price: s.number().readonly({ unless: "pricing:edit" }),
    seo: s
      .object({
        metaDescription: s.string(),
        canonical: s.string().readonly(),
      })
      .hidden({ unless: "seo:edit" }),
    sections: s
      .array(
        s.discriminatedUnion(
          "type",
          s.object({ type: s.literal("hero"), heading: s.string() }),
        ),
      )
      .readonly({ unless: "pricing:edit" }),
    internal: s.string().hidden(),
  })
  ["executeSerialize"]();

function item(schema: SerializedSchema, key: string): SerializedSchema {
  if (schema.type !== "object") throw new Error("not an object");
  return schema.items[key];
}

describe("schemaAsSeenBy", () => {
  test("unrestricted access gets the schema itself back", () => {
    expect(schemaAsSeenBy(page, unrestricted)).toBe(page);
  });

  test("an unless you do not satisfy becomes the plain flag", () => {
    const seen = schemaAsSeenBy(page, anna);
    expect(item(seen, "price")).toMatchObject({
      readonly: true,
      readonlyUnless: ["pricing:edit"],
    });
    expect(item(seen, "seo")).toMatchObject({ hidden: true });
  });

  test("one you satisfy stays as it was, by identity", () => {
    const seen = schemaAsSeenBy(page, siri);
    expect(item(seen, "seo")).toBe(item(page, "seo"));
    expect(item(seen, "title")).toBe(item(page, "title"));
  });

  test("hidden from you is read-only for you, and so is everything inside", () => {
    const seo = item(schemaAsSeenBy(page, anna), "seo");
    expect(seo).toMatchObject({ hidden: true, readonly: true });
    expect(item(seo, "metaDescription")).toMatchObject({
      hidden: false,
      readonly: true,
      readonlyUnless: ["seo:edit"],
    });
  });

  test("a plain readonly inside keeps saying it for everyone", () => {
    const seo = item(schemaAsSeenBy(page, anna), "seo");
    const canonical = item(seo, "canonical");
    expect(canonical.readonly).toBe(true);
    expect(canonical.readonlyUnless).toBeUndefined();
  });

  test("a restricted container reaches through arrays and union variants", () => {
    const sections = item(schemaAsSeenBy(page, anna), "sections");
    if (sections.type !== "array") throw new Error("not an array");
    const union = sections.item;
    if (union.type !== "discriminated-union") throw new Error("not a union");
    expect(item(union.items[0], "heading")).toMatchObject({
      readonly: true,
      readonlyUnless: ["pricing:edit"],
    });
  });

  test("a plain hidden is left alone, and does not travel", () => {
    const seen = schemaAsSeenBy(page, anna);
    expect(item(seen, "internal")).toBe(item(page, "internal"));
  });

  test("a module root hidden from you leaves the nav, not its fields", () => {
    const module = s
      .object({ title: s.string() })
      .hidden({ unless: "seo:edit" })
      ["executeSerialize"]();
    const seen = schemaAsSeenBy(module, anna);
    expect(seen).toMatchObject({ hidden: true, readonly: false });
    expect(item(seen, "title")).toBe(item(module, "title"));
  });

  test("without the permission to write where you are, every field is read-only", () => {
    const contributor = resolveAccess(
      {
        access: {
          roles: { contributor: ["val:proposal:write"] },
          default: ["contributor"],
        },
      },
      { kind: "user", profileId: "usr_anna", email: null },
    );
    const onMain = schemaAsSeenBy(page, contributor, "main");
    expect(onMain).toMatchObject({
      readonly: true,
      readonlyUnless: ["val:main:write"],
    });
    expect(item(onMain, "title")).toMatchObject({
      readonly: true,
      readonlyUnless: ["val:main:write"],
    });
    // A field's own restriction names its own permission first, and keeps
    // where-you-are's: it needs both.
    expect(item(onMain, "price")).toMatchObject({
      readonlyUnless: ["pricing:edit", "val:main:write"],
    });
    // A module root's own restriction does not hide where-you-are's, which
    // is what the page's "Propose your changes" note reads.
    const lockedRoot = s
      .object({ title: s.string() })
      .readonly({ unless: "pricing:edit" })
      ["executeSerialize"]();
    expect(schemaAsSeenBy(lockedRoot, contributor, "main")).toMatchObject({
      readonly: true,
      readonlyUnless: ["pricing:edit", "val:main:write"],
    });
    const inProposal = schemaAsSeenBy(page, contributor, "proposal");
    expect(item(inProposal, "title").readonly).toBe(false);
  });

  test("the settings module is written with val:settings:write, anywhere", () => {
    const settingsSchema = s.settings()["executeSerialize"]();
    const editor = resolveAccess(
      { access: { roles: { e: ["val:main:write"] }, default: ["e"] } },
      { kind: "user", profileId: "usr_anna", email: null },
    );
    expect(schemaAsSeenBy(settingsSchema, editor, "main")).toMatchObject({
      readonly: true,
      readonlyUnless: ["val:settings:write"],
    });
    const admin = resolveAccess(
      { access: { roles: { a: ["val:settings:write"] }, default: ["a"] } },
      { kind: "user", profileId: "usr_anna", email: null },
    );
    expect(schemaAsSeenBy(settingsSchema, admin, "proposal")).toBe(
      settingsSchema,
    );
  });

  test("settings leave the nav for someone who may not see them", () => {
    const settingsSchema = s.settings()["executeSerialize"]();
    expect(schemaAsSeenBy(settingsSchema, anna, "main")).toMatchObject({
      hidden: true,
      hiddenUnless: ["val:settings:read"],
      readonly: true,
    });
  });

  test("the same schema and access give equal answers", () => {
    expect(schemaAsSeenBy(page, anna)).toEqual(schemaAsSeenBy(page, anna));
  });
});
