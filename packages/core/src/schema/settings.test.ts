import { initVal } from "../initVal";
import {
  assistantAvailability,
  ASSISTANT_SETTINGS_MAX_LENGTH,
  THEME_RADIUS_LENGTHS,
  type StudioCommitMessageMode,
  THEME_RADIUS_STEPS,
} from "../source/settings";
import { ModuleFilePath, SourcePath } from "../val";
import { deserializeSchema } from "./deserialize";
import { resolveSettingsModule } from "../settingsModule";
import { settings } from "./settings";

const { s, c } = initVal();

describe("SettingsSchema", () => {
  test("an empty settings module is valid", () => {
    // The case the whole schema exists for: `{}` is a complete settings module,
    // and stays one as sections are added.
    expect(settings()["executeValidate"]("path" as SourcePath, {})).toEqual(
      false,
    );
  });

  test("assert: an empty object passes", () => {
    expect(settings()["executeAssert"]("path" as SourcePath, {})).toEqual({
      success: true,
      data: {},
    });
  });

  test("assert: does NOT require its keys, unlike an object schema", () => {
    // s.object({ ai: ... }) errors with "Expected key 'ai' not found in object"
    // here. That difference is the reason settings is not sugar over s.object().
    const objectSchema = s.object({ ai: s.string() });
    const objectAssert = objectSchema["executeAssert"](
      "path" as SourcePath,
      {},
    );
    expect(objectAssert.success).toBe(false);
    expect(settings()["executeAssert"]("path" as SourcePath, {}).success).toBe(
      true,
    );
  });

  test("assert: a non-object fails", () => {
    expect(
      settings()["executeAssert"]("path" as SourcePath, "not an object")
        .success,
    ).toBe(false);
    expect(settings()["executeAssert"]("path" as SourcePath, []).success).toBe(
      false,
    );
  });

  test("a partially filled section is valid", () => {
    // Neither the section nor the fields in it have to be complete: `tone` is
    // absent, not missing.
    expect(
      settings()["executeValidate"]("path" as SourcePath, {
        assistant: { context: "A CMS for developers." },
      }),
    ).toEqual(false);
  });

  test("null means unset, the same as absent", () => {
    expect(
      settings()["executeValidate"]("path" as SourcePath, {
        assistant: { context: null, tone: null },
      }),
    ).toEqual(false);
  });

  test("validates the fields inside a section that IS set", () => {
    const res = settings()["executeValidate"]("path" as SourcePath, {
      assistant: { tone: "x".repeat(ASSISTANT_SETTINGS_MAX_LENGTH + 1) },
    });
    expect(res).not.toEqual(false);
    expect(Object.keys(res || {})).toEqual(['path?p="assistant"."tone"']);
  });

  test("an unknown key is an error, so a typo does not go unnoticed", () => {
    // Through the deserialized schema, which is what the Studio's validation
    // worker runs — and the only place a typo can still arrive, since
    // `SettingsSource` rejects `toneOfVoice` at author time.
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      // The name we did not pick: reported rather than silently ignored.
      toneOfVoice: "Formal",
    });
    expect(res).not.toEqual(false);
    expect(res && res["path" as SourcePath][0].message).toContain(
      "Unknown settings key: 'toneOfVoice'",
    );
  });

  test("serializes with its sections, and round-trips through deserialize", () => {
    const serialized = settings()["executeSerialize"]();
    expect(serialized.type).toBe("settings");
    expect(serialized).toMatchObject({
      type: "settings",
      items: {
        assistant: {
          type: "settings",
          items: {
            context: { type: "string", multiline: true },
            tone: { type: "string", multiline: true },
          },
        },
      },
    });
    const deserialized = deserializeSchema(serialized);
    // The deserialized schema is what the Studio's validation worker runs, so it
    // has to keep the optional-key semantics.
    expect(deserialized["executeValidate"]("path" as SourcePath, {})).toEqual(
      false,
    );
    expect(deserialized["executeSerialize"]()).toEqual(serialized);
  });

  test("readonly and hidden survive a round trip", () => {
    // Through `deserializeSchema`, not `deserializeSchemaImpl`: the flags are
    // applied by the wrapper for every schema type, which is why the settings
    // case passes `false, false` to the constructor exactly as the object case
    // does.
    const serialized = settings().readonly()["executeSerialize"]();
    expect(serialized.readonly).toBe(true);
    expect(deserializeSchema(serialized)["executeSerialize"]().readonly).toBe(
      true,
    );
    const hidden = settings().hidden()["executeSerialize"]();
    expect(deserializeSchema(hidden)["executeSerialize"]().hidden).toBe(true);
  });

  test("a settings module can be defined with an empty source", () => {
    const settingsVal = c.define("/settings.val.ts", s.settings(), {});
    expect(settingsVal).toBeDefined();
  });

  test("a settings module can be defined with ai context and tone", () => {
    const settingsVal = c.define("/settings.val.ts", s.settings(), {
      assistant: {
        context: "A CMS for developers.",
        tone: "Plain and direct.",
      },
    });
    expect(settingsVal).toBeDefined();
  });

  test("a settings module can be defined with a theme", () => {
    const settingsVal = c.define("/settings.val.ts", s.settings(), {
      theme: {
        accent: "#2563eb",
        radius: "tight",
        mode: "light",
      },
    });
    expect(settingsVal).toBeDefined();
  });

  test("the theme's fields are all optional, like every other section's", () => {
    expect(
      settings()["executeValidate"]("path" as SourcePath, { theme: {} }),
    ).toEqual(false);
    expect(
      settings()["executeValidate"]("path" as SourcePath, {
        theme: { accent: null, radius: null, mode: null },
      }),
    ).toEqual(false);
  });

  test("an accent that is not a colour is reported", () => {
    // Through the deserialized schema: a hand-edited settings file is the only
    // way this arrives, and that is the schema the validation worker runs.
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      theme: { accent: "cornflower" },
    });
    expect(res).not.toEqual(false);
    expect(Object.keys(res || {})).toEqual(['path?p="theme"."accent"']);
  });

  test("an accent in the wrong notation is reported", () => {
    // `s.color({ format: "hex" })` stores hex, so an hsl() string is a value
    // the Studio would round-trip into something the author did not write.
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      theme: { accent: "hsl(217 91% 60%)" },
    });
    expect(res).not.toEqual(false);
  });

  test("a radius step that does not exist is reported", () => {
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      theme: { radius: "rounded" },
    });
    expect(res).not.toEqual(false);
  });

  test("every radius step the source type allows also validates", () => {
    // The two lists have to agree: `THEME_RADIUS_LENGTHS` is what the Studio
    // turns a step into, and the schema is what lets the step be written. A
    // step in one and not the other is a setting that cannot be saved, or one
    // that saves and does nothing.
    const schema = deserializeSchema(settings()["executeSerialize"]());
    for (const radius of THEME_RADIUS_STEPS) {
      expect(
        schema["executeValidate"]("path" as SourcePath, { theme: { radius } }),
      ).toEqual(false);
      expect(THEME_RADIUS_LENGTHS[radius]).toBeDefined();
    }
  });
});

