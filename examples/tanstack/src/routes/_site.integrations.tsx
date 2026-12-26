import { createFileRoute } from "@tanstack/react-router";
import { ValComponentEditor } from "@valbuild/tanstack";
import { useValRoute } from "../val/client";
import { NotFound } from "../components/NotFound";
import pageVal from "./_site.integrations.val";

export const Route = createFileRoute("/_site/integrations")({
  component: Integrations,
});

/** EXPERIMENTAL: the sections of `_site.integrations.val.ts`, as on /landing. */
function Integrations() {
  const page = useValRoute(pageVal, {});
  if (page === null) {
    return <NotFound />;
  }
  return (
    <main>
      <h1>{page.title}</h1>
      <ValComponentEditor value={page.sections} />
    </main>
  );
}
