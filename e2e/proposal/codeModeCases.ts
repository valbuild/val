/**
 * The code-mode catalogue: the changes the assistant's tools most often make
 * to a site's code, each written ONCE, as the tool calls a model makes for it
 * (no model is ever called), with what should follow. Every level's runner
 * reads this file and drives the product's own code with it:
 *
 * - `headless`: `scenarios/src/codeModeCatalogue.scenario.test.ts`. The
 *   tools as `useAI` runs them, Val's real server, the Studio's stores; the
 *   change built on Val Build as code mode builds it by itself, the page
 *   check of the built page, the checks bar; a Build lands and the Studio
 *   does not reload. Its typecheck is
 *   `packages/shared/src/typecheck/codeModeCatalogue.test.ts`: the Studio's
 *   proposal typecheck, for every case that says what it comes to.
 * - `build`: `packages/cli/src/publish/codeModeCatalogue.test.ts`. The site
 *   published by `val publish`, the change built by `runStudioDeploy` with
 *   the real builder: what the page would be given -- its code and its CSS.
 *   (A proposal's quick preview and Build are Val Build's, in valbuild/home.)
 * - `jsdom`: `packages/tanstack/src/quickPreviewCatalogue.test.tsx`. The
 *   case's page server-rendered by the site's code, then taken over by the
 *   changed code through `QuickPreviewRender`, as a quick preview's page
 *   is: the change on the page (text, markup, inline style), and nothing
 *   in its log (no React #418).
 * - `browser`: `e2e/proposal/codeModeCatalogue.spec.ts`. A real Studio and
 *   page: the tools, the quick preview in the canvas, the page log, the
 *   checks bar, Build, and no reload. The mock's quick preview bundles
 *   nothing, so the canvas shows the example app, not the case's site.
 * - `platform`: valbuild/home's `platform/scripts/loop.ts`, the one place a
 *   real build is drawn by a real browser on the real platform. It runs
 *   the site as `codeModePlatformSite.ts` makes it runnable there (a
 *   document shell and Val around the same files); that every platform
 *   case's turns fit it is `packages/cli/src/publish/codeModePlatformSite.test.ts`.
 *
 * A case with `knownBug` runs as `test.failing` (jest) / `test.fail`
 * (Playwright) at the levels the bug is seen at, so it turns red when fixed:
 * take the bug off then. See `docs/handoff/code-mode-test-rig-plan.md`.
 *
 * The site is `codeModeSite.ts`'s `styledSiteCode` (a hero, a button, the
 * index route, a root route linking a Tailwind stylesheet), plus what a
 * case's `site` adds.
 */
import {
  BUTTON_FILE,
  HERO_FILE,
  ROOT_ROUTE_FILE,
  ROUTE_FILE,
  STYLESHEET_FILE,
  bareImportRootRoute,
  button,
  darkHero,
  heroSection,
  indexRoute,
  styledSiteCode,
} from "./codeModeSite";

/** One tool call of a scripted turn, as the assistant sends it. */
export type ToolStep = { name: string; arguments: Record<string, unknown> };

/** Where a case runs (see the top of this file). */
export type CaseLevel = "headless" | "jsdom" | "build" | "browser" | "platform";

/**
 * What the quick preview of the change should come to: the browser half of
 * the change, over the last build's server.
 *
 * - `shown`: the page in the preview shows the change.
 * - `blocked`: a quick preview cannot show it (`why`). Code mode builds the
 *   change by itself once it settles, and the page check reads that built
 *   page, never the quick preview, so nothing has to decide this
 *   (`docs/handoff/code-mode-auto-build-plan.md`); it says what a person
 *   sees in the seconds before the Build lands.
 * - `fails`: the change does not bundle; the preview fails and says why,
 *   and so does its Build.
 */
export type PreviewOutcome =
  | { kind: "shown" }
  | {
      kind: "blocked";
      why:
        | "new-route"
        | "removed-route"
        | "dependency"
        | "schema"
        | "module"
        | "server-code";
    }
  | { kind: "fails"; why: "bundle" };

