import {
  Internal,
  initVal,
  resolveAccess,
  type Json,
  type ModuleFilePath,
  type SerializedSchema,
  type SourcePath,
} from "@valbuild/core";
import { accessViewOf } from "../hooks/useAccess";
import {
  isAtOrBelow,
  isHiddenAt,
  lockAlong,
  lockedReasonAt,
  partitionLockedErrors,
} from "./lockedErrors";

const { c, s } = initVal();

const section = s.discriminatedUnion(
  "type",
  s.object({
    type: s.literal("video"),
    title: s.string(),
    youtubeId: s.string().hidden(),
  }),
  s.object({
    type: s.literal("text"),
    title: s.string(),
    youtubeId: s.string(),
  }),
);

const page = c.define(
  "/page.val.ts",
  s
    .object({
      title: s.string(),
      code: s.string().readonly(),
      price: s.string().readonly({ unless: "pricing:edit" }),
      seo: s
        .object({ slug: s.string().readonly({ unless: "seo:slug" }) })
        .hidden({ unless: "seo:edit" }),
      tags: s.array(s.string()).readonly(),
      sections: s.array(section),
    })
    // On a module, `hidden` takes it out of the nav and nothing else.
    .hidden(),
  {
    title: "Title",
    code: "abc",
    price: "1",
    seo: { slug: "slug" },
    tags: ["a"],
    sections: [
      { type: "video", title: "A", youtubeId: "abc" },
      { type: "text", title: "B", youtubeId: "def" },
    ],
  },
);

const PAGE = "/page.val.ts" as ModuleFilePath;
const schema: SerializedSchema =
  Internal.getSchema(page)!["executeSerialize"]();
const schemas = { [PAGE]: schema };
const sources: Record<ModuleFilePath, Json> = {
  [PAGE]: Internal.getSource(page),
};

function pathOf(...parts: (string | number)[]): SourcePath {
  return Internal.joinModuleFilePathAndModulePath(
    PAGE,
    Internal.patchPathToModulePath(parts.map(String)),
  );
}

function restricted(permissions: string[]) {
  return accessViewOf(
    resolveAccess(
      {
        access: {
          roles: { r: ["val:main:write", "val:publish", ...permissions] },
          members: { usr_1: { roles: ["r"] } },
        },
      },
      { kind: "user", profileId: "usr_1", email: null },
    ),
    "main",
  );
}

describe("lockedReasonAt", () => {
  it("leaves a field anyone can change unlocked, even in a module hidden from the nav", () => {
    expect(lockedReasonAt(pathOf("title"), schemas, sources)).toBeNull();
  });

  it("calls a plain .readonly() a schema lock, and what is inside it too", () => {
    expect(lockedReasonAt(pathOf("code"), schemas, sources)).toEqual({
      kind: "schema",
    });
    expect(lockedReasonAt(pathOf("tags", 0), schemas, sources)).toEqual({
      kind: "schema",
    });
  });

  it("follows a discriminated union into the variant its source names", () => {
    // The video variant hides it; the text variant does not.
    expect(
      lockedReasonAt(pathOf("sections", 0, "youtubeId"), schemas, sources),
    ).toEqual({ kind: "schema" });
    expect(
      lockedReasonAt(pathOf("sections", 1, "youtubeId"), schemas, sources),
    ).toBeNull();
  });

  it("is not locked by a permission for someone unrestricted", () => {
    expect(lockedReasonAt(pathOf("price"), schemas, sources)).toBeNull();
  });

  it("names every permission it takes, the container's and the field's", () => {
    const seen = restricted([]).asSeenAll(schemas);
    expect(lockedReasonAt(pathOf("price"), seen, sources)).toEqual({
      kind: "permission",
      permissions: ["pricing:edit"],
    });
    expect(lockedReasonAt(pathOf("seo", "slug"), seen, sources)).toEqual({
      kind: "permission",
      permissions: ["seo:edit", "seo:slug"],
    });
    const withSeo = restricted(["seo:edit"]).asSeenAll(schemas);
    expect(lockedReasonAt(pathOf("seo", "slug"), withSeo, sources)).toEqual({
      kind: "permission",
      permissions: ["seo:slug"],
    });
  });

  it("does not count writing where you are as a field's lock", () => {
    const reader = accessViewOf(
      resolveAccess(
        {
          access: {
            roles: { r: ["val:publish"] },
            members: { usr_1: { roles: ["r"] } },
          },
        },
        { kind: "user", profileId: "usr_1", email: null },
      ),
      "main",
    );
    const seen = reader.asSeenAll(schemas);
    expect(seen[PAGE].readonly).toBe(true);
    expect(lockedReasonAt(pathOf("title"), seen, sources)).toBeNull();
  });

  it("treats a path it cannot resolve as unlocked, so it still blocks", () => {
    expect(lockedReasonAt(pathOf("gone"), schemas, sources)).toBeNull();
    expect(
      lockedReasonAt("/other.val.ts" as SourcePath, schemas, sources),
    ).toBeNull();
  });
});

