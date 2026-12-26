import { randomUUID } from "crypto";
import {
  initVal,
  modules,
  type ModuleFilePath,
  type PatchId,
} from "@valbuild/core";
import type { Patch } from "@valbuild/core/patch";
import { createValRuntime } from "./createValRuntime";
import { defineExternal, err } from "./externalRecords";
import type { ExternalCallOpts } from "./externalRegistry";
import { InMemoryPatchStore } from "./ValPatchStore";

/**
 * References into an external record as the SERVER checks them: the Validate
 * page and the MCP tools. The Studio's own checks and the publish are driven in
 * `scenarios/src/externalReferences.scenario.test.ts`.
 */
const { s, c, config } = initVal();
const videosVal = c.define(
  "/content/videos.val.ts",
  s.record(s.object({ title: s.string() })).external("videos", "server-only"),
  c.external(),
);
const pageVal = c.define(
  "/content/page.val.ts",
  s.object({ video: s.keyOf(videosVal), other: s.keyOf(videosVal) }),
  { video: "a", other: "b" },
);
const kbVal = c.define(
  "/content/kb.val.ts",
  s.record(s.object({ video: s.keyOf(videosVal) })).jsonValues(),
  { x: c.json(() => Promise.resolve({ default: { video: "a" } })) },
);

async function start() {
  const rows = new Set(["a", "b"]);
  const calls: string[][] = [];
  const state = { down: false };
  const { entry, modules: collect } = defineExternal({ retry: false });
  const { ops } = await createValRuntime(
    modules(config, [
      { def: async () => ({ default: videosVal }) },
      { def: async () => ({ default: pageVal }) },
      { def: async () => ({ default: kbVal }) },
    ]),
    "/api/val",
    {
      sourceFiles: {},
      patchStore: new InMemoryPatchStore(),
      external: collect([
        entry(videosVal, {
          keys: async () => ({ keys: [...rows], cursor: null }),
          get: async (keys, { author }) => {
            if (author !== undefined) rows.add("unlisted");
            calls.push([...keys].sort());
            if (state.down) return err({ message: "reset", retryable: true });
            return Object.fromEntries(
              keys.filter((key) => rows.has(key)).map((k) => [k, { title: k }]),
            );
          },
          put: async () => {},
          delete: async () => {},
        }),
      ]),
    },
    config,
  );
  return {
    rows,
    calls,
    state,
    edit: async (path: string, patch: Patch) =>
      ops.createPatch(
        path as ModuleFilePath,
        patch,
        randomUUID() as PatchId,
        { type: "head", headBaseSha: await ops.getBaseSha() },
        null,
        null,
      ),
    messages: async (external: ExternalCallOpts = {}, video = "a") => {
      const { errors } = await ops.validateSources(
        await ops.getSchemas(),
        {
          ...(await ops.getSources()).sources,
          ["/content/page.val.ts" as ModuleFilePath]: { video, other: "b" },
        },
        undefined,
        undefined,
        undefined,
        external,
      );
      return Object.values(errors)
        .flatMap((module) => Object.values(module.validations).flat())
        .map((error) => error.message);
    },
  };
}

test("references that hold are no errors, and the store is asked once for all modules", async () => {
  const { messages, calls } = await start();
  expect(await messages()).toEqual([]);
  expect(calls).toEqual([["a", "b"]]);
});

test("a missing entry is named; the others stay valid", async () => {
  const { messages, rows } = await start();
  rows.delete("b");
  expect(await messages()).toEqual([
    "There is no 'b' in videos. Pick another entry, or remove this reference.",
  ]);
});

test("an entry the adapter shows only an editor is there for an editor", async () => {
  const { messages } = await start();
  expect(await messages({}, "unlisted")).toEqual([
    "There is no 'unlisted' in videos. Pick another entry, or remove this reference.",
  ]);
  expect(await messages({ author: { id: "editor-1" } }, "unlisted")).toEqual(
    [],
  );
});

test("pending edits of the record count", async () => {
  const { messages, rows, edit } = await start();
  rows.delete("b");
  await edit("/content/videos.val.ts", [
    { op: "add", path: ["b"], value: { title: "B" } },
  ]);
  expect(await messages()).toEqual([]);
  await edit("/content/videos.val.ts", [{ op: "remove", path: ["a"] }]);
  expect(await messages()).toHaveLength(2);
});

test("a store that does not answer is not a missing entry", async () => {
  const { messages, state } = await start();
  state.down = true;
  const found = await messages();
  expect(found).toHaveLength(3);
  for (const message of found) {
    expect(message).toMatch(/^Could not check that '[ab]' is in videos\./);
  }
});