export type CodeModeCase = {
  id: string;
  title: string;
  /**
   * The site's framework: `tanstack` (the default) starts from
   * `styledSiteCode`, `next` from `nextSiteCode`.
   */
  framework?: "tanstack" | "next";
  /** Files the site has before the change, over its framework's site. */
  site?: Record<string, string>;
  /** The turns, in order, each the tool calls of one scripted turn. */
  turns: ToolStep[][];
  expect: {
    /** Tool calls that should answer `isError`, by turn and index. Else all succeed. */
    toolErrors?: Array<[turn: number, call: number]>;
    /** The staged files after the turns: text, or `null` for a deleted file. */
    staged: Record<string, string | null>;
    preview: PreviewOutcome;
    /**
     * On the page once the change is shown: text that has to be there, and
     * CSS the page's stylesheet has to have (as it appears in the CSS:
     * escaped selectors, `#rrggbb` colours).
     */
    onPage?: {
      text?: string[];
      css?: string[];
      /** Selectors that match on the page. */
      markup?: string[];
      /** Inline style an element has: `selector`, the style's property, its value. */
      style?: Array<[selector: string, property: string, value: string]>;
    };
    /**
     * Errors the change itself causes on the page (I4): each is text the
     * page log's error has. Any other error on the page is a bug.
     */
    pageErrors?: string[];
    /** `ok`, or the number of problems the check reports. */
    typecheck?: "ok" | { errors: number };
    lint?: "ok" | { problems: number };
    /** After Build: served without a reload, or the build fails. */
    build: "no-reload" | "fails";
  };
  /** The levels this case runs at. */
  levels: CaseLevel[];
  /** The bug that keeps this case red, and the levels it is seen at. */
  knownBug?: { what: string; levels: CaseLevel[] };
};

/** `edit_file`, as the assistant sends it. */
export function edit(
  path: string,
  oldString: string,
  newString: string,
): ToolStep {
  return {
    name: "edit_file",
    arguments: {
      path,
      old_string: oldString,
      new_string: newString,
      message: `Change ${path}`,
    },
  };
}

/** `write_files`, as the assistant sends it: `null` deletes a file. */
export function write(files: Record<string, string | null>): ToolStep {
  return { name: "write_files", arguments: { files, message: "Change files" } };
}

/** A file as one edit leaves it: the edit applied, once, or a thrown error. */
export function edited(text: string, oldString: string, newString: string) {
  const at = text.indexOf(oldString);
  if (at === -1 || text.indexOf(oldString, at + 1) !== -1) {
    throw new Error(`'${oldString}' is not in the file exactly once`);
  }
  return text.slice(0, at) + newString + text.slice(at + oldString.length);
}

const heroSectionTag = `    <section className="bg-white text-black py-24">`;
const secondaryButton = `      className={variant === "primary" ? "bg-black text-white" : "border"}`;
const heroTitle = `      <h1 className="text-5xl font-bold">{title}</h1>`;
const heroButtons = `      <div className="mt-8 flex gap-4">`;
const heroImport = `import { Button } from "../Button";`;

const ABOUT_ROUTE = "src/routes/about.tsx";
const BADGE_FILE = "src/components/Badge.tsx";
const LOGO_FILE = "src/components/logo.svg";
const THEME_FILE = "src/theme.css";
const TSCONFIG = "tsconfig.json";

const badge = `export function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-emerald-600 px-3 text-white">{children}</span>;
}
`;

/** A theme the stylesheet imports, as the templates' `theme/theme.css` is. */
const theme = `@theme {\n  --color-brand: #123456;\n}\n`;
const themedStylesheet = `@import "tailwindcss";\n@import "./theme.css";\n`;

const tsconfig = `{
  "compilerOptions": {
    "jsx": "react-jsx",
    "strict": true,
    "baseUrl": ".",
    "paths": { "~/*": ["./src/*"] }
  }
}
`;

