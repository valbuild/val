import type { SettingsSource } from "../source/settings";
import { withImplied } from "./permissions";
import {
  AccessIdentity,
  anyoneCanWriteSettings,
  canDiscard,
  holdersOf,
  canWrite,
  hasPermission,
  isAccessInEffect,
  localeLevel,
  resolveAccess,
} from "./resolveAccess";

const ola: AccessIdentity = {
  kind: "user",
  profileId: "usr_ola",
  email: "ola@company.com",
};
const anna: AccessIdentity = {
  kind: "user",
  profileId: "usr_anna",
  email: "anna@company.com",
};

/** The example from the plan: everyone proposes, a few edit main. */
const settings: SettingsSource = {
  access: {
    roles: {
      contributor: ["val:proposal:write", "val:assistant:use"],
      translator: ["val:main:write"],
      publisher: ["val:publish", "val:proposal:merge"],
      admin: ["val:settings:write"],
      finance: ["pricing:edit"],
    },
    members: {
      usr_ola: {
        roles: ["translator"],
        locales: { "en-US": "read", "nb-NO": "write", "fr-FR": null },
      },
      "Erik@Company.com": { roles: ["publisher", "admin"] },
    },
    default: ["contributor"],
  },
};

function permissions(access: ReturnType<typeof resolveAccess>): string[] {
  return access.kind === "unrestricted"
    ? ["*"]
    : [...access.permissions].sort();
}

describe("resolveAccess", () => {
  test("a project that has said nothing leaves everyone with everything", () => {
    expect(resolveAccess(undefined, anna)).toEqual({ kind: "unrestricted" });
    expect(resolveAccess({}, anna)).toEqual({ kind: "unrestricted" });
    expect(resolveAccess({ access: {} }, anna)).toEqual({
      kind: "unrestricted",
    });
    // What the Studio leaves when it creates the section: nothing said yet.
    expect(
      resolveAccess(
        { access: { roles: null, members: null, default: null } },
        anna,
      ),
    ).toEqual({ kind: "unrestricted" });
  });

  test("local development has every permission, whatever the settings say", () => {
    expect(resolveAccess(settings, { kind: "local" })).toEqual({
      kind: "unrestricted",
    });
  });

  test("an unlisted person gets default's roles and nothing else", () => {
    expect(permissions(resolveAccess(settings, anna))).toEqual([
      "val:assistant:use",
      "val:proposal:write",
    ]);
  });

  test("a member's own roles are added to default's, never instead of them", () => {
    expect(permissions(resolveAccess(settings, ola))).toEqual([
      "val:assistant:use",
      "val:main:write",
      "val:proposal:write",
    ]);
  });

  test("an email key matches regardless of case", () => {
    const erik: AccessIdentity = {
      kind: "user",
      profileId: "usr_erik",
      email: "erik@company.com",
    };
    expect(permissions(resolveAccess(settings, erik))).toEqual([
      "val:assistant:use",
      "val:proposal:merge",
      "val:proposal:write",
      "val:publish",
      "val:settings:read",
      "val:settings:write",
    ]);
  });

  test("a person listed by id and by email holds both entries' roles", () => {
    const both: SettingsSource = {
      access: {
        roles: { a: ["val:publish"], b: ["pricing:edit"] },
        members: {
          usr_ola: { roles: ["a"] },
          "ola@company.com": { roles: ["b"] },
        },
      },
    };
    expect(permissions(resolveAccess(both, ola))).toEqual([
      "pricing:edit",
      "val:publish",
    ]);
  });

  test("default: [] is a statement: nobody unlisted may do anything", () => {
    const none: SettingsSource = {
      access: { roles: { admin: ["val:settings:write"] }, default: [] },
    };
    expect(permissions(resolveAccess(none, anna))).toEqual([]);
  });

  test("an unknown role grants nothing, and does not throw", () => {
    const odd: SettingsSource = {
      access: { roles: {}, default: ["ghost", "constructor", "toString"] },
    };
    expect(permissions(resolveAccess(odd, anna))).toEqual([]);
  });
});

describe("implications", () => {
  test("Val's own permissions bring what they imply", () => {
    expect([...withImplied(["val:settings:write"])].sort()).toEqual([
      "val:settings:read",
      "val:settings:write",
    ]);
    expect([...withImplied(["val:main:write"])].sort()).toEqual([
      "val:main:write",
      "val:proposal:write",
    ]);
    expect([...withImplied(["val:assistant:code-mode"])].sort()).toEqual([
      "val:assistant:code-mode",
      "val:assistant:use",
      "val:proposal:write",
    ]);
  });

  test("a project's permissions imply nothing: Val does not read their names", () => {
    expect([...withImplied(["seo:edit"])]).toEqual(["seo:edit"]);
  });
});

