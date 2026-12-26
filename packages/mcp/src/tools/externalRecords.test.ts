import { initVal, modules } from "@valbuild/core";
import { defineExternal, type ValServerConfig } from "@valbuild/server";
import { externalRegistryOf } from "@valbuild/server/internal";
import { createValTools } from "./createValTools";
import { CTX } from "./toolsFixture";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * An external record's entries are in the app's own store, which these tools
 * do not reach. They say so, rather than answer about the marker that is in the
 * module in their place.
 */
const { s, c, config } = initVal();
const productsVal = c.define(
  "/content/products.val.ts",
  s.record(s.object({ title: s.string() })).external("products", "public"),
  c.external(),
);
const PRODUCTS = "/content/products.val.ts";

function registryOf(external: unknown) {
  const registry = externalRegistryOf(external);
  if (registry === null) throw new Error("no registry");
  return registry;
}

function setup() {
  const { entry, modules: collect } = defineExternal();
  const serverConfig: ValServerConfig = {
    mode: "fs",
    cwd: mkdtempSync(join(tmpdir(), "val-external-tools-")),
    valContentUrl: "http://localhost:4000",
    route: "/api/val",
    config,
    external: registryOf(
      collect([
        entry(productsVal, {
          keys: async () => ({ keys: ["tea", "mug"], cursor: null }),
          get: async () => ({ tea: { title: "Tea" }, mug: { title: "Mug" } }),
          put: async () => {},
          delete: async () => {},
        }),
      ]),
    ),
  };
  return createValTools(
    modules(config, [{ def: async () => ({ default: productsVal }) }]),
    serverConfig,
  );
}

test.each([
  ["get_source", {}],
  ["get_record_keys", {}],
  ["count_entries", {}],
  ["empty_at_path", { destinationPath: ["new"] }],
  ["duplicate_source", { sourcePath: ["tea"], destinationPath: ["tea-2"] }],
  [
    "create_patch",
    // Over an entry the store has: it was accepted, and unchecked.
    { patch: [{ op: "add", path: ["tea"], value: { title: 3 } }] },
  ],
])("%s says where the entries are, and changes nothing", async (tool, args) => {
  const tools = setup();
  const res = await tools.call(
    tool,
    { moduleFilePath: PRODUCTS, ...args },
    CTX,
  );
  expect(res).toMatchObject({
    status: "error",
    code: "unsupported",
    message: expect.stringContaining("the app's own store ('products')"),
  });
  expect(await tools.call("get_patches", {}, CTX)).toMatchObject({
    status: "ok",
    data: [],
  });
});
