import { Schema } from ".";
import { initSchema } from "../initSchema";
import { define } from "../module";
import { nextAppRouter } from "../router";
import { SelectorSource } from "../selector";
import { SourcePath } from "../val";

const s = initSchema();
const path = '/test.val.ts?p="field"' as SourcePath;
const MESSAGE = "the validator ran";

/** What these tests need of a schema class, whichever factory made it. */
type Validatable = {
  validate(
    validationFunction: (src: SelectorSource) => false | string,
  ): Validatable;
  nullable(): Validatable;
} & Schema<SelectorSource>;

/**
 * One schema per factory, and a value it accepts.
 *
 * `.nullable()` returns a COPY of the schema, so every class has to carry the
 * user's `.validate(...)` closures over to it, and must do so through
 * `customValidatorsOfNullable`: twelve of them once passed `[]`, which silently
 * un-declared the validator, and then all of them passed the closures on as
 * they were, which called them with a `null` their type rules out.
 *
 * The map is keyed by `keyof typeof s` on purpose: a new schema factory added
 * to `initSchema` does not compile until it is listed here, which is the only
 * way this stays honest as schemas are added.
 *
 * `settings` and `view` are excluded because they declare no `validate` (and a
 * view cannot be nullable); a test below pins that for `settings`.
 */
const factories: Record<
  Exclude<keyof typeof s, "settings" | "view">,
  { schema: Validatable; value: SelectorSource }
> = {
  string: { schema: s.string(), value: "a" },
  boolean: { schema: s.boolean(), value: true },
  array: { schema: s.array(s.string()), value: ["a"] },
  object: { schema: s.object({ title: s.string() }), value: { title: "a" } },
  number: { schema: s.number(), value: 1 },
  int: { schema: s.int().render({ as: "slider", min: 0, max: 10 }), value: 1 },
  discriminatedUnion: {
    schema: s.discriminatedUnion("type", s.object({ type: s.literal("a") })),
    value: { type: "a" },
  },
  enum: { schema: s.enum("a", "b"), value: "a" },
  // Deprecated, and delegates to the two above — listed so the map stays keyed
  // by the whole of `s`, and because it is still what most existing schemas say.
  union: { schema: s.union(s.literal("a"), s.literal("b")), value: "a" },
  richtext: { schema: s.richtext(), value: [{ tag: "p", children: ["a"] }] },
  image: { schema: s.image(), value: { path: "/public/val/a.png" } },
  literal: { schema: s.literal("a"), value: "a" },
  keyOf: {
    schema: s.keyOf(
      define("/gallery.val.ts", s.record(s.string()), { one: "One" }),
    ),
    value: "one",
  },
  record: { schema: s.record(s.string()), value: { one: "One" } },
  video: { schema: s.video(), value: { path: "/public/val/a.mp4" } },
  file: { schema: s.file(), value: { path: "/public/val/a.pdf" } },
  font: {
    schema: s.font(define("/fonts.val.ts", s.fontdir("/public/val/fonts"), {})),
    value: { path: "/public/val/fonts/a.woff2" },
  },
  filedir: {
    schema: s.filedir("/public/val/files", { accept: "application/pdf" }),
    value: {},
  },
  fontdir: { schema: s.fontdir("/public/val/fonts"), value: {} },
  date: { schema: s.date(), value: "2024-01-01" },
  datetime: { schema: s.datetime(), value: "2024-01-01T00:00:00Z" },
  color: { schema: s.color(), value: "hsl(0 100% 50%)" },
  code: { schema: s.code(), value: "a" },
  route: { schema: s.route(), value: "/a" },
  locale: { schema: s.locale(), value: "en-US" },
  router: {
    schema: s.router(nextAppRouter, s.object({ title: s.string() })),
    value: { "/a": { title: "a" } },
  },
  imagedir: { schema: s.imagedir("/public/val/images"), value: {} },
  videodir: { schema: s.videodir("/public/val/videos"), value: {} },
  // The deprecated names, until they are removed.
  fileset: {
    schema: s.fileset({ dir: "/public/val/files", accept: "application/pdf" }),
    value: {},
  },
  fontset: { schema: s.fontset({ dir: "/public/val/fonts" }), value: {} },
  imageset: { schema: s.imageset({ dir: "/public/val/images" }), value: {} },
  videoset: { schema: s.videoset({ dir: "/public/val/videos" }), value: {} },
};

/**
 * The two ways a validator is run, which have drifted apart before.
 *
 * `executeValidate` is what `val validate`, the language server and the server
 * use. The Studio reaches the same validators through its own walk
 * (`collectCustomValidateTargets` → `executeCustomValidateAt`).
 */
const runners: Record<
  string,
  (schema: Validatable, src: SelectorSource) => string[]