const k1Hero = edited(heroSection, darkHero.old_string, darkHero.new_string);
const k2Button = edited(
  button,
  secondaryButton,
  `      className={variant === "primary" ? "bg-black text-white" : "border-2! border-red-500!"}`,
);
const k3Hero = edited(
  heroSection,
  heroTitle,
  `      <h1 className="text-5xl font-bold" style={{ letterSpacing: "0.2em" }}>{title}</h1>`,
);
const k31HeroTag = `    <section className="bg-white text-black py-24" style={{ border: "4px solid rgb(22, 163, 74)" }}>`;
const k31Hero = edited(heroSection, heroSectionTag, k31HeroTag);
const k5Route = edited(
  indexRoute,
  `        title="Dette er så gøy"`,
  `        title="Dette er enda gøyere"`,
);
const k6Hero = edited(
  heroSection,
  heroTitle,
  `      <header data-k6="">\n        <h1 className="text-5xl font-bold">{title}</h1>\n        {intro.length > 0 && <small>Les mer</small>}\n      </header>`,
);
const k7Hero = edited(
  edited(
    heroSection,
    heroImport,
    `${heroImport}\nimport { Badge } from "../Badge";`,
  ),
  heroButtons,
  `      <Badge>Ny</Badge>\n${heroButtons}`,
);
const k8Route = `import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/about")({
  component: () => <main><h1>Om oss</h1></main>,
});
`;
const k8Index = edited(
  indexRoute,
  `    </main>`,
  `      <a href="/about">Om oss</a>\n    </main>`,
);
const k9Hero = edited(
  edited(heroSection, `${heroImport}\n`, ""),
  `      <div className="mt-8 flex gap-4">
        <Button href="/kontakt">Kontakt oss</Button>
        <Button href="/tjenester" variant="secondary">
          Våre tjenester
        </Button>
      </div>
`,
  "",
);
const k10Hero = edited(
  heroSection,
  heroImport,
  `import { Button } from "../ActionButton";`,
);
const k11Package = edited(
  styledSiteCode["package.json"] ?? "",
  `    "react": "^19.2.8"`,
  `    "react": "^19.2.8",\n    "date-fns": "^4.1.0"`,
);
const k11Hero = edited(
  edited(
    heroSection,
    heroImport,
    `${heroImport}\nimport { format } from "date-fns";`,
  ),
  heroButtons,
  `      <time>{format(new Date(0), "yyyy")}</time>\n${heroButtons}`,
);
const k14Hero = edited(
  heroSection,
  heroTitle,
  `      <h1 className="text-5xl font-bold">{title.toFixed(2)}</h1>`,
);
/**
 * Val's lint rules (the `lint` tool) are Val's, not ESLint's: a `c.define`
 * whose path is not its own file's is one of them.
 */
const K15_MODULE = "src/content/extra.val.ts";
const k15Module = `import { c, s } from "../../val.config";

export default c.define("/src/content/other.val.ts", s.string(), "Ekstra");
`;
const k16Hero = edited(heroSection, heroTitle, `      <h1 className="text-5xl`);
const k17Hero = edited(
  heroSection,
  heroSectionTag,
  `    <section className="bg-slate-900 text-white py-24">`,
);
const k17Button = edited(
  button,
  secondaryButton,
  `      className={variant === "primary" ? "bg-white text-black" : "border"}`,
);
const k17Route = edited(
  indexRoute,
  `        intro="Vi lager nettsider som er enkle å endre."`,
  `        intro="Vi lager nettsider som alle kan endre."`,
);
const k22Theme = edited(theme, `#123456`, `#654321`);
const k22Hero = edited(
  heroSection,
  heroSectionTag,
  `    <section className="bg-brand text-black py-24">`,
);
const k23Hero = edited(
  edited(
    heroSection,
    heroImport,
    `${heroImport}\nimport logo from "../logo.svg";`,
  ),
  heroButtons,
  `      <img src={logo} alt="" data-k23="" />\n${heroButtons}`,
);
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>\n`;
const k24Hero = edited(
  edited(
    heroSection,
    heroImport,
    `${heroImport}\nimport { Badge } from "~/components/Badge";`,
  ),
  heroButtons,
  `      <Badge>Alias</Badge>\n${heroButtons}`,
);
const k25Root = edited(
  styledSiteCode[ROOT_ROUTE_FILE] ?? "",
  `  head: () => ({ links: [{ rel: "stylesheet", href: appCss }] }),`,
  `  head: () => ({\n    meta: [{ name: "description", content: "Nettsider som er enkle å endre" }],\n    links: [{ rel: "stylesheet", href: appCss }],\n  }),`,
);

/** K26: a server function the home route's loader calls. */
const GREETING_FILE = "src/server/greeting.ts";
const greeting = `import { createServerFn } from "@tanstack/react-start";

