import { initVal } from "@valbuild/core";
import { createWorld, moduleFilePathOf, type World } from "./world/createWorld";
import { stringFieldPatch } from "../../packages/ui/spa/components/fields/stringFieldPatch";
import { chatIdsOf } from "../../packages/ui/spa/hooks/assistantChats";

// See `smoke.scenario.test.ts` and the README for these two.
jest.mock(
  "@tanstack/react-start/server",
  () => jest.requireActual("./world/tanstackStart"),
  { virtual: true },
);
jest.mock("../../packages/ui/spa/validation/schemaValidationBridge", () =>
  jest.requireActual("./world/noWorkerBridge"),
);

const { s, c, config } = initVal({});

const homeVal = c.define(
  "/content/home.val.ts",
  s.object({ title: s.string(), body: s.string() }),
  { title: "Hello", body: "World" },
);

/**
 * "With the assistant, in <chat>" on a change: the chat an edit was made in
 * has to survive the edit being saved, and being read back by someone who did
 * not make it -- another editor, or the same one after a reload, which never
 * sees the record its own tab made.
 */
describe.each(["memory", "fs", "http"] as const)(
  "the chat an edit was made in, on %s",
  (server) => {
    let world: World | null = null;
    afterEach(async () => {
      await world?.dispose();
      world = null;
    });

    test("is kept with the patch, and read back by another Studio", async () => {
      world = await createWorld({ config, modules: [homeVal], server });
      const ada = await world.studio("ada");
      const moduleFilePath = moduleFilePathOf(homeVal);

      // What the assistant's writes do (`writeAIPatch` in `useAI`): the
      // store's own `createPatch`, with the chat's id.
      const byAssistant = await ada.system.patchStore.createPatch(
        moduleFilePath,
        stringFieldPatch(["title"], "Hello from the assistant"),
        undefined,
        undefined,
        undefined,
        undefined,
        "chat-tighten-copy",
      );
      if (byAssistant.status !== "created") {
        throw new Error(byAssistant.message);
      }
      const byHand = await ada.edit(homeVal, ["body"], "Typed by Ada");
      await world.settle();

      const assistantPatch = byAssistant.record.patchId;
      // In the tab that made it, before anything is read back.
      expect(
        chatIdsOf(ada.system.patchStore.recordsFor([assistantPatch])),
      ).toEqual(["chat-tighten-copy"]);

      // A Studio that did not make it: everything it knows came from the server.
      const bo = await world.studio("bo");
      bo.reads("bo", homeVal, ["title"]);
      await world.observe();
      await world.settle();
      const records = bo.system.patchStore.recordsFor([assistantPatch, byHand]);
      expect(records.map((record) => record.patchId)).toEqual([
        assistantPatch,
        byHand,
      ]);
      expect(records.map((record) => record.sessionId)).toEqual([
        "chat-tighten-copy",
        null,
      ]);
      expect(chatIdsOf(records)).toEqual(["chat-tighten-copy"]);
      world.expectInvariants();
    });
  },
);
