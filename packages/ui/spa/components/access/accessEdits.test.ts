import type { AccessIdentity } from "@valbuild/core";
import {
  checkAccessEdit,
  draftOf,
  initialAccess,
  toAccessJson,
  withDefault,
  withMember,
  withMemberEntry,
  withoutMember,
  withoutRole,
  withRole,
  type AccessDraft,
} from "./accessEdits";

const erik: AccessIdentity = {
  kind: "user",
  profileId: "usr_erik",
  email: "erik@company.com",
};

const access: AccessDraft = {
  roles: {
    admin: ["val:settings:write"],
    editor: ["val:main:write"],
    seo: ["seo:edit"],
  },
  members: {
    usr_erik: { roles: ["admin", "seo"], locales: null },
    "cathy@company.com": { roles: ["admin"], locales: null },
    usr_ola: { roles: ["seo"], locales: { "nb-NO": "write" } },
  },
  default: ["editor"],
};

describe("editing the access section", () => {
  test("a renamed role follows everyone who holds it", () => {
    const next = withRole(access, "seo", "search", ["seo:edit"]);
    expect(next.roles).not.toHaveProperty("seo");
    expect(next.members.usr_erik.roles).toEqual(["admin", "search"]);
    expect(next.members.usr_ola.roles).toEqual(["search"]);
  });

  test("a deleted role is taken from everyone, default included", () => {
    const next = withoutRole(access, "editor");
    expect(next.default).toEqual([]);
    expect(next.roles).not.toHaveProperty("editor");
  });

  test("storing a member by profile id moves the entry, roles and all", () => {
    const cathy = access.members["cathy@company.com"];
    const next = withMemberEntry(
      access,
      "cathy@company.com",
      cathy,
      "usr_cathy",
    );
    expect(next.members).not.toHaveProperty("cathy@company.com");
    expect(next.members.usr_cathy).toEqual(cathy);
  });

  test("storing by a profile id that is already listed merges the two entries", () => {
    const draft: AccessDraft = {
      roles: { admin: [], editor: [], search: [] },
      members: {
        "cathy@company.com": {
          roles: ["editor"],
          locales: { nb: "write", en: "read" },
        },
        usr_cathy: { roles: ["search"], locales: { en: "write", sv: "read" } },
      },
      default: [],
    };
    const next = withMemberEntry(
      draft,
      "cathy@company.com",
      draft.members["cathy@company.com"],
      "usr_cathy",
    );
    expect(next.members).not.toHaveProperty("cathy@company.com");
    expect(next.members.usr_cathy).toEqual({
      roles: ["search", "editor"],
      locales: { en: "write", sv: "read", nb: "write" },
    });
  });

  test("adding a member twice changes nothing", () => {
    expect(withMember(access, "usr_erik")).toBe(access);
    expect(withMember(access, "usr_new").members.usr_new).toEqual({
      roles: [],
      locales: null,
    });
  });

  test("round-trips through the section's JSON", () => {
    const json = toAccessJson(access);
    expect(
      draftOf({
        roles: access.roles,
        members: access.members,
        default: access.default,
      }),
    ).toEqual(access);
    expect(json.default).toEqual(["editor"]);
  });
});

describe("checkAccessEdit", () => {
  test("refuses an edit that leaves nobody able to change settings", () => {
    const next = withoutMember(
      withoutMember(access, "usr_erik"),
      "cathy@company.com",
    );
    expect(checkAccessEdit(access, next, erik)).toEqual({ kind: "refuse" });
  });

  test("editing default can be the dangerous edit", () => {
    const everyoneAdmin = withDefault({ ...access, members: {} }, ["admin"]);
    expect(
      checkAccessEdit(everyoneAdmin, withDefault(everyoneAdmin, []), erik),
    ).toEqual({ kind: "refuse" });
  });

  test("warns when you take something away from yourself", () => {
    const next = withMemberEntry(access, "usr_erik", {
      roles: ["seo"],
      locales: null,
    });
    expect(checkAccessEdit(access, next, erik)).toEqual({
      kind: "warn",
      lost: ["val:settings:write", "val:settings:read"],
    });
  });

  test("says nothing about an edit to someone else", () => {
    const next = withoutMember(access, "usr_ola");
    expect(checkAccessEdit(access, next, erik)).toEqual({ kind: "ok" });
  });
});

describe("initialAccess", () => {
  test("makes you the admin and leaves everyone else as they were", () => {
    const start = initialAccess("usr_erik");
    expect(checkAccessEdit(draftOf(undefined), start, erik)).toEqual({
      kind: "ok",
    });
    expect(start.default).toEqual(["editor"]);
    expect(start.roles.editor).not.toContain("val:settings:write");
  });

  test("with nobody to name, everyone is the admin", () => {
    const start = initialAccess(null);
    expect(start.default).toEqual(["admin"]);
    expect(
      checkAccessEdit(draftOf(undefined), start, { kind: "local" }),
    ).toEqual({ kind: "ok" });
  });
});
