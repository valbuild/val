/**
 * The catalogue's site as the PLATFORM runs it: `codeModeSite.ts`'s
 * `styledSiteCode` -- the files the cases edit, byte for byte -- with what a
 * TanStack Start site needs to be built, served and edited in a Studio
 * there. The other levels never serve the site, so they do without it.
 *
 * Read by valbuild/home's `platform/scripts/loop.ts`, which publishes it as
 * a project and runs `casesAt("platform")` against it, each case in a
 * proposal of its own.
 *
 * What this adds, and why:
 *
 * - A document shell in the root route (`<html>`, `<HeadContent />`,
 *   `<Scripts />`): TanStack Start renders the document from the root route,
 *   and without one there is no page to hydrate. The stylesheet stays linked
 *   the way the case's site links it -- `?url` in the head, or imported for
 *   its effect (K21) -- since that is what those cases are about.
 * - Val: `val.config.ts`, `val.modules.ts` with one module, the `/api/val/$`
 *   route, the Studio at `/val`, and `ValProvider` around every page but the
 *   Studio's, so the canvas, the quick preview and the assistant work.
 * - A `package.json` the platform builds, and the build's configuration.
 *
 * The cases' turns never edit what this adds, so a case's `staged` files,
 * and what the other levels check, are the same here.
 */
import { siteOf, type CodeModeCase } from "./codeModeCases";
import {
  ROOT_ROUTE_FILE,
  bareImportRootRoute,
  styledSiteCode,
} from "./codeModeSite";

/** The site's one content module. */
const HOME_MODULE = "/content/home.val.ts";

/**
 * The document every route renders in. `head` and the import line are the
 * case site's own way of reaching the stylesheet.
 */
function shellRootRoute(stylesheet: "linked" | "imported"): string {
  const linked = stylesheet === "linked";
  return `import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  useRouterState,
} from "@tanstack/react-router";
import { ValModulesClient, ValProvider } from "@valbuild/tanstack";
import { config } from "../../val.config";
import valModules from "../../val.modules";
${linked ? `import appCss from "../styles.css?url";` : `import "../styles.css";`}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],${linked ? `\n    links: [{ rel: "stylesheet", href: appCss }],` : ""}
  }),
  shellComponent: Document,
  component: Site,
});

function Document({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nb">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

/** Every page in Val's provider, but the Studio's own: it is not the site. */
function Site() {
  const studio = useRouterState({
    select: (state) => state.location.pathname.startsWith("/val"),
  });
  if (studio) return <Outlet />;
  return (
    <ValProvider config={config}>
      <ValModulesClient modules={valModules} />
      <Outlet />
    </ValProvider>
  );
}
`;
}

const valConfig = `import { initVal } from "@valbuild/tanstack";

const { s, c, val, config } = initVal({ files: { remote: true } });

export type { t } from "@valbuild/tanstack";
export { s, c, val, config };
`;

const valModules = `import { modules } from "@valbuild/tanstack";
import { config } from "./val.config";

export default modules(config, [{ def: () => import("./content/home.val") }]);
`;

/** The module the headless world runs too (`codeMode.scenario.test.ts`). */
const homeModule = `import { c, s } from "../val.config";

export default c.define(
  "${HOME_MODULE}",
  s.object({ title: s.string() }),
  { title: "Hjem" },
);
`;

const valServer = `import { initValContent, initValServer } from "@valbuild/tanstack/server";
import { config } from "../../val.config";
import valModules from "../../val.modules";

const { valApiHandler, draftMode } = initValServer(valModules, { ...config });
const { fetchValDraft } = initValContent(config, valModules, { draftMode });

export { valApiHandler, fetchValDraft };
`;

const valApiRoute = `import { createFileRoute } from "@tanstack/react-router";
import { valApiHandler } from "../../val/val.server";

export const Route = createFileRoute("/api/val/$")({
  server: {
    handlers: {
      GET: ({ request }) => valApiHandler(request),
      POST: ({ request }) => valApiHandler(request),
      PUT: ({ request }) => valApiHandler(request),
      PATCH: ({ request }) => valApiHandler(request),
      DELETE: ({ request }) => valApiHandler(request),
      HEAD: ({ request }) => valApiHandler(request),
    },
  },
});
`;

