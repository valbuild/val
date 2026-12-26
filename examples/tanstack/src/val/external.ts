import { defineExternal } from "@valbuild/tanstack/server";
import productsVal from "../content/products.val";

/**
 * The adapters for this app's `.external()` records. Server-only: it is
 * imported by `server.ts` alone, because a real one imports a database driver.
 *
 * This one keeps its rows in memory, so `pnpm dev` needs no database. They
 * are gone when the server restarts. What a real store changes is the four
 * bodies below: `keys` is `SELECT key ... WHERE key > $cursor ORDER BY key
 * LIMIT $limit`, `get` is `WHERE key IN (...)`, `put` an upsert, `delete` a
 * delete.
 *
 * The schema says `"public"`: `useVal` reads it in the browser, so whatever `keys` and
 * `get` answer without an `author` is published content. A row that is not
 * meant to be is left out unless there is one, as `draft` rows are here.
 */
type Row = { title: string; price: number; draft?: true };

const rows = new Map<string, Row>([
  ["coffee-beans", { title: "Coffee beans", price: 129 }],
  ["next-seasons-mug", { title: "Next season's mug", price: 199, draft: true }],
  ...Array.from({ length: 118 }, (_, i): [string, Row] => [
    `print-${String(i + 1).padStart(3, "0")}`,
    { title: `Print no. ${i + 1}`, price: 250 + i },
  ]),
]);

const { entry, modules } = defineExternal();

export const external = modules([
  entry(productsVal, {
    keys: async ({ cursor, limit }, { author }) => {
      const after = [...rows]
        .filter(([, row]) => author !== undefined || !row.draft)
        .map(([key]) => key)
        .filter((key) => cursor === null || key > cursor)
        .sort();
      const keys = after.slice(0, limit);
      return {
        keys,
        cursor: keys.length < after.length ? keys[keys.length - 1] : null,
      };
    },
    get: async (keys, { author }) => {
      const found: Record<string, { title: string; price: number }> = {};
      for (const key of keys) {
        const row = rows.get(key);
        if (row !== undefined && (author !== undefined || !row.draft)) {
          found[key] = { title: row.title, price: row.price };
        }
      }
      return found;
    },
    put: async (entries) => {
      for (const [key, { title, price }] of Object.entries(entries)) {
        rows.set(key, { title, price });
      }
    },
    delete: async (keys) => {
      for (const key of keys) rows.delete(key);
    },
    // Optional: `WHERE title ILIKE ...`. Without it the Studio searches what it
    // has listed so far, and says so.
    search: async ({ text, cursor, limit }, { author }) => {
      const hits = [...rows]
        .filter(([, row]) => author !== undefined || !row.draft)
        .filter(([, row]) =>
          row.title.toLowerCase().includes(text.toLowerCase()),
        )
        .map(([key]) => ({ key }))
        .filter(({ key }) => cursor === null || key > cursor)
        .sort((a, b) => a.key.localeCompare(b.key));
      const page = hits.slice(0, limit);
      return {
        hits: page,
        cursor: page.length < hits.length ? page[page.length - 1].key : null,
      };
    },
  }),
]);
