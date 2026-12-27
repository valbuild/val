import { defineExternal } from "@valbuild/tanstack/server";
import productsVal from "../content/products.val";
import stockNotesVal from "../content/stockNotes.val";
import suppliersVal from "../content/suppliers.val";
import { controlled } from "./e2eStore";
import { pageOf, rowsOf, table } from "./tables";

/**
 * The adapters for this app's `.external()` records. Server-only: it is
 * imported by `server.ts` alone, because a real one imports a database driver.
 *
 * This one keeps its rows in memory (`tables.ts`), so `pnpm dev` needs no
 * database. What a real store changes is the four bodies below: `keys` is `SELECT key ... WHERE key > $cursor ORDER BY key
 * LIMIT $limit`, `get` is `WHERE key IN (...)`, `put` an upsert, `delete` a
 * delete.
 *
 * The schema says `"public"`: `useVal` reads it in the browser, so whatever `keys` and
 * `get` answer without an `author` is published content. A row that is not
 * meant to be is left out unless there is one, as `draft` rows are here.
 */
type Row = { title: string; price: number; draft?: true };

const productRows = (): [string, Row][] => [
  ["coffee-beans", { title: "Coffee beans", price: 129 }],
  ["next-seasons-mug", { title: "Next season's mug", price: 199, draft: true }],
  ...Array.from({ length: 118 }, (_, i): [string, Row] => [
    `print-${String(i + 1).padStart(3, "0")}`,
    { title: `Print no. ${i + 1}`, price: 250 + i },
  ]),
];
const rows = table("products", productRows);

/** `.readonly()`: some other system's rows, so there is no `put` or `delete`. */
const suppliers = table("suppliers", () => [
  ["nordic-roast", { name: "Nordic Roast", country: "Norway" }],
  ["paper-and-co", { name: "Paper & Co", country: "Denmark" }],
]);

/** `"server-only"`: no visitor's browser can ask for these. */
const noteRows = (): [string, { note: string; internal: string }][] => [
  [
    "coffee-beans",
    {
      note: "Back in stock on Monday",
      internal: "Late supplier, find another",
    },
  ],
];
const stockNotes = table("stock-notes", noteRows);

const { entry, modules } = defineExternal();

export const external = modules([
  entry(
    productsVal,
    controlled(
      "products",
      {
        keys: async (args, { author }) =>
          pageOf(
            [...rows]
              .filter(([, row]) => author !== undefined || !row.draft)
              .map(([key]) => key),
            args,
          ),
        get: async (keys, { author }) => {
          const found: Record<string, { title: string; price: number }> = {};
          for (const [key, row] of Object.entries(rowsOf(rows, keys))) {
            if (author !== undefined || !row.draft) {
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
          const { keys, cursor: next } = pageOf(
            [...rows]
              .filter(([, row]) => author !== undefined || !row.draft)
              .filter(([, row]) =>
                row.title.toLowerCase().includes(text.toLowerCase()),
              )
              .map(([key]) => key),
            { cursor, limit },
          );
          return { hits: keys.map((key) => ({ key })), cursor: next };
        },
      },
      rows,
      productRows,
    ),
  ),
  entry(suppliersVal, {
    keys: async (args) => pageOf(suppliers.keys(), args),
    get: async (keys) => rowsOf(suppliers, keys),
  }),
  entry(
    stockNotesVal,
    controlled(
      "stock-notes",
      {
        keys: async (args) => pageOf(stockNotes.keys(), args),
        get: async (keys) => rowsOf(stockNotes, keys),
        put: async (entries) => {
          for (const [key, note] of Object.entries(entries)) {
            stockNotes.set(key, note);
          }
        },
        delete: async (keys) => {
          for (const key of keys) stockNotes.delete(key);
        },
      },
      stockNotes,
      noteRows,
    ),
  ),
]);