describe("assistantAvailability", () => {
  test("a project with no settings module has one", () => {
    // Nowhere to record a decision, so there is nothing to prompt for — and
    // nothing to prompt INTO, since the prompt writes to a settings module.
    expect(assistantAvailability(undefined)).toBe("on");
  });

  test("a settings module that has not decided is offered, not assumed", () => {
    // The distinction the tri-state exists for. Hiding it means nobody
    // discovers the assistant; assuming it means a project starts sending its
    // content to a model because it did not know to say no.
    expect(assistantAvailability({})).toBe("unconfigured");
    expect(assistantAvailability({ assistant: {} })).toBe("unconfigured");
    expect(assistantAvailability({ assistant: { enabled: null } })).toBe(
      "unconfigured",
    );
  });

  test("said either way, it is that", () => {
    expect(assistantAvailability({ assistant: { enabled: true } })).toBe("on");
    expect(assistantAvailability({ assistant: { enabled: false } })).toBe(
      "off",
    );
  });
});

describe("resolveSettingsModule", () => {
  const settingsSchema = settings()["executeSerialize"]();
  const pageSchema = s.object({ title: s.string() })["executeSerialize"]();

  test("finds the settings module at the root", () => {
    expect(
      resolveSettingsModule({
        ["/content/page.val.ts" as ModuleFilePath]: pageSchema,
        ["/settings.val.ts" as ModuleFilePath]: settingsSchema,
      }),
    ).toEqual({ moduleFilePath: "/settings.val.ts", errors: [] });
  });

  test("any root module may hold it, not just settings.val.ts", () => {
    expect(
      resolveSettingsModule({
        ["/config.val.ts" as ModuleFilePath]: settingsSchema,
      }),
    ).toEqual({ moduleFilePath: "/config.val.ts", errors: [] });
  });

  test("no settings module is not an error", () => {
    expect(
      resolveSettingsModule({
        ["/content/page.val.ts" as ModuleFilePath]: pageSchema,
      }),
    ).toEqual({ moduleFilePath: null, errors: [] });
  });

  test("settings in a subdirectory is an error, and is not used", () => {
    const res = resolveSettingsModule({
      ["/content/settings.val.ts" as ModuleFilePath]: settingsSchema,
    });
    expect(res.moduleFilePath).toBe(null);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].path).toBe("/content/settings.val.ts");
    expect(res.errors[0].message).toContain("root");
  });

  test("two settings modules is an error, and neither wins", () => {
    // Deliberately not resolved by sort order: picking one means the answer
    // changes when a file is renamed.
    const res = resolveSettingsModule({
      ["/settings.val.ts" as ModuleFilePath]: settingsSchema,
      ["/config.val.ts" as ModuleFilePath]: settingsSchema,
    });
    expect(res.moduleFilePath).toBe(null);
    // One per offending module, so the message is there whichever file you open.
    expect(res.errors.map((error) => error.path)).toEqual([
      "/config.val.ts",
      "/settings.val.ts",
    ]);
    for (const error of res.errors) {
      expect(error.message).toContain(
        "'/config.val.ts' and '/settings.val.ts'",
      );
    }
  });
});

