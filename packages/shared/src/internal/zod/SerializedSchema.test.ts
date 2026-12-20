import { initVal, Schema, SelectorSource } from "@valbuild/core";
import { SerializedSchema } from "./SerializedSchema";

const { s, c } = initVal();

/**
 * These z.objects STRIP unknown keys, so anything the serialized schema carries
 * but this parser does not declare is dropped between the server and the
 * Studio - silently, and only for the field that forgot it. That is what these
 * round-trips are here to catch.
 */
const serialize = (schema: Schema<SelectorSource>) =>
  schema["executeSerialize"]();

describe("SerializedSchema round-trips", () => {
  test("an image keeps its aspect ratios", () => {
    const aspectRatios = {
      hero: { ratio: "21:9" as const, description: "Top", minWidth: 1600 },
      og: 1.91,
      avatar: "1:1" as const,
    };
    const parsed = SerializedSchema.safeParse(
      serialize(s.image({ aspectRatios })),
    );
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "image",
      options: { aspectRatios },
    });
  });

  test("an aspect ratio that is not one is refused", () => {
    const parsed = SerializedSchema.safeParse({
      type: "image",
      opt: false,
      options: { aspectRatios: { hero: "wide" } },
    });
    expect(parsed.success).toBe(false);
  });

  test("richtext keeps its options", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.richtext({ bold: true, ul: true, a: true })),
    );
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "richtext",
      options: { bold: true, ul: true, a: true },
    });
  });

  test("an int keeps integer, step and its slider", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(
        s
          .int()
          .min(0)
          .max(100)
          .step(5)
          .render({ as: "slider", min: 0, max: 100, step: 10 }),
      ),
    );
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "number",
      options: { integer: true, min: 0, max: 100, step: 5 },
      render: { as: "slider", min: 0, max: 100, step: 10 },
    });
  });

  test("richtext keeps maxLength and minLength", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.richtext({ bold: true }).minLength(2).maxLength(10)),
    );
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "richtext",
      options: { minLength: 2, maxLength: 10 },
    });
  });

  test("richtext keeps the schemas its `a` and `img` options carry", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.richtext({ a: s.route(), img: s.image() })),
    );
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "richtext",
      options: { a: { type: "route" }, img: { type: "image" } },
    });
  });

  // Not a strip but an outright rejection: `settings` was in the TypeScript
  // union and absent from this one, so /schema answered 500 for every project
  // with a settings module rather than dropping a field.
  test("settings parses, nested sections and all", () => {
    const parsed = SerializedSchema.safeParse(serialize(s.settings()));
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({
      type: "settings",
      items: {
        assistant: {
          type: "settings",
          items: {
            enabled: { type: "boolean" },
            context: { type: "string" },
            tone: { type: "string" },
          },
        },
      },
    });
  });
});

/**
 * Narrowing instead of asserting: the repo avoids type assertions, and one here
 * would claim an arbitrary `unknown` is indexable rather than checking it.
 * `droppedKeys` tests `Array.isArray` before calling this, which is what keeps
 * an array - an object too, as far as `typeof` is concerned - out of the record
 * branch.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/**
 * Every key the serialized schema carried, or the paths of the ones that did
 * not survive.
 *
 * Recursive, and driven by what `executeSerialize` actually produced rather
 * than by a list kept here - which is the point. A field added to a serialized
 * schema and forgotten in the parser fails this without anyone remembering to
 * come back and assert it, and the failure names the path it was dropped from.
 *
 * Only checks that keys SURVIVE. A key the parser declares and the schema never
 * writes is not a bug, so extra keys on the parsed side are ignored.
 */
function droppedKeys(before: unknown, after: unknown, path = ""): string[] {
  if (Array.isArray(before)) {
    if (!Array.isArray(after)) {
      return [`${path}: array became ${typeof after}`];
    }
    return before.flatMap((item, i) =>
      droppedKeys(item, after[i], `${path}[${i}]`),
    );
  }
  if (isRecord(before)) {
    if (!isRecord(after)) {
      return [`${path}: object became ${String(after)}`];
    }
    return Object.entries(before).flatMap(([key, value]) => {
      // `executeSerialize` writes `undefined` for absent optional fields, and
      // JSON drops those in transit anyway - not something to hold the parser to.
      if (value === undefined) {
        return [];
      }
      if (!(key in after)) {
        return [`${path}.${key} (was ${JSON.stringify(value)})`];
      }
      return droppedKeys(value, after[key], `${path}.${key}`);
    });
  }
  return [];
}

