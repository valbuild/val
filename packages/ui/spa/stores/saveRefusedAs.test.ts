import { initVal, type ModuleFilePath } from "@valbuild/core";
import { createValClient } from "@valbuild/shared/internal";
import { createValSystem } from "./react/createValSystem";
import { SchemaValidator } from "../validation/validateModule";
import { isSessionRefused } from "../hooks/useLoginRequiredOnRefusedSave";

// As in discardPartial.test.ts: the worker bridge is never reached.
jest.mock("../validation/schemaValidationBridge", () => ({
  createSchemaValidationBridge: () => {
    throw new Error("the worker bridge is not used in this test");
  },
}));

/**
 * What a save the server did not take is called, by the status it answered.
 *
 * Only a 401 means the session ran out, and only that asks the person to log
 * in (`useLoginRequiredOnRefusedSave`). A 500 used to be called
 * `unauthorized` too -- every status this client did not name was -- so a
 * passing server error turned the Studio into "Log in required".
 *
 * Driven through `createValSystem` on the real client, with only `fetch`
 * faked: the server is the edge here.
 */
describe("a save the server did not take", () => {
  const MODULE = "/t.val.ts" as ModuleFilePath;

  function studioAnswering(status: number) {
    const fetch = async (input: string, init: RequestInit) => {
      const url = new URL(input, "http://localhost");
      if (url.pathname === "/api/val/patches" && init.method === "PUT") {
        return new Response(JSON.stringify({ message: `answered ${status}` }), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ message: "not faked" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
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
    return system;
  }

  async function stateAfterSave(status: number) {
    const system = studioAnswering(status);
    await system.patchStore.createPatch(MODULE, [
      { op: "replace", path: ["title"], value: "edited" },
    ]);
    void system.patchSync.flush();
    for (let tick = 0; tick < 50; tick++) {
      const state = system.patchSync.currentState();
      if (state.status === "retrying" || state.status === "failed") {
        system.dispose();
        return state;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    system.dispose();
    return system.patchSync.currentState();
  }

  it("is a session that ran out when the server answered 401", async () => {
    const state = await stateAfterSave(401);
    expect(isSessionRefused(state)).toBe(true);
  });

  it("is not a session that ran out when the server answered 500", async () => {
    const state = await stateAfterSave(500);
    expect(state.status).toBe("retrying");
    expect(isSessionRefused(state)).toBe(false);
  });
});
