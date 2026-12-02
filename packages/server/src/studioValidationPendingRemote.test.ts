import fs from "fs";
import os from "os";
import path from "path";
import {
  initVal,
  Internal,
  ModuleFilePath,
  PatchId,
  SourcePath,
  ValModules,
} from "@valbuild/core";
import { result } from "@valbuild/core/fp";
import type { Patch } from "@valbuild/core/patch";
import { ValOpsFS } from "./ValOpsFS";
import { checkModuleForStudio } from "./studioValidation";
import { clearRemoteFileAnswers } from "./remoteFileCheck";
import type { RemoteNetwork } from "./remoteFileCheck";

// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQAAAAA3bvkkAAAACklEQVR4AWNgAAAAAgABc3UBGAAAAABJRU5ErkJggg==",
  "base64",
);
const DATA_URL = `data:image/png;base64,${PNG.toString("base64")}`;
const META = { width: 1, height: 1, mimeType: "image/png" };
const PAGE = "/content/page.val.ts" as ModuleFilePath;
const IMAGES = "/content/images.val.ts" as ModuleFilePath;
const textEncoder = new TextEncoder();

/**
 * A remote file whose bytes are still in a pending patch, as the Studio
 * leaves one: an image uploaded in a field, or a local file the Validate
 * page's **Fix** moved to remote storage. Its bytes are stored under the
 * FILE PATH the ref names (`pendingRemoteFilePath`, which the Studio's upload
 * sends them to), while the patch's `file` op names the REF.
 *
 * The check found them by neither: it read them by the ref, missed, and
 * reported "in your unpublished changes, but its file is not" -- with no fix,
 * on every file the page had just fixed. A real `ValOpsFS`, so the lookup is
 * the one the server makes; `remoteFileCheck.test.ts` fakes it.
 */
