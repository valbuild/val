import { s, c } from "../../val.config";
import rosterVal from "./roster.val";

/**
 * `.readonly()`, `.hidden()` and `.allow()`, which are easy to get half-right.
 *
 * All are schema options with no runtime enforcement behind them: the server
 * will accept a patch for a readonly field, and the Studio is the only thing
 * deciding whether one can be made. So "it looks readonly" and "it IS readonly"
 * are different claims — use them to keep an editor out of a field the build
 * owns, not as a permission system.
 */
export default c.define(
  "/src/content/access.val.ts",
  s.object({
    /** The control case: an ordinary field beside the restricted ones. */
    editable: s.string().describe("An ordinary field, for comparison"),
    /** Look, do not touch. */
    buildId: s.string().readonly().describe("Set by the build, not by hand"),
    /** Not shown at all — not as a disabled row, not as an empty label. */
    internalNote: s.string().hidden(),
    /**
     * Read-only for everyone except holders of `pricing:edit`, which a role in
     * the settings module's `access` section grants. A permission the project
     * invents exists because a schema asks for it, here.
     */
    price: s.number().readonly({ unless: "pricing:edit" }),
    /**
     * Hidden from everyone except holders of `seo:edit`. Hidden is not private:
     * the value still reaches the browser, so this is for tidying a field away
     * from people it is not for, never for keeping something secret.
     */
    canonicalUrl: s.string().nullable().hidden({ unless: "seo:edit" }),
    /**
     * `.allow()`: who may ADD entries to a list and who may DELETE them, said
     * apart from who may change the ones in it. Every plan can be edited, only
     * holders of `pricing:edit` can add one, and nobody can delete one: the
     * billing service still has customers on it. Renaming a key takes both, so
     * it is not offered either.
     */
    plans: s
      .record(
        s.object({
          name: s.string(),
          seats: s.int().min(1),
        }),
      )
      .allow({ add: "pricing:edit", delete: false }),
    /**
     * An array that always has the entries it has: each can be edited, and
     * reordering is a change like any other, so that is still offered.
     */
    steps: s
      .array(s.string())
      .render({ as: "inline" })
      .allow({ add: false, delete: false }),
    /** Restricted fields nested in a container, which is a separate path. */
    deploy: s.object({
      commit: s.string().readonly(),
      token: s.string().hidden(),
    }),
    /**
     * `s.view()`: a row that leads to ANOTHER module, and the other half of
     * what `hidden()` means.
     *
     * `roster.val.ts` is `.hidden()`, so the Explorer does not list it. This row
     * is the way in — and it is shown because a view's own `hidden` decides
     * whether the ROW exists, never the target's. Without that pairing a hidden
     * module would be unreachable rather than tidied away.
     *
     * The value is a POINTER and nothing else, so there is nothing to edit here
     * and nothing for the app to render: it is an editor affordance. The row
     * navigates rather than embedding the target, which is what stops an editor
     * mistaking a shared module for a field of this one.
     */
    roster: s.view(rosterVal),
  }),
  {
    editable: "Type here",
    buildId: "tanstack-example",
    internalNote: "Not on screen",
    price: 49,
    canonicalUrl: null,
    plans: {
      team: { name: "Team", seats: 10 },
      business: { name: "Business", seats: 100 },
    },
    steps: ["Pick a plan", "Invite your team", "Publish"],
    deploy: {
      commit: "0000000",
      token: "also not on screen",
    },
    roster: { view: "/src/content/roster.val.ts" },
  },
);