const studioRoute = `import { Outlet, createFileRoute } from "@tanstack/react-router";
import { ValApp, ValModulesClient } from "@valbuild/tanstack";
import { config } from "../../../val.config";
import valModules from "../../../val.modules";

export const Route = createFileRoute("/val")({
  head: () => ({ meta: [{ title: "Val Studio" }] }),
  component: () => (
    <ValApp config={config}>
      <ValModulesClient modules={valModules} />
      <Outlet />
    </ValApp>
  ),
});
`;

const studioIndex = `import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/val/")({ component: () => null });
`;

const studioSplat = `import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/val/$")({ component: () => null });
`;

/**
 * As the templates' (valbuild/templates), less what only their tooling
 * uses. `@valbuild/*` at the release this is written against: the platform
 * loop replaces them with the Val it runs (`--val`).
 */
export const platformPackageJson = `{
  "name": "code-mode-site",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite dev",
    "build": "vite build"
  },
  "dependencies": {
    "@tailwindcss/vite": "^4.1.18",
    "@tanstack/react-router": "^1.170.41",
    "@tanstack/react-start": "^1.168.60",
    "@valbuild/core": "^0.158.0",
    "@valbuild/tanstack": "^0.158.3",
    "@valbuild/ui": "^0.158.3",
    "react": "^19.2.8",
    "react-dom": "^19.2.8",
    "tailwindcss": "^4.1.18"
  },
  "devDependencies": {
    "@types/react": "^19.2.0",
    "@types/react-dom": "^19.2.0",
    "@valbuild/cli": "^0.158.3",
    "@valbuild/tanstack-build": "^0.158.2",
    "@vitejs/plugin-react": "^6.0.1",
    "typescript": "^6.0.2",
    "vite": "^8.3.5"
  }
}
`;

const viteConfig = `import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    tanstackStart({ router: { routeFileIgnorePattern: "\\\\.val\\\\.[tj]sx?$" } }),
    viteReact(),
  ],
});
`;

const tsrConfig = `{
  "target": "react",
  "routeFileIgnorePattern": "\\\\.val\\\\.[tj]sx?$"
}
`;

/** What the platform adds to every case's site; the root route is per case. */
export const PLATFORM_FILES: Record<string, string> = {
  "package.json": platformPackageJson,
  "vite.config.ts": viteConfig,
  "tsr.config.json": tsrConfig,
  "val.config.ts": valConfig,
  "val.modules.ts": valModules,
  "content/home.val.ts": homeModule,
  // Where the platform's build wires it (`VAL_SERVER_PATH` in
  // @valbuild/tanstack-build): only there does it serve a proposal's address.
  "src/val/val.server.ts": valServer,
  "src/routes/api/val.$.ts": valApiRoute,
  "src/routes/val/route.tsx": studioRoute,
  "src/routes/val/index.tsx": studioIndex,
  "src/routes/val/$.tsx": studioSplat,
};

/**
 * The site a case starts from on the platform: its site (`siteOf`), with a
 * shell around the root route that reaches the stylesheet as the case's
 * does, and `PLATFORM_FILES`. The files the case's turns edit are the case
 * site's, unchanged.
 */
export function platformSiteOf(
  site: Record<string, string>,
): Record<string, string> {
  const root = site[ROOT_ROUTE_FILE];
  const stylesheet = root === bareImportRootRoute ? "imported" : "linked";
  return {
    ...site,
    ...PLATFORM_FILES,
    [ROOT_ROUTE_FILE]: shellRootRoute(stylesheet),
  };
}

/** The platform project's code: the catalogue's styled site, runnable. */
export const platformSiteCode: Record<string, string> =
  platformSiteOf(styledSiteCode);

/**
 * What a case changes in the platform project before its turns: the files
 * its own site differs in (K21's root route, K22's stylesheet and theme),
 * as one proposal stages them. Empty for a case on the styled site as it is.
 */
export function platformSiteChanges(c: CodeModeCase): Record<string, string> {
  const wanted = platformSiteOf(siteOf(c));
  return Object.fromEntries(
    Object.entries(wanted).filter(
      ([path, text]) => platformSiteCode[path] !== text,
    ),
  );
}
