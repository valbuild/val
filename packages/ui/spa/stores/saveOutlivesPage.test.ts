import {
  Internal,
  initVal,
  type Json,
  type ModuleFilePath,
  type PatchId,
} from "@valbuild/core";
import { createValClient } from "@valbuild/shared/internal";
import {
  createValSystem,
  MAX_KEEPALIVE_SAVE_BYTES,
} from "./react/createValSystem";
import { createSystem } from "./createSystem";
import { createFakeManifest } from "./testManifest";
import { SchemaValidator } from "../validation/validateModule";
import type { SavePatches } from "./PatchSync";
import type { UploadFile } from "./PatchStore";

// As in saveRefusedAs.test.ts: the worker bridge is never reached.
jest.mock("../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => {
    throw new Error("the worker bridge is not used in this test");
  },
}));

/**
 * An edit outlives the page it was made in.
 *
 * An image is two requests: its bytes, then the patch that names them. A
 * reload between the two used to lose the image, with its bytes already
 * uploaded. So a save is sent with `keepalive`, which the browser finishes
 * after the page has gone, and the warning on leaving also covers the bytes
 * still uploading, which no request can carry across a reload.
 * `e2e/http/saveSurvivesReload.spec.ts` is the same thing in a browser.
 */

const MODULE = "/t.val.ts" as ModuleFilePath;

describe("a save is sent so that it outlives the page", () => {
  /** The `RequestInit` of every `PUT /patches`, through the real client. */
  async function saveRequestFor(title: string): Promise<RequestInit> {
    const sent: RequestInit[] = [];
    const fetch = async (input: string, init: RequestInit) => {
      const url = new URL(input, "http://localhost");
      if (url.pathname === "/api/val/patches" && init.method === "PUT") {
        sent.push(init);
      }
      // Never answered: what happens after the request is sent is not
      // this test's question.
      return new Promise<Response>(() => {});
    };
    const client = createValClient("/api/val", null, { fetch });
    const validator = new SchemaValidator();
    const system = createValSystem(client, {
      writes: true,
      mode: "http",
      schemaValidation: {
        validate: async (moduleFilePath, source, serializedSchema, version) =>
          validator.validate(moduleFilePath, source, serializedSchema, version),
      },
    });
    const { c, s } = initVal();
    system.host.receive([
      c.define(MODULE, s.object({ title: s.string() }), { title: "base" }),
    ]);
    system.stat.receiveStat({ patches: [], baseSha: "sha", headVersion: 1 });
    await system.patchStore.createPatch(MODULE, [
      { op: "replace", path: ["title"], value: title },
    ]);
    for (let tick = 0; tick < 50 && sent.length === 0; tick++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    system.dispose();
    const [init] = sent;
    if (init === undefined) throw new Error("no save was sent");
    return init;
  }

  it("with keepalive, when it is small, as a patch naming an image is", async () => {
    expect((await saveRequestFor("edited")).keepalive).toBe(true);
  });

  it("without it, when it is too large for the browser to keep alive", async () => {
    const init = await saveRequestFor("x".repeat(MAX_KEEPALIVE_SAVE_BYTES));
    expect(init.keepalive).toBeUndefined();
  });
});

describe("leaving with unsaved work", () => {
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  };

  it("counts an image whose bytes are still uploading, before its patch exists, until the save lands", async () => {
    let uploaded: () => void = () => {};
    let saved: () => void = () => {};
    const uploadFile: UploadFile = (request) =>
      request.data === null
        ? Promise.resolve({ status: "ok" })
        : new Promise((resolve) => {
            uploaded = () => resolve({ status: "ok" });
          });
    const savePatches: SavePatches = ({ patches, parentRef }) =>
      new Promise((resolve) => {
        saved = () =>
          resolve({
            status: "saved",
            newPatchIds: patches.map((patch) => patch.patchId),
            parentRef,
          });
      });
    const { c, s } = initVal();
    const module = c.define(MODULE, s.object({ image: s.image().nullable() }), {
      image: null,
    });
    const fake = createFakeManifest({
      bases: () =>
        new Map([
          [
            MODULE,
            {
              source: Internal.getSource(module) as Json,
              schema: Internal.getSchema(module)!["executeSerialize"](),
            },
          ],
        ]),
      chain: () => [],
    });
    const system = createSystem({
      mode: "http",
      fetchManifest: fake.fetchManifest,
      fetchModule: fake.fetchModule,
      fetchPatches: async () => ({ patches: [] }),
      createPatchId: () => "p1" as PatchId,
      uploadFile,
      savePatches,
    });
    system.host.receive([module]);
    system.stat.receiveStat({ patches: [], baseSha: "base" });
    await settle();
    expect(system.patchStore.hasUnsavedWork()).toBe(false);

    const creating = system.patchStore.createPatch(MODULE, [
      { op: "replace", path: ["image"], value: { path: "/public/val/a.png" } },
      {
        op: "file",
        path: ["image"],
        filePath: "/public/val/a.png",
        value: "data:image/png;base64,AAAA",
        remote: false,
      },
    ]);
    await settle();
    // The bytes are on their way, and no patch exists yet.
    expect(system.patchStore.pendingPatchIds()).toEqual([]);
    expect(system.patchStore.hasUnsavedWork()).toBe(true);

    uploaded();
    await creating;
    await settle();
    // The patch exists, and its save has not landed.
    expect(system.patchStore.hasUnsavedWork()).toBe(true);

    saved();
    await settle();
    expect(system.patchStore.hasUnsavedWork()).toBe(false);
    system.dispose();
  });
});
