import { c, s } from "../../val.config";

/**
 * A record whose entries are in the app's own store: `.external("products", "public")`.
 *
 * Nothing here knows which store. The adapter that serves the label is in
 * `src/val/external.ts`, and `src/routes/_site.products.tsx` reads it with
 * `useVal` and `useValKey`.
 *
 * Publishing an edit here writes to the store, and to no file.
 */
export default c.define(
  "/src/content/products.val.ts",
  s
    .record(
      s.object({ title: s.string(), price: s.int() }).preview(({ val }) => ({
        title: val.title,
        subtitle: `${val.price} kr`,
      })),
    )
    .external("products", "public"),
  c.external(),
);
