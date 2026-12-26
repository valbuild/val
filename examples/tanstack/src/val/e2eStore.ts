/**
 * For Val's own end-to-end suite (`e2e/externalStore.ts`), never for an app:
 * lets a test take the store down, empty it of what the last test wrote, and
 * read back what was asked of it and when.
 *
 * Off unless `VAL_E2E_STORE` names the file the two talk through, and then the
 * adapter is the app's own: this stands between Val and it, where the network
 * to a real database is.
 */
import { err } from "@valbuild/tanstack/server";
import { table, type Table } from "./tables";

type Control = {
  /** `"broken"`: down in a way that asking again does not help. */
  down?: "for-now" | "broken";
  /** Raised to put the rows back to what they were at the start. */
  generation?: number;
};

/** With the tables, so it outlives a reload of the server's code as they do. */
const generationOf = table<number | undefined>("e2e-generations", () => []);

export function controlled<Adapter extends object, Row>(
  name: string,
  adapter: Adapter,
  rows: Table<Row>,
  initial: () => [string, Row][],
): Adapter {
  const file = process.env.VAL_E2E_STORE;
  if (!file) return adapter;
  return new Proxy(adapter, {
    get(target, method, receiver) {
      const own: unknown = Reflect.get(target, method, receiver);
      if (typeof own !== "function") return own;
      return async (...args: unknown[]) => {
        const { appendFile, readFile } = await import("node:fs/promises");
        const control: Control = await readFile(file, "utf8").then(
          (text) => JSON.parse(text),
          () => ({}),
        );
        if (control.generation !== generationOf.get(name)) {
          generationOf.set(name, control.generation);
          rows.clear();
          for (const [key, row] of initial()) rows.set(key, row);
        }
        if (control.down !== undefined) {
          return err({
            message: "connect ECONNREFUSED 10.0.0.5:5432",
            retryable: control.down === "for-now",
          });
        }
        if (method === "put" || method === "delete") {
          const keys =
            method === "put" ? Object.keys(Object(args[0])) : args[0];
          await appendFile(
            `${file}.log`,
            JSON.stringify({ at: Date.now(), store: name, did: method, keys }) +
              "\n",
          );
        }
        return Reflect.apply(own, target, args);
      };
    },
  });
}
