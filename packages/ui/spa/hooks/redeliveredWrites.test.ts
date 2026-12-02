import {
  type StorageLike,
  answeredBefore,
  rememberAnswer,
  rememberWrite,
  redeliveredWrite,
} from "./redeliveredWrites";

/**
 * A tool call sent again to a reloaded Studio (`redelivered`, valbuild/home
 * #449) may already have run in the tab that went away. A read is run
 * again; a write is checked against what is staged and never applied twice.
 *
 * What a write made is kept by tool call in the tab's sessionStorage, which a
 * reload keeps: the browser's storage is the edge faked here.
 */
function memoryStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

test("a write sent again after it was staged is answered as before, not applied again", () => {
  const storage = memoryStorage();
  rememberWrite(storage, "t1", "patch-1");
  expect(
    redeliveredWrite(storage, {
      toolCallId: "t1",
      redelivered: true,
      isStaged: (patchId) => patchId === "patch-1",
    }),
  ).toEqual({ status: "written-before", patchId: "patch-1" });
});

test("a write sent again that never got as far as being staged is run", () => {
  const storage = memoryStorage();
  rememberWrite(storage, "t1", "patch-1");
  // The tab went away before the patch reached the store.
  expect(
    redeliveredWrite(storage, {
      toolCallId: "t1",
      redelivered: true,
      isStaged: () => false,
    }),
  ).toEqual({ status: "run" });
});

test("a write sent again that this tab has no record of is run", () => {
  expect(
    redeliveredWrite(memoryStorage(), {
      toolCallId: "t1",
      redelivered: true,
      isStaged: () => true,
    }),
  ).toEqual({ status: "run" });
});

test("a call sent for the first time is run, whatever is remembered", () => {
  const storage = memoryStorage();
  rememberWrite(storage, "t1", "patch-1");
  expect(
    redeliveredWrite(storage, {
      toolCallId: "t1",
      redelivered: false,
      isStaged: () => true,
    }),
  ).toEqual({ status: "run" });
});

test("no storage (a private window, a blocked origin): the call is run", () => {
  expect(
    redeliveredWrite(null, {
      toolCallId: "t1",
      redelivered: true,
      isStaged: () => true,
    }),
  ).toEqual({ status: "run" });
  expect(() => rememberWrite(null, "t1", "patch-1")).not.toThrow();
});

test("storage that throws is the same as none", () => {
  const throwing: StorageLike = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {},
  };
  expect(() => rememberWrite(throwing, "t1", "patch-1")).not.toThrow();
  expect(
    redeliveredWrite(throwing, {
      toolCallId: "t1",
      redelivered: true,
      isStaged: () => true,
    }),
  ).toEqual({ status: "run" });
});

describe("a write's answer, sent again when the call is", () => {
  test("a write answered before the reload is answered the same, not run again", () => {
    const storage = memoryStorage();
    rememberAnswer(storage, "create_patch", "t1", {
      result: { success: true, patchId: "patch-1" },
      isError: false,
    });
    expect(answeredBefore(storage, "t1")).toEqual({
      result: { success: true, patchId: "patch-1" },
      isError: false,
    });
  });

  test("a read's answer is not kept: a read is run again", () => {
    const storage = memoryStorage();
    rememberAnswer(storage, "get_source", "t1", {
      result: { source: "…" },
      isError: false,
    });
    expect(answeredBefore(storage, "t1")).toBeNull();
  });

  test("an answer too large to keep is not kept, and the call is run again", () => {
    const storage = memoryStorage();
    rememberAnswer(storage, "write_files", "t1", {
      result: { written: "x".repeat(200_000) },
      isError: false,
    });
    expect(answeredBefore(storage, "t1")).toBeNull();
  });

  test("what was kept and cannot be read back is the same as nothing", () => {
    const storage = memoryStorage();
    storage.setItem("val:ai-answer:t1", "{not json");
    expect(answeredBefore(storage, "t1")).toBeNull();
    expect(answeredBefore(null, "t1")).toBeNull();
  });
});