describe("locale scope", () => {
  const olaAccess = resolveAccess(settings, ola);

  test("an unscoped person writes every language", () => {
    const annaAccess = resolveAccess(settings, anna);
    expect(localeLevel(annaAccess, "fr-FR")).toBe("write");
    expect(localeLevel(annaAccess, null)).toBe("write");
  });

  test("a scoped member has one level per language", () => {
    expect(localeLevel(olaAccess, "nb-NO")).toBe("write");
    expect(localeLevel(olaAccess, "en-US")).toBe("read");
    expect(localeLevel(olaAccess, "fr-FR")).toBe(null);
  });

  test("a language missing from the record is no access", () => {
    expect(localeLevel(olaAccess, "de-DE")).toBe(null);
  });

  test("content in no language is read-only for a scoped member", () => {
    expect(localeLevel(olaAccess, null)).toBe("read");
    expect(canWrite(olaAccess, "main", null)).toBe(false);
  });

  test("an unscoped entry wins over a scoped one for the same person", () => {
    const both: SettingsSource = {
      access: {
        roles: { t: ["val:main:write"] },
        members: {
          usr_ola: { roles: ["t"], locales: { "nb-NO": "write" } },
          "ola@company.com": { roles: ["t"] },
        },
      },
    };
    expect(localeLevel(resolveAccess(both, ola), "fr-FR")).toBe("write");
  });

  test("two scoped entries give each language its highest level", () => {
    const both: SettingsSource = {
      access: {
        roles: { t: ["val:main:write"] },
        members: {
          usr_ola: {
            roles: ["t"],
            locales: { "nb-NO": "write", "en-US": null },
          },
          "ola@company.com": {
            locales: { "nb-NO": "read", "en-US": "read" },
          },
        },
      },
    };
    const access = resolveAccess(both, ola);
    expect(localeLevel(access, "nb-NO")).toBe("write");
    expect(localeLevel(access, "en-US")).toBe("read");
  });
});

describe("writing and discarding", () => {
  test("writing needs the permission AND the language", () => {
    const olaAccess = resolveAccess(settings, ola);
    expect(canWrite(olaAccess, "main", "nb-NO")).toBe(true);
    expect(canWrite(olaAccess, "main", "en-US")).toBe(false);
    expect(canWrite(olaAccess, "proposal", "nb-NO")).toBe(true);
  });

  test("val:proposal:write gives nothing on main", () => {
    const annaAccess = resolveAccess(settings, anna);
    expect(canWrite(annaAccess, "proposal", "en-US")).toBe(true);
    expect(canWrite(annaAccess, "main", "en-US")).toBe(false);
  });

  test("discard follows who may change or ship, never the language", () => {
    const annaAccess = resolveAccess(settings, anna);
    expect(canDiscard(annaAccess, "proposal")).toBe(true);
    expect(canDiscard(annaAccess, "main")).toBe(false);

    const shipper: SettingsSource = {
      access: { roles: { p: ["val:publish"] }, default: ["p"] },
    };
    expect(canDiscard(resolveAccess(shipper, anna), "main")).toBe(true);

    const merger: SettingsSource = {
      access: { roles: { m: ["val:proposal:merge"] }, default: ["m"] },
    };
    expect(canDiscard(resolveAccess(merger, anna), "proposal")).toBe(true);
  });

  test("unrestricted may do anything", () => {
    const all = resolveAccess(undefined, anna);
    expect(hasPermission(all, "seo:edit")).toBe(true);
    expect(canWrite(all, "main", "fr-FR")).toBe(true);
    expect(canDiscard(all, "main")).toBe(true);
  });
});

describe("isAccessInEffect and anyoneCanWriteSettings", () => {
  test("any key set is a statement; all unset is not", () => {
    expect(isAccessInEffect(undefined)).toBe(false);
    expect(isAccessInEffect({})).toBe(false);
    expect(isAccessInEffect({ default: [] })).toBe(true);
    expect(isAccessInEffect({ roles: {} })).toBe(true);
  });

  test("someone can change settings through a member's roles", () => {
    expect(anyoneCanWriteSettings(settings.access ?? {})).toBe(true);
  });

  test("default granting it means everyone can", () => {
    expect(
      anyoneCanWriteSettings({
        roles: { admin: ["val:settings:write"] },
        default: ["admin"],
      }),
    ).toBe(true);
  });

  test("roles defined and nobody holding settings:write is a lockout", () => {
    expect(
      anyoneCanWriteSettings({
        roles: { editor: ["val:main:write"], admin: ["val:settings:write"] },
        members: { usr_ola: { roles: ["editor"] } },
        default: ["editor"],
      }),
    ).toBe(false);
  });

  test("a section that says nothing cannot lock anyone out", () => {
    expect(anyoneCanWriteSettings({})).toBe(true);
  });
});

describe("holdersOf", () => {
  test("names the members whose roles grant it", () => {
    expect(holdersOf(settings.access, "val:settings:write")).toEqual([
      "Erik@Company.com",
    ]);
    expect(holdersOf(settings.access, "val:main:write")).toEqual(["usr_ola"]);
  });

  test("default granting it is everyone, and so is saying nothing", () => {
    expect(holdersOf(settings.access, "val:proposal:write")).toBe("everyone");
    expect(holdersOf(undefined, "val:publish")).toBe("everyone");
  });

  test("a permission nobody holds names nobody", () => {
    expect(holdersOf(settings.access, "seo:edit")).toEqual([]);
  });
});