/**
 * The `studio` section: how the Studio behaves for this project's editors.
 *
 * One three-valued field so far, and the three values are the whole point —
 * unset is not off. The Studio's own parser (`readStudioSettings`) has to agree
 * with this schema about that, and nothing else checks the two against each
 * other, so both ends are tested: this file for what the schema accepts, and
 * `studioSettings` for what an unset value MEANS.
 */
describe("the studio section", () => {
  test("a settings module can be defined with it", () => {
    expect(
      c.define("/settings.val.ts", s.settings(), { studio: { tour: false } }),
    ).toBeDefined();
  });

  test("its field is optional, like every other section's", () => {
    const schema = settings();
    expect(schema["executeValidate"]("path" as SourcePath, {})).toEqual(false);
    expect(
      schema["executeValidate"]("path" as SourcePath, { studio: {} }),
    ).toEqual(false);
    // Explicitly unset, which is what the Studio writes when it creates the
    // section for a sibling field. See `useWriteSettingsSection`.
    expect(
      schema["executeValidate"]("path" as SourcePath, {
        studio: { tour: null },
      }),
    ).toEqual(false);
  });

  test("both booleans validate", () => {
    const schema = settings();
    for (const tour of [true, false]) {
      expect(
        schema["executeValidate"]("path" as SourcePath, { studio: { tour } }),
      ).toEqual(false);
    }
  });

  /**
   * Through the deserialized schema, because that is the one the Studio's
   * validation worker runs — a closure does not survive JSON, and a section
   * that validated here and not there would go wrong silently.
   */
  test("a tour that is not a boolean is reported, through deserialize", () => {
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      studio: { tour: "false" },
    });
    expect(Object.keys(res || {})).toEqual(['path?p="studio"."tour"']);
  });

  test("commitMessage takes 'automatic', 'required' or null", () => {
    const schema = settings();
    const values: (StudioCommitMessageMode | null)[] = [
      "automatic",
      "required",
      null,
    ];
    for (const commitMessage of values) {
      expect(
        schema["executeValidate"]("path" as SourcePath, {
          studio: { commitMessage },
        }),
      ).toEqual(false);
    }
  });

  test("a commitMessage outside the enum is reported, through deserialize", () => {
    const schema = deserializeSchema(settings()["executeSerialize"]());
    const res = schema["executeValidate"]("path" as SourcePath, {
      studio: { commitMessage: "always" },
    });
    expect(Object.keys(res || {})).toEqual(['path?p="studio"."commitMessage"']);
  });

  test("serializes as a nullable boolean", () => {
    expect(settings()["executeSerialize"]()).toMatchObject({
      items: {
        studio: {
          type: "settings",
          items: { tour: { type: "boolean", opt: true } },
        },
      },
    });
  });
});

