/**
 * `val publish` on TanStack Start apps that were never Val apps.
 *
 * Every other publish probe builds a project that has a `val.config.ts`. This
 * one builds what `npm create @tanstack/start` (the `@tanstack/create`
 * template, 0.71) writes, and variations of it that real apps make, and
 * reports two things for each:
 *
 * - `publish`: what `runPublish` -- the command's own path -- answers. This is
 *   the front door: whether a person running `val publish` gets a build at
 *   all.
 * - `build`: what `buildArtifacts` answers when called past the front door,
 *   and what reached the bundles. A marker string is planted in each piece of
 *   the app that a stock `vite build` would carry, and looked for in the
 *   built server and client code, so "it built" is not mistaken for "it built
 *   the app".
 *
 * A separate process because `@rolldown/browser` is ESM-only and jest runs
 * CommonJS here (the same reason as buildPublishProbe.ts). The assertions stay
 * in anyStartApp.test.ts -- this only reports.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { startFakeContentService } from "../fakeContent";
import { createPublishClient } from "../client";
import { buildArtifacts } from "../buildArtifacts";
import { runPublish } from "../runPublish";
import { validateOnce } from "../../validate";
import { publishValidation } from "../valProject";

const TOKEN = "val_pt_probe";
const COMMIT = "1234567890abcdef1234567890abcdef12345678";

/**
 * What `@tanstack/create` writes for a React Start app with Tailwind and no
 * add-ons, less the devtools (their packages are not installed here; the
 * builder strips them anyway: removeDevtools.ts). The markers are the only
 * departure from the template's text.
 */
const TEMPLATE: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "plain-start-app",
      private: true,
      type: "module",
      imports: { "#/*": "./src/*" },
      scripts: { dev: "vite dev --port 3000", build: "vite build" },
      dependencies: {
        "@tanstack/react-router": "^1.170.0",
        "@tanstack/react-start": "^1.170.0",
        react: "^19.2.0",
        "react-dom": "^19.2.0",
        tailwindcss: "^4.1.18",
      },
      devDependencies: {
        "@tailwindcss/vite": "^4.1.18",
        "@vitejs/plugin-react": "^6.0.1",
        vite: "^8.0.0",
        typescript: "^6.0.2",
      },
    },
    null,
    2,
  ),
  "tsconfig.json": JSON.stringify(
    {
      include: ["**/*.ts", "**/*.tsx"],
      compilerOptions: {
        target: "ES2022",
        jsx: "react-jsx",
        module: "ESNext",
        paths: { "#/*": ["./src/*"], "@/*": ["./src/*"] },
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        types: ["vite/client"],
        moduleResolution: "bundler",
        allowImportingTsExtensions: true,
        noEmit: true,
        skipLibCheck: true,
        strict: true,
      },
    },
    null,
    2,
  ),
  "vite.config.ts": `import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
})
`,
  "src/router.tsx": `import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    defaultNotFoundComponent: () => <p>MARK_ROUTER_NOT_FOUND</p>,
  })
  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
`,
  "src/routes/__root.tsx": `import { HeadContent, Scripts, createRootRoute } from '@tanstack/react-router'
import Header from '#/components/Header'
import appCss from '../styles.css?url'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'TanStack Start Starter' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <Header />
        {children}
        <Scripts />
      </body>
    </html>
  )
}
`,
  "src/components/Header.tsx": `export default function Header() {
  return <header>MARK_HEADER_VIA_SUBPATH_IMPORT</header>
}
`,
  "src/components/Footer.tsx": `export default function Footer() {
  return <footer>MARK_FOOTER_VIA_TSCONFIG_ALIAS</footer>
}
`,
  "src/routes/index.tsx": `import { createFileRoute } from '@tanstack/react-router'
import Footer from '@/components/Footer'

export const Route = createFileRoute('/')({ component: Home })

function Home() {
  return (
    <main className="p-8">
      <h1 className="text-4xl font-bold">MARK_INDEX_PAGE</h1>
      <Footer />
    </main>
  )
}
`,
  "src/routes/about.tsx": `import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/about')({
  component: () => <p>MARK_ABOUT_PAGE</p>,
})
`,
  "src/styles.css": `@import "tailwindcss";

body {
  margin: 0;
  color: rebeccapurple;
}
`,
  "public/robots.txt": "User-agent: *\n",
};

/** The template plus what one kind of app adds to it. */
type Scenario = {
  name: string;
  /** Files added to, or replacing, the template's. `null` removes one. */
  files: Record<string, string | null>;
  /** Markers to look for in the built server code and client code. */
  markers: string[];
};

