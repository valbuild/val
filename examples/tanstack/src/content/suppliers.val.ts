import { c, s } from "../../val.config";

/**
 * An external record the Studio shows and does not change: `.readonly()`. Its
 * adapter (`src/val/external.ts`) has no `put` and no `delete`, and one that
 * had them would not compile. For rows some other system owns.
 */
export default c.define(
  "/src/content/suppliers.val.ts",
  s
    .record(
      s
        .object({ name: s.string(), country: s.string() })
        .preview(({ val }) => ({ title: val.name, subtitle: val.country })),
    )
    .readonly()
    .external("suppliers", "public"),
  c.external(),
);
