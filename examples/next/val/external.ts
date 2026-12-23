import "server-only";
import { defineExternal } from "@valbuild/next/server";
import productsVal from "../content/products.val";

const rows = new Map(
  Array.from({ length: 120 }, (_, i) => [
    `print-${String(i + 1).padStart(3, "0")}`,
    { title: `Print no. ${i + 1}` },
  ]),
);

const { entry, modules } = defineExternal();

/** In memory, so `pnpm dev` needs no database. */
export const external = modules({
  products: entry(productsVal, {
    keys: async ({ cursor, limit }) => {
      const after = [...rows.keys()]
        .filter((key) => cursor === null || key > cursor)
        .sort();
      const keys = after.slice(0, limit);
      return {
        keys,
        cursor: keys.length < after.length ? keys[keys.length - 1] : null,
      };
    },
    get: async (keys) => {
      const found: Record<string, { title: string }> = {};
      for (const key of keys) {
        const row = rows.get(key);
        if (row !== undefined) found[key] = row;
      }
      return found;
    },
    put: async (entries) => {
      for (const [key, row] of Object.entries(entries)) rows.set(key, row);
    },
    delete: async (keys) => {
      for (const key of keys) rows.delete(key);
    },
  }),
});