describe("the locales section", () => {
  /** The errors for one settings source, as `path -> messages`. */
  function validate(src: Record<string, unknown>): Record<string, string[]> {
    const errors = settings()["executeValidate"](
      "/settings.val.ts" as SourcePath,
      src,
    );
    if (errors === false) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(errors).map(([path, list]) => [
        path,
        list.map((error) => error.message),
      ]),
    );
  }

  test("a project with no locales section is not translated, and says nothing", () => {
    expect(validate({})).toEqual({});
    expect(validate({ locales: {} })).toEqual({});
  });

  test("canonical tags pass", () => {
    expect(
      validate({
        locales: { available: ["en-US", "fr-FR", "nb-NO"] },
      }),
    ).toEqual({});
  });

  test("a tag that is not canonical names the spelling to use", () => {
    // The case that matters: `nb-no` parses, but nothing else in the stack
    // agrees it is the same string as `nb-NO`.
    expect(
      validate({ locales: { available: ["nb-no"] } })[
        '/settings.val.ts?p="locales"."available".0'
      ],
    ).toEqual(["'nb-no' is not canonical. Write it as 'nb-NO'"]);
  });

  test("an underscore is rejected as the POSIX spelling it is", () => {
    expect(
      validate({ locales: { available: ["nb_NO"] } })[
        '/settings.val.ts?p="locales"."available".0'
      ],
    ).toEqual([
      "'nb_NO' is not a language tag. Language then region, separated by a hyphen — 'nb-NO', not 'nb_NO'",
    ]);
  });

  test("a language declared twice is reported on the repeat, not on the list", () => {
    // The second `en-US` is the one to delete, so that is the row that carries
    // the error — a message on the list itself would not say which.
    expect(
      validate({ locales: { available: ["en-US", "nb-NO", "en-US"] } }),
    ).toEqual({
      '/settings.val.ts?p="locales"."available".2': [
        "'en-US' is declared twice",
      ],
    });
  });

  test("the section survives a hand-written module of the wrong shape", () => {
    // Validation runs against whatever is in the file, including the shapes the
    // per-key pass is reporting in the same breath. The cross-key rule must not
    // throw on its way past them.
    expect(() => validate({ locales: { available: "en-US" } })).not.toThrow();
    expect(() => validate({ locales: { available: [1, null] } })).not.toThrow();
  });

  test("the rules survive serialization, so the Studio runs them too", () => {
    // The Studio's validation worker never sees `settings()` — it deserializes
    // a schema that arrived as JSON. A closure cannot make that trip, which is
    // why the section is named in the serialized schema and the rules are
    // looked up again on the way back.
    const serialized = settings()["executeSerialize"]();
    expect(serialized).toMatchObject({
      items: { locales: { section: "locales" } },
    });
    const errors = deserializeSchema(serialized)["executeValidate"](
      "/settings.val.ts" as SourcePath,
      { locales: { available: ["en-US", "nb-NO", "en-US"] } },
    );
    expect(
      errors &&
        errors['/settings.val.ts?p="locales"."available".2' as SourcePath].map(
          (error) => error.message,
        ),
    ).toEqual(["'en-US' is declared twice"]);
  });

  test("a section name this Val does not know leaves the rest of the schema working", () => {
    // A schema written by a newer Val. Its rules cannot run — there is nothing
    // here to run — but the shape still validates and a typo is still reported,
    // which is better than refusing the schema outright.
    const serialized = settings()["executeSerialize"]();
    if (serialized.type !== "settings")
      throw new Error("not a settings schema");
    const locales = serialized.items["locales"];
    if (locales?.type !== "settings") throw new Error("no locales section");
    const schema = deserializeSchema({
      ...serialized,
      items: {
        ...serialized.items,
        locales: { ...locales, section: "locales-v2" },
      },
    });
    expect(
      schema["executeValidate"]("/settings.val.ts" as SourcePath, {
        locales: { available: ["en-US", "en-US"] },
      }),
    ).toEqual(false);
    const errors = schema["executeValidate"]("/settings.val.ts" as SourcePath, {
      locales: { availabel: ["en-US"] },
    });
    expect(
      errors &&
        errors['/settings.val.ts?p="locales"' as SourcePath].map(
          (error) => error.message,
        ),
    ).toEqual([
      "Unknown settings key: 'availabel'. Expected one of: 'available'",
    ]);
  });

  test("s.settings() declares the section, so a project can be typed against it", () => {
    const module = c.define(
      "/settings.val.ts" as ModuleFilePath,
      s.settings(),
      {
        locales: { available: ["en-US", "nb-NO"] },
      },
    );
    expect(module).toBeDefined();
  });
});

