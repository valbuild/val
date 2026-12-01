import { ModuleFilePath, PatchId, initVal } from "@valbuild/core";
import { Script } from "node:vm";
import { transform } from "sucrase";
import fs from "fs";
import path from "node:path";
import os from "node:os";
import { result } from "@valbuild/core/fp";
import synchronizedPrettier from "@prettier/sync";
import { ValOpsFS } from "./ValOpsFS";
import { OrderedPatches, PatchAnalysis } from "./ValOps";

const MODULE_PATH = "/test/page.val.js" as ModuleFilePath;

const { s, c, config } = initVal();

/**
 * The text a publish writes for a `.val.ts` is the text that was there, with
 * the edit and nothing else.
 *
 * TypeScript's printer escapes non-ASCII as `\u` sequences
 * (microsoft/TypeScript#36174), and undoing that with `unescape` also decoded
 * every `%XX` already in the file: a link to `?p=%22%2F%22` became `?p="/"`,
 * which is code -- `"...?p=" / "&canvas=1"`, folded to `NaN` -- and every
 * build made from it failed to render. The templates' "Open Val Studio" link
 * is such a string.
 */
describe("prepare keeps a module's text as it was", () => {
  const createProject = async () => {
    const code = synchronizedPrettier.format(
      `
      import { s, c } from "val.config";

      export default c.define(
        "${MODULE_PATH}",
        s.object({
          title: s.string(),
          href: s.string(),
          place: s.string(),
        }),
        {
          title: "Home",
          href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",
          place: "Blåbærsyltetøy",
        },
      );
      `,
      { filepath: "test.val.ts" },
    );
    const evalModule = (code: string) =>
      new Script(
        transform(code, { transforms: ["imports"] }).code,
      ).runInNewContext({
        exports: {},
        require: (requirePath: string) => {
          if (requirePath === "val.config") {
            return { s, c, config };
          }
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          return require(requirePath);
        },
        module: { exports: {} },
      });
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "prepare-escapes-"));
    const absPath = path.join(rootDir, MODULE_PATH);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, code);
    const ops = new ValOpsFS(
      process.env.VAL_CONTENT_URL || "http://localhost:4000",
      rootDir,
      {
        config,
        modules: [{ def: async () => ({ default: evalModule(code) }) }],
      },
      {
        formatter: (code, filePath) =>
          synchronizedPrettier.format(code, { filepath: filePath }),
        config,
      },
    );
    const prepareWith = async (
      patch: Parameters<typeof ops.createPatch>[1],
    ) => {
      const patchId = crypto.randomUUID() as PatchId;
      const res = await ops.createPatch(
        MODULE_PATH,
        patch,
        patchId,
        { type: "head", headBaseSha: await ops.getBaseSha() },
        null,
        null,
      );
      if (result.isErr(res)) {
        throw new Error(`Could not create patch: ${JSON.stringify(res.error)}`);
      }
      const patchesRes = await ops.fetchPatches({ excludePatchOps: false });
      const analysis: PatchAnalysis & OrderedPatches = {
        ...ops.analyzePatches(patchesRes.patches),
        ...patchesRes,
      };
      return ops.prepare(analysis);
    };
    return { prepareWith };
  };

  test("a string with percent escapes is written as it was, when another field is edited", async () => {
    const { prepareWith } = await createProject();

    const prepared = await prepareWith([
      { op: "replace", path: ["title"], value: "Start" },
    ]);

    expect(prepared.hasErrors).toBe(false);
    const patched = prepared.patchedSourceFiles[MODULE_PATH];
    expect(patched).toContain(`title: "Start"`);
    expect(patched).toContain(
      `href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1"`,
    );
  });

  test("a value written with percent escapes is written as it is", async () => {
    const { prepareWith } = await createProject();

    const prepared = await prepareWith([
      { op: "replace", path: ["href"], value: "/search?q=%2F%20bread" },
    ]);

    expect(prepared.hasErrors).toBe(false);
    expect(prepared.patchedSourceFiles[MODULE_PATH]).toContain(
      `href: "/search?q=%2F%20bread"`,
    );
  });

  test("non-ASCII text is written as it is, not as \\u escapes", async () => {
    const { prepareWith } = await createProject();

    const prepared = await prepareWith([
      { op: "replace", path: ["title"], value: "Bakeriet på hjørnet" },
    ]);

    expect(prepared.hasErrors).toBe(false);
    const patched = prepared.patchedSourceFiles[MODULE_PATH];
    expect(patched).toContain(`title: "Bakeriet på hjørnet"`);
    expect(patched).toContain(`place: "Blåbærsyltetøy"`);
  });
});