export const getGreeting = createServerFn({ method: "GET" }).handler(async () => {
  return "Hei fra serveren";
});
`;
const k26Greeting = edited(
  greeting,
  `return "Hei fra serveren";`,
  `return "Hei igjen fra serveren";`,
);
const greetingRoute = `import { createFileRoute } from "@tanstack/react-router";
import HeroSection from "../components/sections/HeroSection";
import { getGreeting } from "../server/greeting";

export const Route = createFileRoute("/")({
  loader: () => getGreeting(),
  component: Home,
});

function Home() {
  const greeting = Route.useLoaderData();
  return (
    <main>
      <HeroSection title={greeting} intro="Vi lager nettsider som er enkle å endre." />
    </main>
  );
}
`;

/** K28: what the whole site is laid out in, not only its head (K25). */
const k28Root = edited(
  styledSiteCode[ROOT_ROUTE_FILE] ?? "",
  `  component: () => <Outlet />,`,
  `  component: () => (\n    <>\n      <header>Nettsider AS</header>\n      <Outlet />\n    </>\n  ),`,
);

/**
 * K29, K30: a Next.js site's app router, as `examples/next` writes it. Only
 * where nothing is TanStack's: the jsdom and build levels are TanStack's.
 */
const NEXT_PAGE_FILE = "app/page.tsx";
const NEXT_ABOUT_FILE = "app/om-oss/page.tsx";
const nextSiteCode: Record<string, string> = {
  "package.json": `{
  "name": "code-mode-next-site",
  "private": true,
  "dependencies": {
    "@valbuild/next": "^0.158.0",
    "next": "^16.0.0",
    "react": "^19.2.8"
  }
}
`,
  "app/layout.tsx": `export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="no">
      <body>{children}</body>
    </html>
  );
}
`,
  [NEXT_PAGE_FILE]: `export default function Page() {
  return (
    <main>
      <h1>Dette er så gøy</h1>
    </main>
  );
}
`,
};
const k29Page = edited(
  nextSiteCode[NEXT_PAGE_FILE] ?? "",
  `<h1>Dette er så gøy</h1>`,
  `<h1>Dette er enda gøyere</h1>`,
);
const nextAbout = `export default function About() {
  return <main><h1>Om oss</h1></main>;
}
`;

/**
 * K12, K13: a content module of the site, and the list that registers it --
 * which names `content/home.val.ts` too, the module every headless world
 * runs (`codeModeCatalogue.scenario.test.ts`), or Val's lint reports it.
 */
const HERO_MODULE = "src/content/hero.val.ts";
const MODULES_FILE = "val.modules.ts";
const heroModule = `import { c, s } from "../../val.config";

export default c.define(
  "/src/content/hero.val.ts",
  s.object({ title: s.string() }),
  { title: "Velkommen" },
);
`;
const valModules = `import { modules } from "@valbuild/tanstack";
import { config } from "./val.config";

export default modules(config, [
  { def: () => import("./content/home.val") },
  { def: () => import("./src/content/hero.val") },
]);
`;
const k12Module = edited(
  heroModule,
  `  s.object({ title: s.string() }),
  { title: "Velkommen" },`,
  `  s.object({ title: s.string(), eyebrow: s.string() }),
  { title: "Velkommen", eyebrow: "Nytt" },`,
);
const FOOTER_MODULE = "src/content/footer.val.ts";
const footerModule = `import { c, s } from "../../val.config";