> = {
  executeValidate: (schema, src) => {
    const errors = schema["executeValidate"](path, src);
    return errors ? (errors[path] ?? []).map((error) => error.message) : [];
  },
  executeCustomValidateAt: (schema, src) =>
    schema["executeCustomValidateAt"](path, src).map((error) => error.message),
};

for (const [runner, run] of Object.entries(runners)) {
  describe(`${runner}: a validator is called with the values its type admits`, () => {
    for (const [name, { schema, value }] of Object.entries(factories)) {
      describe(`s.${name}()`, () => {
        test("declared before .nullable(): skipped on null", () => {
          const validator = jest.fn(() => MESSAGE);
          const nullable = schema.validate(validator).nullable();
          expect(run(nullable, null)).toEqual([]);
          expect(validator).not.toHaveBeenCalled();
        });

        test("declared after .nullable(): called with null", () => {
          const validator = jest.fn(() => MESSAGE);
          const nullable = schema.nullable().validate(validator);
          expect(run(nullable, null)).toEqual([MESSAGE]);
          expect(validator).toHaveBeenCalledTimes(1);
          expect(validator).toHaveBeenCalledWith(null, { path });
        });

        test("either order: called with a value that is not null", () => {
          for (const declare of [
            (fn: () => string) => schema.validate(fn).nullable(),
            (fn: () => string) => schema.nullable().validate(fn),
          ]) {
            const validator = jest.fn(() => MESSAGE);
            expect(run(declare(validator), value)).toContain(MESSAGE);
            expect(validator).toHaveBeenCalledTimes(1);
            expect(validator).toHaveBeenCalledWith(value, { path });
          }
        });

        test("a second .nullable() changes nothing", () => {
          const before = jest.fn(() => "before");
          const between = jest.fn(() => "between");
          const nullable = schema
            .validate(before)
            .nullable()
            .validate(between)
            .nullable();
          expect(run(nullable, null)).toEqual(["between"]);
          expect(before).not.toHaveBeenCalled();
          expect(run(nullable, value)).toEqual(
            expect.arrayContaining(["before", "between"]),
          );
        });

        test("on both sides of .nullable(): only the later one gets null", () => {
          const nullable = schema
            .validate(() => "before")
            .nullable()
            .validate(() => "after");
          expect(run(nullable, null)).toEqual(["after"]);
          expect(run(nullable, value)).toEqual(
            expect.arrayContaining(["before", "after"]),
          );
        });
      });
    }

    test("a validator that would throw on null reports nothing", () => {
      // As it was found: a link's optional `href`.
      const href = s
        .string()
        .validate((v) => (v.startsWith("https://") ? false : "Must be https"))
        .nullable();
      expect(run(href, null)).toEqual([]);
      expect(run(href, "http://val.build")).toEqual(["Must be https"]);
      expect(run(href, "https://val.build")).toEqual([]);
    });
  });
}

test("a missing key of a nullable field is skipped like null", () => {
  const validator = jest.fn(() => MESSAGE);
  const schema = s.object({ a: s.string().validate(validator).nullable() });
  // Hand-written JSON, which the compiler never saw.
  const src = JSON.parse("{}");
  expect(schema["executeValidate"](path, src)).toBe(false);
  expect(validator).not.toHaveBeenCalled();
});

test("the serialized schema is the same in either order", () => {
  for (const { schema } of Object.values(factories)) {
    const before = schema.validate(() => MESSAGE).nullable();
    const after = schema.nullable().validate(() => MESSAGE);
    expect(before["executeSerialize"]()).toEqual(after["executeSerialize"]());
    expect(before["executeSerialize"]()).toMatchObject({
      customValidate: true,
    });
  }
});

test("s.settings() is excluded because it declares no validate", () => {
  expect("validate" in s.settings()).toBe(false);
});

describe("executeValidate runs .validate() below a module root", () => {
  // The shape it was found in: a docs nav, an array inside a router's page.
  const navSchema = s.router(
    nextAppRouter,
    s.object({
      nav: s
        .array(
          s.object({
            label: s.string(),
            show: s.boolean().validate((v) => (v ? false : "hidden")),
          }),
        )
        .validate((nav) => (nav.length > 1 ? false : "too short")),
    }),
  );
  test("an array's and a boolean's validators are reported at their own paths", () => {
    const errors = navSchema["executeValidate"](
      "/app/[slug]/page.val.ts" as SourcePath,
      { "/docs": { nav: [{ label: "One", show: false }] } },
    );
    expect(errors).toEqual({
      '/app/[slug]/page.val.ts?p="/docs"."nav"': [
        { message: "too short", value: [{ label: "One", show: false }] },
      ],
      '/app/[slug]/page.val.ts?p="/docs"."nav".0."show"': [
        { message: "hidden", value: false },
      ],
    });
  });
});
