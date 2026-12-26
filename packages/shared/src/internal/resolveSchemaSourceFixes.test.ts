import {
  Internal,
  initVal,
  type ModuleFilePath,
  type SerializedSchema,
  type Source,
  type SourcePath,
  type ValidationError,
  type ValidationFix,
  type ValModule,
} from "@valbuild/core";
import {
  isSchemaSourceFixError,
  keyOfRecordPath,
  resolveSchemaSourceFixes,
  resolveSchemaSourceFixForError,
} from "./resolveSchemaSourceFixes";

const { s, c } = initVal();

function getTestData(valModules: ValModule<Source>[]) {
  const schemas: Record<ModuleFilePath, SerializedSchema> = {};
  const sources: Record<ModuleFilePath, Source> = {};
  for (const valModule of valModules) {
    const moduleFilePath = Internal.getValPath(
      valModule,
    ) as unknown as ModuleFilePath;
    const schema = Internal.getSchema(valModule)?.["executeSerialize"]();
    if (!schema) throw new Error("Schema not found");
    schemas[moduleFilePath] = schema;
    const source = Internal.getSource(valModule);
    if (source === undefined) throw new Error("Source not found");
    sources[moduleFilePath] = source;
  }
  return { schemas, sources };
}

describe("resolveSchemaSourceFixes", () => {
  test("errors without keyof/router fixes pass through unchanged", () => {
    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        { message: "Required field" },
        { message: "Missing metadata", fixes: ["image:check-metadata"] },
        { message: "Missing metadata", fixes: ["file:add-metadata"] },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas: {},
      sources: {},
    });
    expect(result).toEqual(errors);
  });

  test("keyof:check-keys — valid key drops error", () => {
    const pages = c.define(
      "/content/pages.val.ts",
      s.record(s.object({ title: s.string() })),
      { home: { title: "Home" }, about: { title: "About" } },
    );
    const { schemas, sources } = getTestData([pages]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/ref.val.ts" as SourcePath]: [
        {
          message: "keyof check",
          fixes: ["keyof:check-keys"],
          value: {
            key: "home",
            sourcePath: "/content/pages.val.ts" as SourcePath,
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    expect(result).toEqual({});
  });

  test("keyof:check-keys — invalid key surfaces with 'did you mean' suggestion", () => {
    const pages = c.define(
      "/content/pages.val.ts",
      s.record(s.object({ title: s.string() })),
      { home: { title: "Home" }, about: { title: "About" } },
    );
    const { schemas, sources } = getTestData([pages]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/ref.val.ts" as SourcePath]: [
        {
          message: "keyof check",
          fixes: ["keyof:check-keys"],
          value: {
            key: "hone",
            sourcePath: "/content/pages.val.ts" as SourcePath,
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    const message =
      result["/content/ref.val.ts" as SourcePath]?.[0]?.message ?? "";
    expect(message).toContain("hone");
    expect(message).toContain("Closest match: 'home'");
    expect(message).toContain("about");
    expect(
      result["/content/ref.val.ts" as SourcePath]?.[0]?.fixes,
    ).toBeUndefined();
  });

  test("keyof:check-keys — array source with numeric key is not treated as valid", () => {
    // Schema says record but the source is (accidentally) an array. A numeric
    // string key like "0" satisfies `"0" in ["x", "y"]`, so without the
    // Array.isArray guard the error would be wrongly resolved as valid.
    const data = c.define("/content/data.val.ts", s.record(s.string()), {
      a: "x",
    });
    const { schemas } = getTestData([data]);
    const sources: Record<ModuleFilePath, Source> = {
      ["/content/data.val.ts" as ModuleFilePath]: ["x", "y"],
    };

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/ref.val.ts" as SourcePath]: [
        {
          message: "keyof check",
          fixes: ["keyof:check-keys"],
          value: {
            key: "0",
            sourcePath: "/content/data.val.ts" as SourcePath,
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, { schemas, sources });
    // The error must surface (not be dropped) and lose its auto-fix.
    expect(result["/content/ref.val.ts" as SourcePath]).toHaveLength(1);
    expect(
      result["/content/ref.val.ts" as SourcePath]?.[0]?.fixes,
    ).toBeUndefined();
  });

  test("keyof:check-keys — missing value yields typeError", () => {
    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/ref.val.ts" as SourcePath]: [
        { message: "keyof check", fixes: ["keyof:check-keys"] },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas: {},
      sources: {},
    });
    const error = result["/content/ref.val.ts" as SourcePath]?.[0];
    expect(error?.typeError).toBe(true);
    expect(error?.message).toContain("version mismatch");
  });

  test("router:check-route — valid route drops error", () => {
    const router = c.define(
      "/content/router.val.ts",
      s.record(s.string()).router(Internal.nextAppRouter),
      { "/blog/post-1": "post-1", "/blog/post-2": "post-2" },
    );
    const { schemas, sources } = getTestData([router]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        {
          message: "router check",
          fixes: ["router:check-route"],
          value: { route: "/blog/post-1" },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    expect(result).toEqual({});
  });

  test("router:check-route — invalid route surfaces with 'did you mean'", () => {
    const router = c.define(
      "/content/router.val.ts",
      s.record(s.string()).router(Internal.nextAppRouter),
      { "/blog/post-1": "post-1", "/blog/post-2": "post-2" },
    );
    const { schemas, sources } = getTestData([router]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        {
          message: "router check",
          fixes: ["router:check-route"],
          value: { route: "/blog/post-3" },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    const message =
      result["/content/page.val.ts" as SourcePath]?.[0]?.message ?? "";
    expect(message).toContain("/blog/post-3");
    expect(message).toContain("/blog/post-1");
    expect(message).toContain("/blog/post-2");
    expect(
      result["/content/page.val.ts" as SourcePath]?.[0]?.fixes,
    ).toBeUndefined();
  });

  test("router:check-route — include pattern matching route is dropped", () => {
    const router = c.define(
      "/content/router.val.ts",
      s.record(s.string()).router(Internal.nextAppRouter),
      { "/blog/post-1": "post-1", "/shop/item-1": "item-1" },
    );
    const { schemas, sources } = getTestData([router]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        {
          message: "router check",
          fixes: ["router:check-route"],
          value: {
            route: "/blog/post-1",
            include: { source: "^\\/blog\\/", flags: "" },
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    expect(result).toEqual({});
  });

  test("router:check-route — excluded route remains", () => {
    const router = c.define(
      "/content/router.val.ts",
      s.record(s.string()).router(Internal.nextAppRouter),
      { "/blog/post-1": "post-1", "/shop/item-1": "item-1" },
    );
    const { schemas, sources } = getTestData([router]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        {
          message: "router check",
          fixes: ["router:check-route"],
          value: {
            route: "/shop/item-1",
            exclude: { source: "^\\/shop\\/", flags: "" },
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    expect(result["/content/page.val.ts" as SourcePath]).toHaveLength(1);
  });

  test("router:check-route — no router modules produces explanatory error", () => {
    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/page.val.ts" as SourcePath]: [
        {
          message: "router check",
          fixes: ["router:check-route"],
          value: { route: "/some/route" },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas: {},
      sources: {},
    });
    const message =
      result["/content/page.val.ts" as SourcePath]?.[0]?.message ?? "";
    expect(message).toContain("No router modules found");
  });

  /**
   * A link to an external URL validates once the URL is a key of a module on
   * `externalPageRouter` — `mailto:` included. When it is not there yet, the
   * message has to say so and say where, or the reader (an editor, or the
   * assistant) concludes the link cannot be made at all.
   */
  describe("router:check-route — a link to an external URL", () => {
    const pages = c.define(
      "/app/[slug]/page.val.ts",
      s.record(s.string()).router(Internal.nextAppRouter),
      { "/om-oss": "Om oss", "/kontakt": "Kontakt" },
    );
    const externalPages = c.define(
      "/externalPages.val.ts",
      s.record(s.string()).router(Internal.externalPageRouter),
      { "mailto:hei@example.com": "Mail", "https://example.com": "Example" },
    );

    /** The message a richtext link to `href` ends up with, or null when valid. */
    function linkMessage(
      href: string,
      routers: ValModule<Source>[],
      // `a: true` validates with a plain `s.route()`: the same schema.
      link: ReturnType<typeof s.route> = s.route(),
    ): string | null {
      const contact = c.define(
        "/content/contact.val.ts",
        s.object({ text: s.richtext({ a: link }) }),
        {
          text: [
            {
              tag: "p",
              children: [{ tag: "a", href, children: ["Write to us"] }],
            },
          ],
        },
      );
      const errors = Internal.getSchema(contact)?.["executeValidate"](
        "/content/contact.val.ts" as SourcePath,
        Internal.getSource(contact),
      );
      if (!errors) throw new Error("Expected the link to carry a route marker");
      const { schemas, sources } = getTestData(routers);
      const result = resolveSchemaSourceFixes(errors, {
        schemas,
        sources: sources as Record<ModuleFilePath, Source>,
      });
      const remaining = Object.values(result).flat();
      return remaining.length === 0 ? null : remaining[0].message;
    }

    test("a mailto: that is listed is a valid link", () => {
      expect(
        linkMessage("mailto:hei@example.com", [pages, externalPages]),
      ).toBe(null);
    });

    test("a mailto: that is not listed names the module to add it to", () => {
      const message = linkMessage("mailto:post@example.com", [
        pages,
        externalPages,
      ]);
      expect(message).toContain(
        "External URLs are listed in /externalPages.val.ts: add 'mailto:post@example.com' as a key there, then link to it.",
      );
    });

    test("a URL is only compared with other URLs, never with page routes", () => {
      const message =
        linkMessage("mailto:post@example.com", [pages, externalPages]) ?? "";
      expect(message).toContain("Closest match: 'mailto:hei@example.com'");
      expect(message).not.toContain("/om-oss");
      expect(message).not.toContain("/kontakt");
    });

    test("a URL two modules list is suggested once", () => {
      const moreLinks = c.define(
        "/moreLinks.val.ts",
        s.record(s.string()).router(Internal.externalPageRouter),
        { "mailto:hei@example.com": "Mail" },
      );
      const message =
        linkMessage("mailto:post@example.com", [
          pages,
          externalPages,
          moreLinks,
        ]) ?? "";
      expect(message.split("'mailto:hei@example.com'")).toHaveLength(2);
      expect(message).toContain(
        "External URLs are listed in /externalPages.val.ts, /moreLinks.val.ts: add 'mailto:post@example.com' as a key in one of them, then link to it.",
      );
    });

    test("a page route that does not exist gets no external hint", () => {
      const message = linkMessage("/om-oss2", [pages, externalPages]) ?? "";
      expect(message).toContain("Closest match: '/om-oss'");
      expect(message).not.toContain("External URLs");
    });

    test("with no module of external URLs, it says how to make one", () => {
      const message = linkMessage("tel:22204000", [pages]) ?? "";
      expect(message).toContain("No module lists external URLs");
      expect(message).toContain("s.router(externalPageRouter, item)");
      expect(message).toContain("'tel:22204000'");
    });

    test("a module that narrowed its schemes is not offered for another one", () => {
      const httpsOnly = c.define(
        "/externalPages.val.ts",
        s
          .record(s.string())
          .router(Internal.externalPageRouter({ schemes: ["https"] })),
        { "https://example.com": "Example" },
      );
      const message = linkMessage("mailto:post@example.com", [
        pages,
        httpsOnly,
      ]);
      expect(message).toContain(
        'None of the modules that list external URLs allow "mailto:" (/externalPages.val.ts allows https).',
      );
      expect(message).not.toContain("add 'mailto:post@example.com'");
    });

    test("a page route without its slash still gets the page it meant", () => {
      const message = linkMessage("om-oss", [pages, externalPages]) ?? "";
      expect(message).toContain("Closest match: '/om-oss'");
    });

    test("a field whose include refuses the URL is not told to list it", () => {
      const message =
        linkMessage(
          "mailto:post@example.com",
          [pages, externalPages],
          s.route().include(/^\//),
        ) ?? "";
      expect(message).toContain("This field does not accept it either");
      expect(message).not.toContain("add 'mailto:post@example.com'");
    });

    test("an address without a scheme is told it needs one", () => {
      const message =
        linkMessage("www.example.com", [pages, externalPages]) ?? "";
      expect(message).toContain(
        "must start with a scheme, like https:// or mailto:, and be added as a key in /externalPages.val.ts.",
      );
    });

    test("a scheme that runs code is refused, not offered a module", () => {
      const message =
        linkMessage("javascript:alert(1)", [pages, externalPages]) ?? "";
      expect(message).toContain('"javascript:" cannot be used in a link');
      expect(message).not.toContain("add 'javascript:alert(1)'");
    });
  });

  test("mix: some errors resolved, some rewritten, some untouched", () => {
    const pages = c.define(
      "/content/pages.val.ts",
      s.record(s.object({ title: s.string() })),
      { home: { title: "Home" } },
    );
    const { schemas, sources } = getTestData([pages]);

    const errors: Record<SourcePath, ValidationError[]> = {
      ["/content/ref.val.ts" as SourcePath]: [
        { message: "type error" },
        { message: "image meta", fixes: ["image:check-metadata"] },
        {
          message: "keyof check valid",
          fixes: ["keyof:check-keys"],
          value: {
            key: "home",
            sourcePath: "/content/pages.val.ts" as SourcePath,
          },
        },
        {
          message: "keyof check invalid",
          fixes: ["keyof:check-keys"],
          value: {
            key: "nope",
            sourcePath: "/content/pages.val.ts" as SourcePath,
          },
        },
      ],
    };
    const result = resolveSchemaSourceFixes(errors, {
      schemas,
      sources: sources as Record<ModuleFilePath, Source>,
    });
    // type error, image meta (passthrough), invalid keyof → 3 entries (valid keyof dropped)
    expect(result["/content/ref.val.ts" as SourcePath]).toHaveLength(3);
  });
});

describe("resolveSchemaSourceFixForError", () => {
  test("returns null for unrelated fix codes", () => {
    expect(
      resolveSchemaSourceFixForError(
        { message: "x", fixes: ["image:check-metadata"] },
        { schemas: {}, sources: {} },
      ),
    ).toBeNull();
  });

  test("returns null for errors without fixes", () => {
    expect(
      resolveSchemaSourceFixForError(
        { message: "x" },
        { schemas: {}, sources: {} },
      ),
    ).toBeNull();
  });
});

describe("record:fill-keys", () => {
  const at = "/content/page.val.ts" as SourcePath;

  /** A project whose settings declare `available`. */
  function project(available: string[]) {
    const settings = c.define("/settings.val.ts", s.settings(), {
      locales: { available },
    });
    return getTestData([settings]);
  }

  /** The error a declared-key record raises, before it is resolved. */
  function unresolved(value: {
    present: string[];
    declared: string[] | null;
  }): Record<SourcePath, ValidationError[]> {
    return {
      [at]: [
        {
          message: "Did not validate record keys.",
          fixes: ["record:fill-keys"],
          value,
        },
      ],
    };
  }

  test("a literal union brings its own keys, and a complete record resolves away", () => {
    expect(
      resolveSchemaSourceFixes(
        unresolved({ present: ["a", "b"], declared: ["a", "b"] }),
        project([]),
      ),
    ).toEqual({});
  });

  test("a missing key is named, and the null is explained", () => {
    const result = resolveSchemaSourceFixes(
      unresolved({ present: ["a"], declared: ["a", "b"] }),
      project([]),
    );
    expect(result[at][0].message).toContain("Missing key: 'b'");
    expect(result[at][0].message).toContain("null, not absent");
    expect(result[at][0].fixes).toBeUndefined();
    expect(result[at][0].value).toEqual({
      missing: ["b"],
      declared: ["a", "b"],
    });
  });

  test("several missing keys read as a plural, in declaration order", () => {
    const result = resolveSchemaSourceFixes(
      unresolved({ present: ["b"], declared: ["a", "b", "c"] }),
      project([]),
    );
    expect(result[at][0].message).toContain("Missing keys: 'a', 'c'");
  });

  test("a locale record takes its keys from the settings module", () => {
    expect(
      resolveSchemaSourceFixes(
        unresolved({ present: ["en-US", "nb-NO"], declared: null }),
        project(["en-US", "nb-NO"]),
      ),
    ).toEqual({});
    const result = resolveSchemaSourceFixes(
      unresolved({ present: ["en-US"], declared: null }),
      project(["en-US", "nb-NO"]),
    );
    expect(result[at][0].message).toContain("Missing key: 'nb-NO'");
  });

  test("a project with no languages requires nothing of a locale record", () => {
    // The locale field's own check already says the project has declared none.
    // Demanding entries for a list that does not exist would be a second error
    // about the same missing decision.
    expect(
      resolveSchemaSourceFixes(
        unresolved({ present: [], declared: null }),
        project([]),
      ),
    ).toEqual({});
  });

  test("a malformed error value is reported as a version mismatch, not a crash", () => {
    const result = resolveSchemaSourceFixes(
      {
        [at]: [
          {
            message: "Did not validate record keys.",
            fixes: ["record:fill-keys"],
            value: { declared: ["a"] },
          },
        ],
      },
      project([]),
    );
    expect(result[at][0].typeError).toBe(true);
  });
});

describe("locale:check-locale", () => {
  /** A project whose settings declare `available`, plus one locale field. */
  function project(available: unknown) {
    const settings = c.define("/settings.val.ts", s.settings(), {
      locales: { available: available as string[] },
    });
    const page = c.define(
      "/content/page.val.ts",
      s.object({ locale: s.locale() }),
      { locale: "nb-NO" },
    );
    return getTestData([settings, page]);
  }

  /** The error a locale field raises, before it is resolved. */
  function unresolved(locale: string): Record<SourcePath, ValidationError[]> {
    return {
      ['/content/page.val.ts?p="locale"' as SourcePath]: [
        {
          message: "Did not validate locale.",
          fixes: ["locale:check-locale"],
          value: {
            locale,
            sourcePath: '/content/page.val.ts?p="locale"',
          },
        },
      ],
    };
  }

  const at = '/content/page.val.ts?p="locale"' as SourcePath;

  test("a declared language resolves away", () => {
    const result = resolveSchemaSourceFixes(
      unresolved("nb-NO"),
      project(["en-US", "nb-NO"]),
    );
    expect(result).toEqual({});
  });

  test("an undeclared language names the ones the project has", () => {
    const result = resolveSchemaSourceFixes(
      unresolved("sv-SE"),
      project(["en-US", "nb-NO"]),
    );
    expect(result[at][0].message).toBe(
      "'sv-SE' is not one of this project's languages: 'en-US', 'nb-NO'",
    );
    // Resolved: no fix code is left for anything downstream to try to apply.
    expect(result[at][0].fixes).toBeUndefined();
  });

  test("a project with no languages is told to declare them, not that the value is wrong", () => {
    const result = resolveSchemaSourceFixes(unresolved("nb-NO"), project([]));
    expect(result[at][0].message).toContain(
      "Declare them under 'locales.available'",
    );
  });

  test("a project with no settings module at all says the same", () => {
    const result = resolveSchemaSourceFixes(unresolved("nb-NO"), {
      schemas: {},
      sources: {},
    });
    expect(result[at][0].message).toContain(
      "Declare them under 'locales.available'",
    );
  });

  test("a settings module of the wrong shape reads as no languages", () => {
    // Hand-edited, mid-keystroke: the resolver must not throw on its way past.
    expect(() =>
      resolveSchemaSourceFixes(unresolved("nb-NO"), project("en-US")),
    ).not.toThrow();
    expect(() =>
      resolveSchemaSourceFixes(unresolved("nb-NO"), project([1, null])),
    ).not.toThrow();
  });
});

describe("router:check-locale-param", () => {
  const route = "/src/routes/{-$locale}/blog.$slug.val.ts";
  const forgotten = c.define(
    route,
    s.router(Internal.tanstackRouter, { slug: s.string() }, s.string()),
    { "/blog/hello": "Hello" },
  );

  /** The module's own validation, resolved against the whole project. */
  function validate(available: string[] | null) {
    const settings = c.define(
      "/settings.val.ts",
      s.settings(),
      available === null ? {} : { locales: { available } },
    );
    const snapshot = getTestData([settings, forgotten]);
    const errors = Internal.getSchema(forgotten)?.["executeValidate"](
      route as SourcePath,
      Internal.getSource(forgotten),
    );
    return resolveSchemaSourceFixes(errors || {}, snapshot);
  }

  test("a translated project is told which segment, and what to write", () => {
    const result = validate(["en-US", "nb-NO"]);
    const [error] = result[route as SourcePath];
    expect(error.message).toContain("'locale' segment ([[locale]])");
    expect(error.message).toContain(
      "s.router(router, { locale: urlLocale, … }, item)",
    );
    expect(error.fixes).toBeUndefined();
  });

  test("a project that declares no languages is not translated, so it resolves away", () => {
    expect(validate(null)).toEqual({});
    expect(validate([])).toEqual({});
  });
});

/**
 * A marker error is one only the whole project can answer.
 *
 * Every caller that resolves any of them has to resolve all of them: what a
 * caller that misses one shows the user is the marker's own placeholder text —
 * "should typically be processed by Val internally … version mismatch" — which
 * is alarming and says nothing. Two of these leaked through `ValOps` exactly
 * that way, by being added here and not to a condition in the server.
 */
describe("isSchemaSourceFixError", () => {
  const markers: ValidationFix[] = [
    "keyof:check-keys",
    "router:check-route",
    "locale:check-locale",
    "router:check-locale-param",
    "record:fill-keys",
  ];

  test("every fix the resolver answers for is recognised as one", () => {
    for (const fix of markers) {
      expect(isSchemaSourceFixError({ message: "…", fixes: [fix] })).toBe(true);
    }
  });

  test("and it is the same set the resolver takes on", () => {
    // Pinned from the other end: a new marker fix that `resolveSchemaSourceFixForError`
    // answers for and this list does not is the leak, so the two are asserted
    // to agree rather than merely both existing.
    const snapshot = { schemas: {}, sources: {} };
    for (const fix of markers) {
      expect(
        resolveSchemaSourceFixForError(
          { message: "…", fixes: [fix] },
          snapshot,
        ),
      ).not.toBe(null);
    }
  });

  test("an ordinary validation error is not one", () => {
    expect(isSchemaSourceFixError({ message: "Expected 'string'" })).toBe(
      false,
    );
    expect(
      isSchemaSourceFixError({
        message: "…",
        fixes: ["image:check-remote"],
      }),
    ).toBe(false);
  });
});

describe("gallery markers", () => {
  const GALLERY = "/content/images.val.ts" as ModuleFilePath;
  const PAGE = `/content/page.val.ts?p="hero"` as SourcePath;
  const NEW = "/public/val/images/new.png";
  const marker = Internal.media.galleryMarkerOf;
  const error: ValidationError = {
    message: `The gallery does not have an image at '${NEW}'.`,
    value: { path: NEW, gallery: GALLERY, source: { path: NEW } },
    fixes: ["image:check-gallery"],
  };
  const snapshotWith = (entries: Record<string, unknown>) => ({
    schemas: {
      [GALLERY]: { type: "record", item: { type: "object", items: {} } },
    } as unknown as Record<ModuleFilePath, SerializedSchema>,
    sources: { [GALLERY]: entries } as Record<ModuleFilePath, never>,
  });

  test("resolved when the gallery has the image now", () => {
    expect(marker(error)).toEqual({
      path: NEW,
      gallery: GALLERY,
      source: { path: NEW },
    });
    expect(
      resolveSchemaSourceFixForError(error, snapshotWith({ [NEW]: {} })),
    ).toEqual({ status: "resolved" });
  });

  test("remaining, as the field holds it, when the gallery does not", () => {
    expect(
      resolveSchemaSourceFixes({ [PAGE]: [error] }, snapshotWith({})),
    ).toEqual({
      [PAGE]: [{ message: error.message, value: { path: NEW } }],
    });
  });

  test("the gallery is what the Studio re-checks the field against", () => {
    expect(keyOfRecordPath(error)).toBe(GALLERY);
  });
});