export default c.define("/src/content/footer.val.ts", s.string(), "Hilsen oss");
`;
const k13Modules = edited(
  valModules,
  `  { def: () => import("./src/content/hero.val") },`,
  `  { def: () => import("./src/content/hero.val") },
  { def: () => import("./src/content/footer.val") },`,
);

/*
 * The stylesheet bug (a class a change adds had no style: the stored source
 * had no stylesheet, so the build shipped the live one) was marked on K2,
 * K7, K17 and K22 at the browser and platform levels until it was shown
 * fixed there. Fixed by valbuild/val#1112 (`val publish`) and
 * valbuild/home#435 (home's publisher, and Val Build on
 * `@valbuild/tanstack-build` 0.158.2): on 0.158.x the loop's 5e', 5e'' and
 * 5e''' and the journeys' colour checks pass. The browser level never could
 * see it: the mock's quick preview bundles nothing.
 */

export const CASES: CodeModeCase[] = [
  {
    id: "K1",
    title: "change an existing Tailwind class",
    turns: [[edit(HERO_FILE, darkHero.old_string, darkHero.new_string)]],
    expect: {
      staged: { [HERO_FILE]: k1Hero },
      preview: { kind: "shown" },
      onPage: { markup: ["section.bg-black"], css: [".bg-black"] },
      typecheck: "ok",
      lint: "ok",
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser", "platform"],
  },
  {
    id: "K2",
    title: "add a Tailwind class new to the site, important",
    turns: [
      [
        edit(
          BUTTON_FILE,
          secondaryButton,
          `      className={variant === "primary" ? "bg-black text-white" : "border-2! border-red-500!"}`,
        ),
      ],
    ],
    expect: {
      staged: { [BUTTON_FILE]: k2Button },
      preview: { kind: "shown" },
      onPage: {
        markup: ['a[class~="border-red-500!"]'],
        css: [".border-red-500\\!"],
      },
      typecheck: "ok",
      lint: "ok",
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser", "platform"],
  },
  {
    id: "K3",
    title: "add an inline style",
    turns: [
      [
        edit(
          HERO_FILE,
          heroTitle,
          `      <h1 className="text-5xl font-bold" style={{ letterSpacing: "0.2em" }}>{title}</h1>`,
        ),
      ],
    ],
    expect: {
      staged: { [HERO_FILE]: k3Hero },
      preview: { kind: "shown" },
      onPage: { style: [["h1", "letterSpacing", "0.2em"]] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K4",
    title: "edit the site's stylesheet",
    turns: [
      [
        edit(
          STYLESHEET_FILE,
          `@import "tailwindcss";\n`,
          `@import "tailwindcss";\n\nh1 { color: #0a0b0c; }\n`,
        ),
      ],
    ],
    expect: {
      staged: {
        [STYLESHEET_FILE]: `@import "tailwindcss";\n\nh1 { color: #0a0b0c; }\n`,
      },
      preview: { kind: "shown" },
      onPage: { css: ["#0a0b0c"] },
      build: "no-reload",
    },
    // Not the Tailwind bug: the stylesheet is among the proposal's files, so
    // the tab has it and compiles it.
    levels: ["jsdom", "headless", "build", "browser", "platform"],
  },
  {
    id: "K5",
    title: "change text",
    turns: [
      [
        edit(
          ROUTE_FILE,
          `        title="Dette er så gøy"`,
          `        title="Dette er enda gøyere"`,
        ),
      ],
    ],
    expect: {
      staged: { [ROUTE_FILE]: k5Route },
      preview: { kind: "shown" },
      onPage: { text: ["Dette er enda gøyere"] },
      typecheck: "ok",
      lint: "ok",
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser", "platform"],
  },
  {
    id: "K6",
    title: "change markup: wrap in an element, add a conditional",
    turns: [
      [
        edit(
          HERO_FILE,
          heroTitle,
          `      <header data-k6="">\n        <h1 className="text-5xl font-bold">{title}</h1>\n        {intro.length > 0 && <small>Les mer</small>}\n      </header>`,
        ),
      ],
    ],
    expect: {
      staged: { [HERO_FILE]: k6Hero },
      preview: { kind: "shown" },
      onPage: { markup: ["header[data-k6] > h1"], text: ["Les mer"] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K7",
    title: "a new component, imported by an existing one",
    turns: [
      [
        write({ [BADGE_FILE]: badge }),
        edit(
          HERO_FILE,
          heroImport,
          `${heroImport}\nimport { Badge } from "../Badge";`,
        ),
        edit(HERO_FILE, heroButtons, `      <Badge>Ny</Badge>\n${heroButtons}`),
      ],
    ],
    expect: {
      staged: { [BADGE_FILE]: badge, [HERO_FILE]: k7Hero },
      preview: { kind: "shown" },
      onPage: {
        markup: ["span.bg-emerald-600"],
        text: ["Ny"],
        css: [".bg-emerald-600"],
      },
      typecheck: "ok",
      lint: "ok",
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser", "platform"],
  },
  {
    id: "K8",
    title: "a new route, and a link to it",
    turns: [
      [
        write({ [ABOUT_ROUTE]: k8Route }),
        edit(
          ROUTE_FILE,
          `    </main>`,
          `      <a href="/about">Om oss</a>\n    </main>`,
        ),
      ],
    ],
    expect: {
      staged: { [ABOUT_ROUTE]: k8Route, [ROUTE_FILE]: k8Index },
      preview: { kind: "blocked", why: "new-route" },
      build: "no-reload",
    },
    levels: ["headless", "build", "browser"],
  },
  {
    id: "K9",
    title: "delete a component and its import",
    turns: [
      [
        write({ [BUTTON_FILE]: null }),
        edit(HERO_FILE, `${heroImport}\n`, ""),
        edit(
          HERO_FILE,
          `      <div className="mt-8 flex gap-4">
        <Button href="/kontakt">Kontakt oss</Button>
        <Button href="/tjenester" variant="secondary">
          Våre tjenester
        </Button>
      </div>
`,
          "",
        ),
      ],
    ],
    expect: {
      staged: { [BUTTON_FILE]: null, [HERO_FILE]: k9Hero },
      preview: { kind: "shown" },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K10",
    title: "rename a file and update its importer, in one call",
    turns: [
      [
        write({
          [BUTTON_FILE]: null,
          "src/components/ActionButton.tsx": button,
          [HERO_FILE]: k10Hero,
        }),
      ],
    ],
    expect: {
      staged: {
        [BUTTON_FILE]: null,
        "src/components/ActionButton.tsx": button,
        [HERO_FILE]: k10Hero,
      },
      preview: { kind: "shown" },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K11",
    title: "import a new dependency, with package.json changed",
    turns: [[write({ "package.json": k11Package, [HERO_FILE]: k11Hero })]],
    expect: {
      staged: { "package.json": k11Package, [HERO_FILE]: k11Hero },
      preview: { kind: "blocked", why: "dependency" },
      build: "no-reload",
    },
    levels: ["headless", "browser"],
  },
  {
    id: "K12",
    title: "change a content module's schema and its content",
    site: { [HERO_MODULE]: heroModule, [MODULES_FILE]: valModules },
    turns: [[write({ [HERO_MODULE]: k12Module })]],
    expect: {
      staged: { [HERO_MODULE]: k12Module },
      preview: { kind: "blocked", why: "schema" },
      lint: "ok",
      build: "no-reload",
    },
    levels: ["headless"],
  },
  {
    id: "K13",
    title: "a new content module, registered in val.modules.ts",
    site: { [HERO_MODULE]: heroModule, [MODULES_FILE]: valModules },
    turns: [
      [write({ [FOOTER_MODULE]: footerModule, [MODULES_FILE]: k13Modules })],
    ],
    expect: {
      staged: { [FOOTER_MODULE]: footerModule, [MODULES_FILE]: k13Modules },
      preview: { kind: "blocked", why: "module" },
      lint: "ok",
      build: "no-reload",
    },
    levels: ["headless"],
  },
  {
    id: "K14",
    title: "a type error",
    turns: [
      [
        edit(
          HERO_FILE,
          heroTitle,
          `      <h1 className="text-5xl font-bold">{title.toFixed(2)}</h1>`,
        ),
      ],
    ],
    expect: {
      staged: { [HERO_FILE]: k14Hero },
      preview: { kind: "shown" },
      // The type error is a runtime error too: a string has no toFixed.
      pageErrors: ["toFixed is not a function"],
      typecheck: { errors: 1 },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "browser"],
  },
  {
    id: "K15",
    title: "a Val lint problem: a c.define path that is not the file's own",
    turns: [[write({ [K15_MODULE]: k15Module })]],
    expect: {
      staged: { [K15_MODULE]: k15Module },
      preview: { kind: "shown" },
      lint: { problems: 1 },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "browser"],
  },
  {
    id: "K16",
    title: "code that does not bundle",
    turns: [[edit(HERO_FILE, heroTitle, `      <h1 className="text-5xl`)]],
    expect: {
      staged: { [HERO_FILE]: k16Hero },
      preview: { kind: "fails", why: "bundle" },
      // Val's lint parses the file it lints: the parse error is its problem.
      lint: { problems: 1 },
      build: "fails",
    },
    levels: ["headless", "build", "browser", "platform"],
  },
  {
    id: "K17",
    title: "several edits across three files in one turn",
    turns: [
      [
        edit(
          HERO_FILE,
          heroSectionTag,
          `    <section className="bg-slate-900 text-white py-24">`,
        ),
        edit(
          BUTTON_FILE,
          secondaryButton,
          `      className={variant === "primary" ? "bg-white text-black" : "border"}`,
        ),
        edit(
          ROUTE_FILE,
          `        intro="Vi lager nettsider som er enkle å endre."`,
          `        intro="Vi lager nettsider som alle kan endre."`,
        ),
      ],
    ],
    expect: {
      staged: {
        [HERO_FILE]: k17Hero,
        [BUTTON_FILE]: k17Button,
        [ROUTE_FILE]: k17Route,
      },
      preview: { kind: "shown" },
      onPage: {
        markup: ["section.bg-slate-900"],
        text: ["Vi lager nettsider som alle kan endre."],
        css: [".bg-slate-900"],
      },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K21",
    title: "a change to a site that imports its stylesheet for its effect",
    site: { [ROOT_ROUTE_FILE]: bareImportRootRoute },
    turns: [[edit(HERO_FILE, darkHero.old_string, darkHero.new_string)]],
    expect: {
      staged: { [HERO_FILE]: k1Hero },
      preview: { kind: "shown" },
      onPage: { markup: ["section.bg-black"], css: [".bg-black"] },
      build: "no-reload",
    },
    levels: ["jsdom", "build", "platform"],
    // Fixed by the change that fixed the stylesheet bug (see above). Shown
    // fixed on the platform on 2026-11-30: the loop (`--dir`) over
    // template-tanstack-full with `import "../styles.css"` in `_site.tsx`
    // instead of its `?url` link, where every stylesheet and build check
    // passed (Val Build's, the quick preview's, the assistant's turn's).
  },
  {
    id: "K22",
    title: "change a theme token the stylesheet imports",
    site: { [STYLESHEET_FILE]: themedStylesheet, [THEME_FILE]: theme },
    turns: [
      [
        edit(THEME_FILE, `#123456`, `#654321`),
        edit(
          HERO_FILE,
          heroSectionTag,
          `    <section className="bg-brand text-black py-24">`,
        ),
      ],
    ],
    expect: {
      staged: { [THEME_FILE]: k22Theme, [HERO_FILE]: k22Hero },
      preview: { kind: "shown" },
      onPage: { markup: ["section.bg-brand"], css: ["#654321", ".bg-brand"] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "platform"],
  },
  {
    id: "K23",
    title: "import a new image from a component",
    turns: [[write({ [LOGO_FILE]: logoSvg }), write({ [HERO_FILE]: k23Hero })]],
    expect: {
      staged: { [LOGO_FILE]: logoSvg, [HERO_FILE]: k23Hero },
      preview: { kind: "shown" },
      onPage: { markup: ["img[data-k23]"] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K24",
    title: "import through a tsconfig path alias",
    site: { [TSCONFIG]: tsconfig, [BADGE_FILE]: badge },
    turns: [[write({ [HERO_FILE]: k24Hero })]],
    expect: {
      staged: { [HERO_FILE]: k24Hero },
      preview: { kind: "shown" },
      onPage: { text: ["Alias"] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K25",
    title: "change the head of a layout",
    turns: [[write({ [ROOT_ROUTE_FILE]: k25Root })]],
    expect: {
      staged: { [ROOT_ROUTE_FILE]: k25Root },
      preview: { kind: "shown" },
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build"],
  },
  {
    id: "K26",
    title: "change what a server function answers",
    site: { [GREETING_FILE]: greeting, [ROUTE_FILE]: greetingRoute },
    turns: [
      [
        edit(
          GREETING_FILE,
          `return "Hei fra serveren";`,
          `return "Hei igjen fra serveren";`,
        ),
      ],
    ],
    expect: {
      staged: { [GREETING_FILE]: k26Greeting },
      preview: { kind: "blocked", why: "server-code" },
      build: "no-reload",
    },
    // Was a known bug (the page check judged the quick preview, which runs
    // the last build's server): the page check reads the built page now.
    levels: ["headless"],
  },
  {
    id: "K27",
    title: "remove a route, and the link to it",
    site: { [ABOUT_ROUTE]: k8Route, [ROUTE_FILE]: k8Index },
    turns: [
      [
        write({ [ABOUT_ROUTE]: null }),
        edit(ROUTE_FILE, `      <a href="/about">Om oss</a>\n`, ""),
      ],
    ],
    expect: {
      staged: { [ABOUT_ROUTE]: null, [ROUTE_FILE]: indexRoute },
      preview: { kind: "blocked", why: "removed-route" },
      build: "no-reload",
    },
    levels: ["headless", "build", "browser"],
  },
  {
    id: "K28",
    title: "change the markup of the root layout",
    turns: [[write({ [ROOT_ROUTE_FILE]: k28Root })]],
    expect: {
      staged: { [ROOT_ROUTE_FILE]: k28Root },
      preview: { kind: "shown" },
      onPage: { text: ["Nettsider AS"], markup: ["header + main"] },
      typecheck: "ok",
      lint: "ok",
      build: "no-reload",
    },
    levels: ["jsdom", "headless", "build", "browser"],
  },
  {
    id: "K29",
    title: "Next.js: change the text of an app-router page",
    framework: "next",
    turns: [
      [
        edit(
          NEXT_PAGE_FILE,
          `<h1>Dette er så gøy</h1>`,
          `<h1>Dette er enda gøyere</h1>`,
        ),
      ],
    ],
    expect: {
      staged: { [NEXT_PAGE_FILE]: k29Page },
      preview: { kind: "shown" },
      build: "no-reload",
    },
    levels: ["headless"],
  },
  {
    id: "K30",
    title: "Next.js: a new app-router page",
    framework: "next",
    turns: [[write({ [NEXT_ABOUT_FILE]: nextAbout })]],
    expect: {
      staged: { [NEXT_ABOUT_FILE]: nextAbout },
      preview: { kind: "blocked", why: "new-route" },
      build: "no-reload",
    },
    levels: ["headless"],
  },
  {
    /*
     * Reported live: "a green border" on the hero, and the assistant said
     * the quick preview did not show it because "React doesn't repair
     * mismatched inline styles when it hydrates". A quick preview does not
     * hydrate the site (`QuickPreviewRender`), so an inline style on the
     * hero's own element is shown -- as K3's on its heading is.
     */
    id: "K31",
    title: "a border on the hero, as an inline style",
    turns: [[edit(HERO_FILE, heroSectionTag, k31HeroTag)]],
    expect: {
      staged: { [HERO_FILE]: k31Hero },
      preview: { kind: "shown" },
      onPage: { style: [["section", "border", "4px solid rgb(22, 163, 74)"]] },
      build: "no-reload",
    },
    levels: ["jsdom", "headless"],
  },
];

/** The site a case starts from. */
export function siteOf(c: CodeModeCase): Record<string, string> {
  const base = c.framework === "next" ? nextSiteCode : styledSiteCode;
  return { ...base, ...c.site };
}

/** The cases that run at a level. */
export function casesAt(level: CaseLevel): CodeModeCase[] {
  return CASES.filter((c) => c.levels.includes(level));
}

/** Whether a case is known to fail at a level. */
export function knownToFailAt(c: CodeModeCase, level: CaseLevel): boolean {
  return c.knownBug?.levels.includes(level) ?? false;
}
