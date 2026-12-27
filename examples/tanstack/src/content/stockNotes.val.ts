import { c, s } from "../../val.config";

/**
 * An external record only the server reads: `"server-only"`. `useVal` of it is
 * a type error, and the endpoint `useVal` reads from in the browser answers
 * 404 for it. `src/routes/_site.products.tsx` reads it in its loader, and shows
 * what it chooses to.
 */
export default c.define(
  "/src/content/stockNotes.val.ts",
  s
    .record(
      s
        .object({
          note: s.string(),
          internal: s
            .string()
            .describe("For us alone. The page never shows it."),
        })
        .preview(({ val }) => ({ title: val.note })),
    )
    .external("stock-notes", "server-only"),
  c.external(),
);