describe("partitionLockedErrors", () => {
  it("splits the errors a publish waits for from the ones it does not", () => {
    const errors = {
      [pathOf("title")]: [{ message: "Too short" }],
      [pathOf("code")]: [{ message: "Too short" }],
    };
    const { blocking, locked } = partitionLockedErrors(
      errors,
      schemas,
      sources,
    );
    expect(Object.keys(blocking)).toEqual([pathOf("title")]);
    expect(locked).toEqual([
      {
        path: pathOf("code"),
        errors: [{ message: "Too short" }],
        reason: { kind: "schema" },
      },
    ]);
  });
});

describe("lockAlong", () => {
  it("says a container above is read-only, which the field's own schema does not", () => {
    // `tags` is `.readonly()`; its item is a plain string. Opened on its own,
    // the item was editable.
    expect(lockAlong(pathOf("tags", 0), schemas, sources)).toEqual({
      readonly: true,
      hidden: null,
    });
  });

  it("does not count the field's own flags, nor the module root's hidden", () => {
    expect(lockAlong(pathOf("code"), schemas, sources)).toEqual({
      readonly: false,
      hidden: null,
    });
    expect(lockAlong(pathOf("title"), schemas, sources)).toEqual({
      readonly: false,
      hidden: null,
    });
  });

  it("says whether a container above is hidden by its schema or by a permission", () => {
    const seen = restricted([]).asSeenAll(schemas);
    expect(lockAlong(pathOf("seo", "slug"), seen, sources)).toMatchObject({
      hidden: "access",
    });
    expect(
      lockAlong(pathOf("sections", 0, "title"), schemas, sources),
    ).toMatchObject({ hidden: null });
  });
});

describe("isHiddenAt", () => {
  it("is the field's own hidden or a container's, through a union's variant", () => {
    expect(
      isHiddenAt(pathOf("sections", 0, "youtubeId"), schemas, sources),
    ).toBe(true);
    expect(
      isHiddenAt(pathOf("sections", 1, "youtubeId"), schemas, sources),
    ).toBe(false);
    expect(isHiddenAt(pathOf("title"), schemas, sources)).toBe(false);
    const seen = restricted([]).asSeenAll(schemas);
    expect(isHiddenAt(pathOf("seo", "slug"), seen, sources)).toBe(true);
  });
});

describe("isAtOrBelow", () => {
  it("is the path itself or inside it, by segment rather than by text", () => {
    expect(isAtOrBelow(pathOf("seo", "slug"), pathOf("seo"))).toBe(true);
    expect(isAtOrBelow(pathOf("seo"), pathOf("seo"))).toBe(true);
    expect(isAtOrBelow(pathOf("seo", "slug"), PAGE)).toBe(true);
    expect(isAtOrBelow(pathOf("seoTitle"), pathOf("seo"))).toBe(false);
    expect(isAtOrBelow(pathOf("seo"), pathOf("seo", "slug"))).toBe(false);
    expect(isAtOrBelow(pathOf("seo"), "/other.val.ts" as SourcePath)).toBe(
      false,
    );
  });
});

describe("a field that a component for editors writes", () => {
  const load = () => Promise.resolve({ default: () => null });
  const fields = {
    title: s.string(),
    videoId: s.string().hidden(),
    file: s.object({ url: s.string().readonly() }).hidden(),
    owner: s.string().hidden({ unless: "video:owner" }),
  };
  const value = { title: "", videoId: "", file: { url: "" }, owner: "" };
  const module = c.define(
    "/video.val.ts",
    s.object({
      edited: s.object(fields).render({ as: "component", editor: load }),
      shown: s.object(fields).component(load).render({ as: "component" }),
      locked: s
        .object(fields)
        .render({ as: "component", editor: load })
        .readonly(),
    }),
    { edited: value, shown: value, locked: value },
  );
  const file = "/video.val.ts" as ModuleFilePath;
  const schema = Internal.getSchema(module)?.["executeSerialize"]();
  const reasonAt = (at: string) => {
    if (schema === undefined) throw new Error("no schema");
    const seen = restricted([]).asSeenAll({ [file]: schema });
    return lockedReasonAt(`${file}?p=${at}` as SourcePath, seen, {
      [file]: Internal.getSource(module),
    });
  };

  test("is not locked by a plain hidden or readonly", () => {
    expect(reasonAt('"edited"."videoId"')).toBeNull();
    expect(reasonAt('"edited"."file"."url"')).toBeNull();
  });
  test("is locked by a permission, which the component cannot pass", () => {
    expect(reasonAt('"edited"."owner"')).toEqual({
      kind: "permission",
      permissions: ["video:owner"],
    });
  });
  test("is locked where the component only shows, or may not write", () => {
    expect(reasonAt('"shown"."videoId"')).toEqual({ kind: "schema" });
    expect(reasonAt('"locked"."videoId"')).toEqual({ kind: "schema" });
  });
});
