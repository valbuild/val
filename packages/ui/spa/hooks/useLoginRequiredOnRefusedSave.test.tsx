/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { initVal, type PatchId } from "@valbuild/core";
import { createSystem } from "../stores/createSystem";
import { mfp } from "../stores/testSystem";
import { useLoginRequiredOnRefusedSave } from "./useLoginRequiredOnRefusedSave";

/*
 * A session that runs out while the Studio is open. The Studio decides
 * "Log in required" from `/stat`, which is not asked again while the live
 * socket is up, so nothing told the person: the assistant said it had made
 * the change, the status bar said "Could not save", and the change was never
 * saved. A save refused as unauthorized is the first thing to know, so it is
 * what asks them to log in.
 */
function rig(answer: "saved" | "unauthorized") {
  const { c, s } = initVal();
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: (() => {
      let next = 0;
      return () => `p-${++next}` as PatchId;
    })(),
    savePatches: async ({ patches }) => {
      const ids = patches.map((entry) => entry.patchId);
      return answer === "unauthorized"
        ? { status: "unauthorized", message: "Unauthorized" }
        : {
            status: "saved",
            newPatchIds: ids,
            parentRef: { type: "patch", patchId: ids[ids.length - 1] },
          };
    },
    publishPatches: async () => ({ status: "published" }),
    saveBackoffMs: () => 0,
    // Held, as a backoff would hold it: the refusal is what is under test.
    saveSleep: () => new Promise<void>(() => {}),
  });
  system.host.receive([
    c.define("/t.val.ts", s.object({ title: s.string() }), { title: "Hi" }),
  ]);
  system.stat.receiveStat({ patches: [], baseSha: "sha" });
  return system;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function editAndSave(system: ReturnType<typeof rig>) {
  await system.patchStore.createPatch(mfp("/t.val.ts"), [
    { op: "replace", path: ["title"], value: "Baked today" },
  ]);
  void system.patchSync.flush();
  await settle();
}

test("a save refused as unauthorized asks the person to log in", async () => {
  const system = rig("unauthorized");
  const loginRequired = jest.fn();
  renderHook(() => useLoginRequiredOnRefusedSave(system, loginRequired));
  await act(() => editAndSave(system));
  expect(loginRequired).toHaveBeenCalledTimes(1);
});

test("a save that goes through asks nothing", async () => {
  const system = rig("saved");
  const loginRequired = jest.fn();
  renderHook(() => useLoginRequiredOnRefusedSave(system, loginRequired));
  await act(() => editAndSave(system));
  expect(loginRequired).not.toHaveBeenCalled();
});
