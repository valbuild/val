import {
  initVal,
  resolveAccess,
  type ModuleFilePath,
  type SerializedSchema,
} from "@valbuild/core";
import { UNRESTRICTED_ACCESS, accessViewOf } from "./useAccess";

const { s } = initVal();

const PAGE = "/page.val.ts" as ModuleFilePath;
const PLAIN = "/plain.val.ts" as ModuleFilePath;

const schemas: Record<ModuleFilePath, SerializedSchema> = {
  [PAGE]: s
    .object({ price: s.number().readonly({ unless: "pricing:edit" }) })
    ["executeSerialize"](),
  [PLAIN]: s.object({ title: s.string() })["executeSerialize"](),
};

const anna = resolveAccess(
  {
    access: { roles: { editor: ["val:main:write"] }, default: ["editor"] },
  },
  { kind: "user", profileId: "usr_anna", email: null },
);

describe("accessViewOf", () => {
  test("unrestricted hands every schema back untouched", () => {
    expect(UNRESTRICTED_ACCESS.asSeenAll(schemas)).toBe(schemas);
    expect(UNRESTRICTED_ACCESS.asSeen(schemas[PAGE])).toBe(schemas[PAGE]);
  });

  test("the same schema gives the same object, so readers see nothing move", () => {
    const studio = accessViewOf(anna, "main");
    expect(studio.asSeen(schemas[PAGE])).toBe(studio.asSeen(schemas[PAGE]));
    expect(studio.asSeenAll(schemas)).toBe(studio.asSeenAll(schemas));
  });

  test("a module access does not touch is the store's own object", () => {
    const seen = accessViewOf(anna, "main").asSeenAll(schemas);
    expect(seen).not.toBe(schemas);
    expect(seen[PLAIN]).toBe(schemas[PLAIN]);
    expect(seen[PAGE]).not.toBe(schemas[PAGE]);
  });

  test("a record that access leaves alone is the store's own record", () => {
    const plainOnly = { [PLAIN]: schemas[PLAIN] };
    expect(accessViewOf(anna, "main").asSeenAll(plainOnly)).toBe(plainOnly);
  });
});