function expectNothingDropped(schema: Schema<SelectorSource>) {
  const serialized = serialize(schema);
  const parsed = SerializedSchema.safeParse(serialized);
  if (!parsed.success) {
    throw new Error(`did not parse at all: ${parsed.error.message}`);
  }
  expect(droppedKeys(serialized, parsed.data)).toEqual([]);
}

/**
 * The parser used to declare `customValidate` and `description` on six of the
 * eighteen schemas and drop them on the other twelve, to drop `remote` and
 * `referencedModule` on both media schemas, and to drop the `message` on a
 * `.regexp(pattern, message)`. It is a strip rather than a rejection, so
 * nothing failed and nothing said so: on the history path - the one place a
 * parsed schema is consumed rather than merely validated
 * (`getModuleAtCommit`, `getHistoricalPatchSet`) - a historical `.validate()`
 * stopped existing, a remote image read as local, a gallery-backed field lost
 * the gallery it reads its metadata from, and a custom pattern message fell
 * back to the generic one.
 *
 * Each of those five was missed the same way: no case in this suite reached
 * the branch. That is the failure mode to keep in mind when adding a field -
 * the recursion is exhaustive over what a case SERIALIZES, not over the schema
 * types that exist.
 */
describe("SerializedSchema keeps every field the schema wrote", () => {
  const gallery = c.define(
    "/test/gallery.val.ts",
    s.imagedir("/public/val"),
    {},
  );
  const filesGallery = c.define(
    "/test/files-gallery.val.ts",
    s.filedir("/public/val/files", { accept: "application/pdf" }),
    {},
  );
  const cases: [string, Schema<SelectorSource>][] = [
    // `preview` lives in `commonSchemaFields`, so one case has to actually
    // SERIALIZE it or deleting that line leaves this whole suite green.
    [
      "string",
      s
        .string()
        .validate(() => false)
        .describe("d")
        .preview(({ val }) => ({ title: val })),
    ],
    // The regexp MESSAGE is a separate branch of the parser from the pattern,
    // and the case above does not reach it — which is exactly how it stayed
    // stripped through the first round of this fix.
    [
      "string with a regexp message",
      s.string().regexp(/^a/, "Must start with a"),
    ],
    ["string with a bare regexp", s.string().regexp(/^a/)],
    [
      "literal",
      s
        .literal("a")
        .validate(() => false)
        .describe("d"),
    ],
    [
      "boolean",
      s
        .boolean()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "number",
      s
        .number()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "object",
      s
        .object({ a: s.string() })
        .validate(() => false)
        .describe("d"),
    ],
    // `render` is declared on array, record and keyOf alone, each in its own
    // zod object — so each of the three cases serializes one.
    [
      "array",
      s
        .array(s.string())
        .validate(() => false)
        .describe("d")
        .render({ as: "inline" }),
    ],
    [
      "enum",
      s
        .enum("a", "b")
        .validate(() => false)
        .describe("d"),
    ],
    [
      "discriminated union",
      s
        .discriminatedUnion("k", s.object({ k: s.literal("a") }))
        .validate(() => false)
        .describe("d"),
    ],
    [
      "richtext",
      s
        .richtext({})
        .validate(() => false)
        .describe("d"),
    ],
    [
      "record",
      s
        .record(s.string())
        .validate(() => false)
        .describe("d")
        .render({ as: "inline" }),
    ],
    [
      "keyOf",
      s
        .keyOf(gallery)
        .validate(() => false)
        .describe("d")
        .render({ as: "inline" }),
    ],
    [
      "image",
      s
        .image()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "remote image",
      s
        .image()
        .remote()
        .validate(() => false)
        .describe("d"),
    ],
    ["gallery-backed image", s.image(gallery).describe("d")],
    [
      "file",
      s
        .file()
        .validate(() => false)
        .describe("d"),
    ],
    // `referencedModule` on FILE is its own parser line; without this case
    // deleting that line would still typecheck and every other case would
    // still pass.
    ["gallery-backed file", s.file(filesGallery).describe("d")],
    [
      "remote file",
      s
        .file()
        .remote()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "date",
      s
        .date()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "datetime",
      s
        .datetime()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "color",
      s
        .color()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "code",
      s
        .code()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "route",
      s
        .route()
        .validate(() => false)
        .describe("d"),
    ],
    [
      "locale",
      s
        .locale()
        .validate(() => false)
        .describe("d"),
    ],
    ["settings", s.settings()],
    // `moduleFilePath` is a view's whole content, and the parser is declared
    // `z.ZodType<SerializedSchemaT>` — so a missing or stripped arm here is not
    // a type error but a RUNTIME parse failure of every schema in the module
    // that holds the view. The core view tests would stay green through it.
    ["view", s.view(gallery).describe("d")],
  ];

  test.each(cases)("%s", (_name, schema) => {
    expectNothingDropped(schema);
  });

  // The four fields the strip actually cost, named so a regression says which
  // one rather than only where.
  test("a `.validate()` is still visible to the Studio", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.string().validate(() => false)),
    );
    expect(parsed.success && parsed.data).toMatchObject({
      type: "string",
      customValidate: true,
    });
  });

  test("`.hidden({ unless })` and `.readonly({ unless })` survive", () => {
    // Stripped, the field would read as visible to everyone in the Studio:
    // `hidden` itself is false, and the permissions are all that is left.
    for (const schema of [
      s.string().hidden({ unless: "seo:edit" }).readonly({ unless: "seo:w" }),
      s.locale().hidden({ unless: "seo:edit" }).readonly({ unless: "seo:w" }),
      s
        .view(c.define("/test/viewed.val.ts", s.string(), ""))
        .hidden({ unless: "seo:edit" })
        .readonly({ unless: "seo:w" }),
    ]) {
      const parsed = SerializedSchema.safeParse(serialize(schema));
      expect(parsed.success && parsed.data).toMatchObject({
        hidden: false,
        hiddenUnless: ["seo:edit"],
        readonly: false,
        readonlyUnless: ["seo:w"],
      });
    }
  });

  test("a `.describe()` survives", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.string().describe("What this field is for")),
    );
    expect(parsed.success && parsed.data).toMatchObject({
      type: "string",
      description: "What this field is for",
    });
  });

  test("a remote image is still remote", () => {
    const parsed = SerializedSchema.safeParse(serialize(s.image().remote()));
    expect(parsed.success && parsed.data).toMatchObject({
      type: "image",
      remote: true,
    });
  });

  test("a regexp keeps the author's own message", () => {
    const parsed = SerializedSchema.safeParse(
      serialize(s.string().regexp(/^\d+$/, "Digits only, please")),
    );
    expect(parsed.success && parsed.data).toMatchObject({
      type: "string",
      options: { regexp: { message: "Digits only, please" } },
    });
  });

  test("a gallery-backed file keeps its gallery", () => {
    const files = c.define(
      "/test/backing-files.val.ts",
      s.filedir("/public/val/files", { accept: "application/pdf" }),
      {},
    );
    const parsed = SerializedSchema.safeParse(serialize(s.file(files)));
    expect(parsed.success && parsed.data).toMatchObject({
      type: "file",
      referencedModule: "/test/backing-files.val.ts",
    });
  });

  test("a gallery-backed image keeps its gallery", () => {
    const gallery = c.define(
      "/test/backing-gallery.val.ts",
      s.imagedir("/public/val"),
      {},
    );
    const parsed = SerializedSchema.safeParse(serialize(s.image(gallery)));
    expect(parsed.success && parsed.data).toMatchObject({
      type: "image",
      referencedModule: "/test/backing-gallery.val.ts",
    });
  });

  /**
   * Serialized schemas are not only computed from live code: a commit record
   * stores the schema each module was under, and the history view parses those
   * back. Commits from before `directory` became `dir` still carry the old key,
   * so the parser has to read it — otherwise a historical gallery shows no
   * directory at all, and nothing errors to say why.
   */
  describe("the pre-rename `directory` key", () => {
    test("is read as `dir` on an image schema's options", () => {
      const parsed = SerializedSchema.safeParse({
        type: "image",
        opt: false,
        options: { directory: "/public/val/legacy", accept: "image/*" },
      });
      expect(parsed.success && parsed.data).toMatchObject({
        type: "image",
        options: { dir: "/public/val/legacy", accept: "image/*" },
      });
    });

    test("is read as `dir` on a gallery record", () => {
      const parsed = SerializedSchema.safeParse({
        type: "record",
        opt: false,
        item: { type: "string", opt: false, raw: false },
        mediaType: "images",
        accept: "image/*",
        directory: "/public/val/legacy-gallery",
      });
      expect(parsed.success && parsed.data).toMatchObject({
        type: "record",
        mediaType: "images",
        dir: "/public/val/legacy-gallery",
      });
    });

    test("does not override a schema that already carries `dir`", () => {
      const parsed = SerializedSchema.safeParse({
        type: "image",
        opt: false,
        options: { dir: "/public/val/current", directory: "/public/val/old" },
      });
      expect(parsed.success && parsed.data).toMatchObject({
        options: { dir: "/public/val/current" },
      });
    });
  });
});