describe("the access section", () => {
  /** The errors for one settings source, as `path -> messages`. */
  function validate(src: Record<string, unknown>): Record<string, string[]> {
    const errors = settings()["executeValidate"](
      "/settings.val.ts" as SourcePath,
      src,
    );
    if (errors === false) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(errors).map(([path, list]) => [
        path,
        list.map((error) => error.message),
      ]),
    );
  }

  const roles = {
    contributor: ["val:proposal:write", "val:assistant:use"],
    publisher: ["val:publish", "val:proposal:merge"],
    admin: ["val:settings:write"],
    seo: ["seo:edit"],
  };

  test("a project with no access section says nothing, and is valid", () => {
    expect(validate({})).toEqual({});
    expect(validate({ access: {} })).toEqual({});
    expect(
      validate({ access: { roles: null, members: null, default: null } }),
    ).toEqual({});
  });

  test("a complete section is valid, project permissions included", () => {
    expect(
      validate({
        access: {
          roles,
          members: {
            usr_7f3a91: { roles: ["publisher", "admin"] },
            "lena@company.com": { roles: ["seo"] },
            usr_ola: {},
          },
          default: ["contributor"],
        },
      }),
    ).toEqual({});
  });

  test("a member is always an object, so a bare array is reported", () => {
    const errors = validate({
      access: {
        roles,
        members: { usr_7f3a91: ["admin"] },
        default: ["contributor", "admin"],
      },
    });
    expect(Object.keys(errors)).toEqual([
      '/settings.val.ts?p="access"."members"."usr_7f3a91"',
    ]);
  });

  test("a member naming a role that does not exist is reported on the name", () => {
    expect(
      validate({
        access: {
          roles,
          members: { usr_x: { roles: ["admin", "shipper"] } },
        },
      }),
    ).toEqual({
      '/settings.val.ts?p="access"."members"."usr_x"."roles".1': [
        "'shipper' is not a role. Roles: contributor, publisher, admin, seo.",
      ],
    });
  });

  test("default naming a role that does not exist is reported too", () => {
    expect(
      validate({
        access: {
          roles,
          members: { usr_x: { roles: ["admin"] } },
          default: ["contributer"],
        },
      }),
    ).toEqual({
      '/settings.val.ts?p="access"."default".0': [
        "'contributer' is not a role. Roles: contributor, publisher, admin, seo.",
      ],
    });
  });

  test("a val: permission Val does not define is an error; a project's is not", () => {
    const errors = validate({
      access: {
        roles: { ...roles, typo: ["val:publsh", "anything:goes"] },
        members: { usr_x: { roles: ["admin"] } },
      },
    });
    expect(Object.keys(errors)).toEqual([
      '/settings.val.ts?p="access"."roles"."typo".0',
    ]);
    expect(errors['/settings.val.ts?p="access"."roles"."typo".0'][0]).toMatch(
      /^'val:publsh' is not one of Val's permissions/,
    );
  });

  test("nobody left able to change settings is an error on the section", () => {
    expect(
      validate({
        access: {
          roles,
          members: { usr_x: { roles: ["publisher"] } },
          default: ["contributor"],
        },
      }),
    ).toEqual({
      '/settings.val.ts?p="access"': [
        "Nobody can change these settings: no role held by anyone grants 'val:settings:write'. Give it to a role someone holds, or to one in default.",
      ],
    });
  });

  test("an email entry counts as someone who can change settings", () => {
    expect(
      validate({
        access: {
          roles,
          members: { "erik@company.com": { roles: ["admin"] } },
        },
      }),
    ).toEqual({});
  });

  test("a level other than read, write or null is reported", () => {
    const errors = validate({
      access: {
        roles,
        members: {
          usr_x: { roles: ["admin"] },
          usr_ola: { locales: { "nb-NO": "edit" } },
        },
      },
    });
    expect(Object.keys(errors).some((path) => path.includes('"usr_ola"'))).toBe(
      true,
    );
  });

  test("the section survives a hand-written module of the wrong shape", () => {
    expect(() => validate({ access: { roles: "admin" } })).not.toThrow();
    expect(() =>
      validate({ access: { roles: { a: "x" }, members: [1], default: 3 } }),
    ).not.toThrow();
    expect(() =>
      validate({ access: { members: { usr_x: { roles: [1, null] } } } }),
    ).not.toThrow();
  });

  test("the rules survive serialization, so the Studio runs them too", () => {
    const serialized = settings()["executeSerialize"]();
    expect(serialized).toMatchObject({
      items: { access: { section: "access" } },
    });
    const roundTripped = deserializeSchema(serialized);
    const errors = roundTripped["executeValidate"](
      "/settings.val.ts" as SourcePath,
      {
        access: { roles, members: { usr_x: { roles: ["shipper"] } } },
      },
    );
    expect(errors).not.toBe(false);
  });
});
