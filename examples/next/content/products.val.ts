import { c, s } from "../val.config";

/**
 * A record whose entries are in the app's own store, for the e2e suite: the
 * adapter is in `val/external.ts`. The one to read is `examples/tanstack`'s.
 * Hidden: the Studio does not list or edit external records yet.
 */
export default c.define(
  "/content/products.val.ts",
  s
    .record(s.object({ title: s.string() }))
    .hidden()
    .external("products", "public"),
  c.external(),
);
