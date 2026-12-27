import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The store behind the showcase's external records, from a test: the other end
 * of `examples/tanstack/src/val/e2eStore.ts`. One per server, since each has
 * its rows in its own memory.
 */
export function externalStoreFile(mode: "fs" | "http"): string {
  return join(tmpdir(), `val-e2e-store-${mode}.json`);
}

export type StoreWrite = {
  at: number;
  /** The record's label. */
  store: string;
  did: "put" | "delete";
  keys: string[];
};

export function externalStore(mode: "fs" | "http") {
  const file = externalStoreFile(mode);
  let generation = Date.now();
  const say = (down?: "for-now" | "broken") =>
    writeFileSync(file, JSON.stringify({ generation, down }));
  return {
    /** The rows it started with, up, and nothing written yet. */
    reset(): void {
      generation = Date.now();
      rmSync(`${file}.log`, { force: true });
      say();
    },
    goDown: (how: "for-now" | "broken" = "for-now") => say(how),
    comeBack: () => say(),
    /** What Val wrote to it since {@link reset}, in order. */
    writes(): StoreWrite[] {
      let log: string;
      try {
        log = readFileSync(`${file}.log`, "utf8");
      } catch {
        return [];
      }
      return log
        .split("\n")
        .filter((line) => line !== "")
        .map((line): StoreWrite => JSON.parse(line));
    },
  };
}