describe("the Studio's full check of remote files still in a pending patch", () => {
  const { s, c, config } = initVal();
  const imagesSchema = s
    .imagedir("/public/val/images", { accept: "image/*" })
    .remote();
  const pageSchema = s.object({ hero: s.image().remote() });
  let root: string;
  /** Any remote host the check asks: none of these files is published. */
  let asked: string[];

  const refOf = (
    filePath: `public/${string}`,
    schema: Parameters<typeof Internal.remote.getValidationHash>[1],
  ) => {
    const coreVersion = Internal.VERSION.core ?? "unknown";
    const fileHash = Internal.remote.getFileHash(PNG);
    return Internal.remote.createRemoteRef("https://remote.val.build", {
      publicProjectId: "proj",
      coreVersion,
      bucket: "01",
      validationHash: Internal.remote.getValidationHash(
        coreVersion,
        schema,
        "png",
        META,
        fileHash,
        textEncoder,
      ),
      fileHash,
      filePath,
    });
  };

  const opsWith = () => {
    const imagesVal = c.define(IMAGES, imagesSchema, {});
    const pageVal = c.define(PAGE, pageSchema, {
      hero: { path: "/public/val/hero.png", ...META },
    } as never);
    const valModules: ValModules = {
      config,
      modules: [
        { def: () => Promise.resolve({ default: imagesVal }) },
        { def: () => Promise.resolve({ default: pageVal }) },
      ],
    };
    return new ValOpsFS("http://localhost:4000", root, valModules, {
      config,
    });
  };

  /**
   * A patch with a `file` op, saved as the Studio saves one: the bytes first
   * (`/upload/patches`, at the path the Studio's upload sends them to), then
   * the patch. `upload: false` is a patch whose upload never arrived.
   */
  const savePatch = async (
    ops: ValOpsFS,
    moduleFilePath: ModuleFilePath,
    patch: Patch,
    ref: string,
    upload: boolean,
  ) => {
    const patchId = crypto.randomUUID() as PatchId;
    const parentRef = { type: "head", headBaseSha: await ops.getBaseSha() };
    if (upload) {
      const pendingPath = Internal.remote.pendingRemoteFilePath(ref);
      if (pendingPath === null) throw new Error(`not a remote ref: ${ref}`);
      const saved = await ops.saveBase64EncodedBinaryFileFromPatch(
        pendingPath,
        parentRef as never,
        patchId,
        DATA_URL,
        "image",
        META,
      );
      if (saved.error) throw new Error(saved.error.message);
    }
    const created = await ops.createPatch(
      moduleFilePath,
      patch,
      patchId,
      parentRef as never,
      null,
      null,
    );
    if (result.isErr(created)) {
      throw new Error(JSON.stringify(created.error));
    }
  };

  /** What `/validate` hands the check: base plus every pending patch. */
  const inputOf = async (ops: ValOpsFS, moduleFilePath: ModuleFilePath) => {
    const patches = await ops.fetchPatches({ excludePatchOps: false });
    const analysis = ops.analyzePatches(patches.patches);
    const { sources } = await ops.getSourcesWithPatchesApplied({
      ...analysis,
      ...patches,
    });
    const network: RemoteNetwork = {
      head: async (url) => {
        asked.push(url);
        return { status: "missing", httpStatus: 404 };
      },
      askHostProject: async (remoteHost) => {
        asked.push(remoteHost);
        return { status: "no-site", httpStatus: 404 };
      },
    };
    return {
      moduleFilePath,
      schemas: await ops.getSchemas(),
      sources,
      fileLastUpdatedByPatchId: analysis.fileLastUpdatedByPatchId,
      network,
    };
  };

  beforeEach(() => {
    clearRemoteFileAnswers();
    asked = [];
    root = fs.mkdtempSync(path.join(os.tmpdir(), "val-pending-remote-"));
    for (const file of [PAGE, IMAGES]) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), "");
    }
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test("a field's image uploaded and not yet published is not an error", async () => {
    const ops = opsWith();
    const ref = refOf(
      "public/val/hero_1a2b3.png",
      s.image().remote()["executeSerialize"](),
    );
    await savePatch(
      ops,
      PAGE,
      [
        { op: "replace", path: ["hero"], value: { path: ref, ...META } },
        {
          op: "file",
          path: ["hero"],
          filePath: ref,
          value: Internal.getSHA256Hash(PNG),
          remote: true,
          metadata: META,
        },
      ],
      ref,
      true,
    );
    expect(await checkModuleForStudio(ops, await inputOf(ops, PAGE))).toEqual({
      status: "ok",
      errors: {},
      remoteHosts: [],
    });
    // Its bytes are in the patch: no host is asked for a file it cannot have.
    expect(asked).toEqual([]);
  });

  test("a directory's entry moved to remote storage and not yet published is not an error", async () => {
    const ops = opsWith();
    const ref = refOf("public/val/images/hero.png", {
      type: "image",
      accept: "image/*",
      directory: "/public/val/images",
      remote: true,
      opt: false,
    } as never);
    await savePatch(
      ops,
      IMAGES,
      [
        { op: "add", path: [ref], value: { ...META, alt: null } },
        {
          op: "file",
          path: [ref],
          filePath: ref,
          value: Internal.getSHA256Hash(PNG),
          remote: true,
          metadata: META,
        },
      ],
      ref,
      true,
    );
    const res = await checkModuleForStudio(ops, await inputOf(ops, IMAGES));
    expect(res).toEqual({ status: "ok", errors: {}, remoteHosts: [] });
    expect(asked).toEqual([]);
  });

  test("a pending patch whose upload never arrived is still an error", async () => {
    // The other half of the rule: the lookup has to be able to MISS, or a
    // change whose bytes were lost would publish a ref to nothing.
    const ops = opsWith();
    const ref = refOf(
      "public/val/hero_4c5d6.png",
      s.image().remote()["executeSerialize"](),
    );
    await savePatch(
      ops,
      PAGE,
      [
        { op: "replace", path: ["hero"], value: { path: ref, ...META } },
        {
          op: "file",
          path: ["hero"],
          filePath: ref,
          value: Internal.getSHA256Hash(PNG),
          remote: true,
          metadata: META,
        },
      ],
      ref,
      false,
    );
    const res = await checkModuleForStudio(ops, await inputOf(ops, PAGE));
    expect(res.status).toBe("ok");
    if (res.status !== "ok") return;
    const hero = `${PAGE}?p="hero"` as SourcePath;
    expect(res.errors[hero]?.map((error) => error.message)).toEqual([
      "This image is in your unpublished changes, but its file is not. Choose the image again.",
    ]);
  });
});
