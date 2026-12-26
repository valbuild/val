import { createFileRoute } from "@tanstack/react-router";
import { ValEditorHost } from "@valbuild/tanstack";
import valModules from "../../val.modules";

/**
 * EXPERIMENTAL: renders this app's components for editors, those of
 * `s.object(...).render({ as: "component", editor: () => import(...) })`.
 *
 * The Val Studio loads it in a frame where such an object is edited, and says
 * which object and what is in it. Outside `_site`, so it is the component and
 * nothing else: no site chrome and no `ValProvider`.
 */
export const Route = createFileRoute("/val-editor")({
  ssr: false,
  component: () => <ValEditorHost valModules={valModules} />,
});
