import { initVal, type PatchId } from "@valbuild/core";
import { createSystem } from "./createSystem";
import type { SaveResult } from "./PatchSync";
import { mfp } from "./testSystem";
import type { SystemEvent } from "./types";

/**
 * A save refused because the proposal this Studio is at was merged or closed
 * (content's 409 `proposal-finished`, passed on by Val's server).
 *
 * It is not a conflict: a re-sync does not help, and retrying would never
 * end. Not a bad patch either: the edit is kept. So the queue is held for
 * good, nothing more is sent, and the Studio is told once
 * (`patch:save-finished`) so it says what happened.
 */
const module = () => {
  const { c, s } = initVal();
  return c.define(
    "/t.val.ts",
    s.object({ title: s.string(), body: s.string() }),
    { title: "Hello", body: "World" },
  );
};

const FINISHED = {
  status: "closed" as const,
  at: "2026-12-01T10:00:00.000Z",
  continuedIn: null,
};

function rig() {
  const requests: PatchId[][] = [];
  /** What the server does with the next write; it saves when this is null. */
  let answer: ((ids: PatchId[]) => SaveResult) | null = null;
  const waits: { ms: number; wake: () => void }[] = [];
  const events: SystemEvent[] = [];
  const system = createSystem({
    fetchPatches: async () => ({ patches: [] }),
    createPatchId: (() => {
      let next = 0;
      return () => `p-${++next}` as PatchId;
    })(),
    savePatches: async ({ patches }) => {
      const ids = patches.map((entry) => entry.patchId);
      requests.push(ids);
      if (answer !== null) return answer(ids);
      return {
        status: "saved",
        newPatchIds: ids,
        parentRef: { type: "patch", patchId: ids[ids.length - 1] },
      };
    },
    publishPatches: async () => ({ status: "published" }),
    saveBackoffMs: () => 0,
    saveSleep: (ms) =>
      new Promise<void>((resolve) => {
        waits.push({ ms, wake: resolve });
      }),
  });
  system.patchSync.events.on("patch:save-finished", (event) => {
    events.push(event);
  });
  system.host.receive([module()]);
  system.stat.receiveStat({ patches: [], baseSha: "sha" });
  const edit = async (value: string): Promise<PatchId> => {
    const created = await system.patchStore.createPatch(mfp("/t.val.ts"), [
      { op: "replace", path: ["title"], value },
    ]);
    if (created.status !== "created") throw new Error(created.message);
    return created.record.patchId;
  };
  const finishAll = () => {
    answer = () => ({
      status: "finished",
      message: "This proposal was closed: nothing more is saved in it.",
      finished: FINISHED,
    });
  };
  /** The timed retries the sync is waiting on; the save backoff is 0 here. */
  const retries = () => waits.filter((wait) => wait.ms > 0);
  return {
    system,
    requests,
    events,
    waits,
    edit,
    finishAll,
    retries,
    setAnswer: (next: ((ids: PatchId[]) => SaveResult) | null) => {
      answer = next;
    },
  };
}

/** Let the write loop's own promises run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a save refused because the proposal is finished", () => {
  it("keeps the edit, holds it, and says so once", async () => {
    const { system, finishAll, edit, events } = rig();
    finishAll();
    const record = await edit("kept");
    await system.patchSync.flush();

    expect(system.patchStore.pendingPatchIds()).toEqual([record]);
    expect(system.patchSync.currentState()).toEqual({
      status: "finished",
      patches: [record],
      message: "This proposal was closed: nothing more is saved in it.",
    });
    expect(events).toEqual([
      { type: "patch:save-finished", patches: [record], finished: FINISHED },
    ]);
    system.dispose();
  });

  it("never sends again: not the held edit, not one made after, and no timed retry", async () => {
    const { system, finishAll, edit, requests, retries } = rig();
    finishAll();
    const first = await edit("one");
    await system.patchSync.flush();
    const second = await edit("two");
    await system.patchSync.flush();
    await settle();

    expect(requests).toEqual([[first]]);
    expect(retries()).toEqual([]);
    expect(system.patchSync.currentState()).toMatchObject({
      status: "finished",
      patches: [first, second],
    });
    system.dispose();
  });
});
