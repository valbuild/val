import { c, s } from "../../val.config";
import productsVal from "./products.val";

/**
 * `s.keyOf()` into an external record: the picker reads the entries from the
 * store, and the reference is checked against it, again at every publish.
 */
export default c.define(
  "/src/content/shop.val.ts",
  s.object({
    featured: s
      .keyOf(productsVal)
      .describe("The product at the top of the products page"),
  }),
  { featured: "coffee-beans" },
);
