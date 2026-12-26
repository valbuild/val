import { Internal, initVal, modules } from "@valbuild/core";
import { defineExternal, type ExternalRecords } from "./externalRecords";
import { createValOps, initHandlerOptions } from "./valServerConfig";
import { findExternalSetupErrors } from "./externalSetup";

/**
 * An `.external()` module with no adapter is a module error, at startup,
 * naming the label -- whatever the compiler did or did not see. Driven
 * through the configuration path every framework binding takes
 * (`initHandlerOptions`, then `createValOps`).
 */
const { s, c, config } = initVal();

const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
const documentsVal = c.define(
  "/content/documents.val.ts",
  s.record(s.object({ title: s.string() })).external("documents", "public"),
  c.external(),
);

const valModules = modules(config, [
  { def: async () => ({ default: postsVal }) },
  { def: async () => ({ default: documentsVal }) },
]);

const adapter = {
  keys: async () => ({ keys: [], cursor: null }),
  get: async () => ({}),
  put: async () => {},
  delete: async () => {},
};

/**
 * `ExternalRecords` with no type argument is the widest registry: the
 * annotation a project can use to opt out of the compile-time check, which is
 * exactly what this check stands behind.
 */
async function moduleErrorsWith(external: ExternalRecords | undefined) {
  const options = await initHandlerOptions(
    "/api/val",
    { sourceFiles: {}, ...(external !== undefined ? { external } : {}) },
    config,
  );
  return createValOps(valModules, options).getModuleErrors();
}

describe("an .external() module needs an adapter", () => {
  test("no external option at all", async () => {
    const errors = await moduleErrorsWith(undefined);
    expect(errors.map((e) => e.path)).toEqual([
      "/content/posts.val.ts",
      "/content/documents.val.ts",
    ]);
    expect(errors[0].message).toMatch(/\.external\("posts"\).*`external`/);
  });

  test("an option that binds only some labels names the missing one", async () => {
    const { entry, modules: collect } = defineExternal();
    const errors = await moduleErrorsWith(collect([entry(postsVal, adapter)]));
    expect(errors).toHaveLength(1);
    expect(errors[0].path).toBe("/content/documents.val.ts");
    expect(errors[0].message).toMatch(
      /\/content\/documents\.val\.ts.*"documents".*Add entry\(/,
    );
  });

  test("every label bound: no errors", async () => {
    const { entry, modules: collect } = defineExternal();
    expect(
      await moduleErrorsWith(
        collect([entry(postsVal, adapter), entry(documentsVal, adapter)]),
      ),
    ).toEqual([]);
  });

  test("two modules with one label are an error naming both, bound or not", () => {
    const schema = s
      .record(s.string())
      .external("posts", "public")
      ["executeSerialize"]();
    const [first, second] = ["/content/a.val.ts", "/content/b.val.ts"].map(
      (path) =>
        Internal.splitModuleFilePathAndModulePath(
          Internal.getValPath(c.define(path, s.string(), ""))!,
        )[0],
    );
    const errors = findExternalSetupErrors(
      new Map([
        [first, schema],
        [second, schema],
      ]),
      null,
    );
    expect(errors.map((e) => e.path)).toEqual([first, second]);
    expect(errors[1].message).toContain(first);
    expect(errors[1].message).toContain(second);
  });
});
