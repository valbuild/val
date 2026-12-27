import { initVal, modules, type ValConfig } from "@valbuild/core";
import { defineExternal } from "./externalRecords";
import { createExternalReaders, externalReadContext } from "./externalReaders";
import {
  externalRegistryOf,
  serializedSchemaOf,
  type ExternalCallOpts,
} from "./externalRegistry";
import { STORE_ONLY } from "./externalReads";
import { createValRuntime } from "./createValRuntime";
import { InMemoryPatchStore } from "./ValPatchStore";

/**
 * Which chain a page's server-side reader puts on top of the store, decided
 * per request the way every draft read is. The draft-mode case, with an
 * editor's patch on top, is driven end to end in
 * `scenarios/src/external.scenario.test.ts`.
 */
const { s, c, config } = initVal();
const postsVal = c.define(
  "/content/posts.val.ts",
  s.record(s.object({ title: s.string() })).external("posts", "public"),
  c.external(),
);
const pagesVal = c.define(
  "/content/pages.val.ts",
  s.record(s.object({ title: s.string() })),
  {},
);
const valModules = modules(config, [
  { def: async () => ({ default: postsVal }) },
  { def: async () => ({ default: pagesVal }) },
]);

const { entry, modules: collect } = defineExternal();
const external = collect([
  entry(postsVal, {
    keys: async () => ({ keys: [], cursor: null }),
    get: async () => ({}),
    put: async () => {},
    delete: async () => {},
  }),
]);

function pathOf(module: unknown) {
  const found = serializedSchemaOf(module);
  if (found === null) throw new Error("not a module");
  return found.moduleFilePath;
}

function counting(valConfig: ValConfig) {
  let started = 0;
  const runtime = () => {
    started++;
    return createValRuntime(
      valModules,
      "/api/val",
      { sourceFiles: {}, patchStore: new InMemoryPatchStore(), external },
      valConfig,
    );
  };
  return { runtime, started: () => started };
}

const noCookies = async () => ({ get: () => undefined });

test("a visitor reads the store, and Val's runtime is never started", async () => {
  const { runtime, started } = counting(config);
  const read = await externalReadContext({
    registry: externalRegistryOf(external),
    runtime,
    isEnabled: async () => false,
    getCookies: noCookies,
  })(pathOf(postsVal));
  expect(read).toMatchObject({ status: "ready", draft: false });
  expect(started()).toBe(0);
});

test("draft mode without a session Val accepts reads the store", async () => {
  const { runtime } = counting(config);
  const read = await externalReadContext({
    registry: externalRegistryOf(external),
    runtime,
    isEnabled: async () => true,
    getCookies: noCookies,
  })(pathOf(postsVal));
  expect(read).toMatchObject({ status: "ready", draft: false });
});

test("a module with no adapter says which option is missing", async () => {
  const { runtime } = counting(config);
  const read = await externalReadContext({
    registry: null,
    runtime,
    isEnabled: async () => false,
    getCookies: noCookies,
  })(pathOf(postsVal));
  expect(read).toMatchObject({ status: "not-external" });
  expect(read.status === "not-external" && read.message).toMatch(
    /`external` option/,
  );
  const plain = await externalReadContext({
    registry: externalRegistryOf(external),
    runtime,
    isEnabled: async () => false,
    getCookies: noCookies,
  })(pathOf(pagesVal));
  expect(plain.status).toBe("not-external");
  // And a page that reads it gets that, never a record with nothing in it.
  const readers = createExternalReaders(
    externalReadContext({
      registry: externalRegistryOf(collect([])),
      runtime,
      isEnabled: async () => false,
      getCookies: noCookies,
    }),
  );
  await expect(readers.all(pathOf(postsVal))).rejects.toThrow("has no adapter");
});

test("a server-only record is read by the server's readers and refused to a page's hooks", async () => {
  const secretVal = c.define(
    "/content/secret.val.ts",
    s.record(s.object({ title: s.string() })).external("secret", "server-only"),
    c.external(),
  );
  let asked = 0;
  const { runtime } = counting(config);
  const readers = createExternalReaders(
    externalReadContext({
      registry: externalRegistryOf(
        collect([
          entry(secretVal, {
            keys: async () => {
              asked++;
              return { keys: ["a"], cursor: null };
            },
            get: async () => {
              asked++;
              return { a: { title: "A" } };
            },
            put: async () => {},
            delete: async () => {},
            count: async () => 1,
          }),
        ]),
      ),
      runtime,
      isEnabled: async () => false,
      getCookies: noCookies,
    }),
  );
  const path = pathOf(secretVal);
  await expect(readers.page(path, null)).rejects.toThrow("fetchVal");
  await expect(readers.byKey(path, ["a"])).rejects.toMatchObject({
    notExternal: true,
  });
  expect(asked).toBe(0);

  const entries = [["a", { title: "A" }]];
  expect(await readers.all(path)).toEqual({ entries, draft: false });
  expect(await readers.entries(path, ["a"])).toEqual({ entries, draft: false });
  expect((await readers.keys(path, { cursor: null, limit: 5 })).keys).toEqual([
    "a",
  ]);
  expect(await readers.count(path)).toEqual({ count: 1, exact: true });
});

test("a visitor is not told how many entries an editor sees", async () => {
  const bound = collect([
    entry(postsVal, {
      keys: async (_args, { author }) => ({
        keys: author === undefined ? ["a"] : ["a", "unlisted"],
        cursor: null,
      }),
      get: async () => ({}),
      put: async () => {},
      delete: async () => {},
    }),
  ]);
  const binding = externalRegistryOf(bound)?.byModule.get(pathOf(postsVal));
  if (binding === undefined) throw new Error("not bound");
  // One set of readers, as an app has: who is asking differs by request.
  let opts: ExternalCallOpts = { author: { id: "editor-1" } };
  const readers = createExternalReaders(async () => ({
    status: "ready",
    binding,
    module: STORE_ONLY,
    draft: false,
    opts,
  }));
  expect(await readers.count(pathOf(postsVal))).toMatchObject({ count: 2 });
  opts = {};
  expect(await readers.count(pathOf(postsVal))).toMatchObject({ count: 1 });
});
