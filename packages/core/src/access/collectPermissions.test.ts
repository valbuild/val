import { initVal } from "../initVal";
import type { SerializedSchema } from "../schema";
import { collectPermissions } from "./collectPermissions";

const { s, c } = initVal();

const seoOnly = { unless: "seo:edit" };

const productsSchema = s.record(
  s.object({
    price: s.number().readonly({ unless: "pricing:edit" }),
    content: s.record(
      s.locale(),
      s.object({
        disclaimer: s
          .richtext({})
          .hidden({ unless: ["legal:read", "legal:edit"] })
          .readonly({ unless: "legal:edit" }),
      }),
    ),
  }),
);
const products = c.define("/content/products.val.ts", productsSchema, {});

const pagesSchema = s.object({
  title: s.string(),
  seo: s.object({
    metaDescription: s.string(),
    noindex: s.boolean().hidden(seoOnly),
    structuredData: s.string().hidden(seoOnly),
  }),
  sections: s.array(
    s.discriminatedUnion(
      "type",
      s.object({
        type: s.literal("hero"),
        tracking: s.string().hidden(seoOnly),
      }),
      s.object({
        type: s.literal("text"),
        publishedAt: s.date().readonly({ unless: "val:publish" }),
      }),
    ),
  ),
  related: s.view(products),
});
const typoSchema = s.object({ x: s.string().hidden({ unless: "val:publsh" }) });

const schemas: Record<string, SerializedSchema> = {
  "/content/products.val.ts": productsSchema["executeSerialize"](),
  "/app/page.val.ts": pagesSchema["executeSerialize"](),
  "/typo.val.ts": typoSchema["executeSerialize"](),
};

describe("collectPermissions", () => {
  test("finds every project permission, and where it is asked for", () => {
    const { project } = collectPermissions(schemas);
    expect([...project.keys()].sort()).toEqual([
      "legal:edit",
      "legal:read",
      "pricing:edit",
      "seo:edit",
    ]);
    expect(project.get("pricing:edit")).toEqual([
      {
        moduleFilePath: "/content/products.val.ts",
        schemaPath: ["*", "price"],
        annotation: "readonly",
      },
    ]);
    expect(project.get("legal:edit")).toEqual([
      {
        moduleFilePath: "/content/products.val.ts",
        schemaPath: ["*", "content", "*", "disclaimer"],
        annotation: "hidden",
      },
      {
        moduleFilePath: "/content/products.val.ts",
        schemaPath: ["*", "content", "*", "disclaimer"],
        annotation: "readonly",
      },
    ]);
  });

  test("a discriminated union's variants share its path", () => {
    const { project } = collectPermissions(schemas);
    expect(project.get("seo:edit")).toContainEqual({
      moduleFilePath: "/app/page.val.ts",
      schemaPath: ["sections", "*", "tracking"],
      annotation: "hidden",
    });
  });

  test("Val's own permissions are not the project's", () => {
    const { project, undefinedVal } = collectPermissions(schemas);
    expect(project.has("val:publish")).toBe(false);
    expect(undefinedVal.has("val:publish")).toBe(false);
  });

  test("a val: permission Val does not define is reported where it is asked for", () => {
    const { project, undefinedVal } = collectPermissions(schemas);
    expect(project.has("val:publsh")).toBe(false);
    expect(undefinedVal.get("val:publsh")).toEqual([
      {
        moduleFilePath: "/typo.val.ts",
        schemaPath: ["x"],
        annotation: "hidden",
      },
    ]);
  });

  test("a view is not followed: its target is walked as itself", () => {
    const pagesOnly = collectPermissions({
      "/app/page.val.ts": schemas["/app/page.val.ts"],
    });
    expect(pagesOnly.project.has("pricing:edit")).toBe(false);
  });

  test("the same schemas give the same answer, in module order", () => {
    const reversed = Object.fromEntries(Object.entries(schemas).reverse());
    expect(collectPermissions(reversed)).toEqual(collectPermissions(schemas));
  });
});
