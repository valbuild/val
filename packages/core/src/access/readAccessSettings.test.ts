import { readAccessSettings } from "./readAccessSettings";
import { AccessIdentity, localeLevel, resolveAccess } from "./resolveAccess";

const anna: AccessIdentity = {
  kind: "user",
  profileId: "usr_anna",
  email: "anna@company.com",
};

describe("readAccessSettings", () => {
  test("no section is undefined, which resolves to everything", () => {
    expect(readAccessSettings(undefined)).toBeUndefined();
    expect(readAccessSettings({ locales: {} })).toBeUndefined();
    expect(readAccessSettings({ access: "nope" })).toBeUndefined();
  });

  test("a well-formed section reads back as itself", () => {
    const access = {
      roles: { editor: ["val:main:write"] },
      members: {
        usr_anna: { roles: ["editor"], locales: { "nb-NO": "write" } },
      },
      default: [],
    };
    expect(readAccessSettings({ access })).toEqual(access);
  });

  test("what is malformed grants nothing, and does not throw", () => {
    const access = readAccessSettings({
      access: {
        roles: { editor: ["val:main:write", 3], odd: "val:publish" },
        members: { usr_anna: "editor", "anna@company.com": { roles: [null] } },
        default: ["editor", { role: "x" }],
      },
    });
    expect(access).toEqual({
      roles: { editor: ["val:main:write"] },
      members: { "anna@company.com": { roles: [], locales: null } },
      default: ["editor"],
    });
    const resolved = resolveAccess({ access }, anna);
    expect(resolved.kind === "restricted" && [...resolved.permissions]).toEqual(
      ["val:main:write", "val:proposal:write"],
    );
  });

  test("an unknown level is no access to that language", () => {
    const access = readAccessSettings({
      access: {
        members: {
          usr_anna: { locales: { "nb-NO": "edit", "en-US": "read" } },
        },
      },
    });
    const resolved = resolveAccess({ access }, anna);
    expect(localeLevel(resolved, "nb-NO")).toBe(null);
    expect(localeLevel(resolved, "en-US")).toBe("read");
  });
});