const SCENARIOS: Scenario[] = [
  {
    name: "template",
    files: {},
    markers: [
      "MARK_INDEX_PAGE",
      "MARK_ABOUT_PAGE",
      "MARK_HEADER_VIA_SUBPATH_IMPORT",
      "MARK_FOOTER_VIA_TSCONFIG_ALIAS",
      "MARK_ROUTER_NOT_FOUND",
    ],
  },
  {
    // Global request middleware: the template writes this file whenever an
    // auth add-on (Clerk, WorkOS) is picked, and CSRF protection rides on it.
    name: "start-entry",
    files: {
      "src/start.ts": `import { createMiddleware, createStart } from '@tanstack/react-start'

const marked = createMiddleware().server(({ next }) => {
  console.log('MARK_START_MIDDLEWARE')
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [marked],
}))
`,
    },
    markers: ["MARK_START_MIDDLEWARE"],
  },
  {
    // An API endpoint: a file route with server handlers and no component.
    name: "server-route",
    files: {
      "src/routes/api/hello.ts": `import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/hello')({
  server: {
    handlers: {
      GET: () => new Response('MARK_SERVER_ROUTE'),
    },
  },
})
`,
    },
    markers: ["MARK_SERVER_ROUTE"],
  },
  {
    // A server function reading the request: \`@tanstack/react-start/server\`
    // is where Start keeps getRequestHeader, setResponseHeader, getCookie...
    name: "server-function",
    files: {
      "src/routes/about.tsx": `import { createFileRoute } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'

const whoAmI = createServerFn({ method: 'GET' }).handler(async () => {
  return 'MARK_SERVER_FN ' + (getRequestHeader('user-agent') ?? '')
})

export const Route = createFileRoute('/about')({
  loader: () => whoAmI(),
  component: () => <p>{Route.useLoaderData()}</p>,
})
`,
    },
    markers: ["MARK_SERVER_FN"],
  },
  {
    // \`tanstackStart({ srcDirectory })\`: an app that keeps its code in app/,
    // as every Start app did before src/ became the default.
    name: "src-directory",
    files: {
      "vite.config.ts": `import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [tanstackStart({ srcDirectory: 'app' }), viteReact()],
})
`,
      ...moved("src/", "app/"),
    },
    markers: ["MARK_INDEX_PAGE", "MARK_ABOUT_PAGE"],
  },
];

/** The template's files under `from`, moved under `to`. */
function moved(from: string, to: string): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, text] of Object.entries(TEMPLATE)) {
    if (!key.startsWith(from)) continue;
    out[key] = null;
    out[to + key.slice(from.length)] = text.replace(
      /"#\/\*": \["\.\/src\/\*"\]/,
      `"#/*": ["./${to}*"]`,
    );
  }
  return out;
}

export type ScenarioReport = {
  name: string;
  /**
   * The validation `val publish` runs first: not run, and why; or what
   * `val validate` counted as errors, or why it threw.
   */
  validation:
    | { ran: false; reason: string }
    | { ran: true; errors: number }
    | { ran: true; threw: string };
  publish: { status: string; message: string | null };
  build: {
    status: string;
    message: string | null;
    warnings: string[];
    /** Marker -> whether it is in the server code, the client code. */
    markers: Record<string, { server: boolean; client: boolean }>;
  };
};

function writeProject(files: Record<string, string | null>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "val-any-start-"));
  const merged: Record<string, string | null> = { ...TEMPLATE, ...files };
  for (const [key, text] of Object.entries(merged)) {
    if (text === null) continue;
    const file = path.join(root, ...key.split("/"));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  // This package's install stands in for the app's: it has the builder's
  // optional peers. React and Start are the platform's base layer, so they
  // are never read from here.
  fs.symlinkSync(
    path.join(__dirname, "..", "..", "..", "node_modules"),
    path.join(root, "node_modules"),
    "dir",
  );
  return root;
}

/** Every built file under `dir` whose artifact key starts with one of `keys`. */
function textOf(dir: string, keys: string[]): string {
  const out: string[] = [];
  const walk = (sub: string) => {
    for (const entry of fs.readdirSync(sub, { withFileTypes: true })) {
      const full = path.join(sub, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const key = path.relative(dir, full).split(path.sep).join("/");
        if (keys.some((k) => key === k || key.startsWith(`${k}/`))) {
          out.push(fs.readFileSync(full, "utf8"));
        }
      }
    }
  };
  walk(dir);
  return out.join("\n");
}

async function run(scenario: Scenario): Promise<ScenarioReport> {
  const root = writeProject(scenario.files);
  const fake = await startFakeContentService({ token: TOKEN });
  try {
    const decision = publishValidation(root, {});
    const validation: ScenarioReport["validation"] = !decision.run
      ? { ran: false, reason: decision.reason }
      : await validateOnce({
          projectRoot: root,
          fix: false,
          blockingOnly: true,
        }).then(
          (errors) => ({ ran: true, errors }),
          (error: unknown) => ({
            ran: true,
            threw: error instanceof Error ? error.message : String(error),
          }),
        );
    const published = await runPublish({
      root,
      commit: COMMIT,
      branch: "main",
      env: { VAL_PROJECT_TOKEN: TOKEN, VAL_CONTENT_URL: fake.url },
      sleep: () => Promise.resolve(),
      log: () => {},
      typecheck: false,
    });

    const target = await createPublishClient({
      host: fake.url,
      token: TOKEN,
    }).buildTarget();
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "val-any-start-out-"));
    try {
      const built = await buildArtifacts({
        root,
        target,
        project: "",
        contentHost: fake.url,
        git: { commit: COMMIT, branch: "main" },
        env: {},
        outDir,
        typecheck: false,
      });
      const server = textOf(outDir, ["server", "chunk/server"]);
      const client = textOf(outDir, ["client", "chunk/client"]);
      return {
        name: scenario.name,
        validation,
        publish: {
          status: published.status,
          message: "message" in published ? published.message : null,
        },
        build: {
          status: built.status,
          message: built.status === "error" ? built.message : null,
          warnings: built.status === "built" ? built.warnings : [],
          markers: Object.fromEntries(
            scenario.markers.map((marker) => [
              marker,
              {
                server: server.includes(marker),
                client: client.includes(marker),
              },
            ]),
          ),
        },
      };
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  } finally {
    await fake.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

(async () => {
  const reports: ScenarioReport[] = [];
  for (const scenario of SCENARIOS) reports.push(await run(scenario));
  process.stdout.write(`${JSON.stringify(reports)}\n`);
})().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : error}\n`);
  process.exit(1);
});
