/**
 * Builds one small project's dependency layer against a platform that is
 * nothing but FACTS -- `BuildTarget.base`, no checkout, no built base layer --
 * which is how `val publish` sees the platform from a project's CI, and reports
 * what each build did.
 *
 * The project is the incident in PINS.md in miniature: a dependency that
 * reaches a TanStack package the base layer splits (`start-server-core`, which
 * is never a direct dependency of anything), installed two patches away from
 * the platform's, and importing a name from a base chunk. A separate process
 * because `rolldown` is ESM-only and jest runs CommonJS here.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { init as initLexer, parse as lexModule } from "es-module-lexer";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { BuildTarget } from "../contract";
import {
  buildVendorLayer,
  PinSkewError,
  type PinSkew,
  type VendorPlatform,
} from "../node/vendorLayer";

type Facts = Pick<BuildTarget["base"], "pins" | "exports">;

export type Outcome =
  | {
      built: true;
      modules: Record<string, string>;
      skipped: Array<{ specifier: string; reason: string }>;
    }
  | { built: false; pinSkew: Array<PinSkew> | null; message: string };

/** What a layer with server-only dependencies reports, and what it ships. */
export type ServerOnlyOutcome = {
  modules: Record<string, string>;
  skipped: Array<{ specifier: string; reason: string }>;
  workerOnly: Array<string>;
  workerOnlyReasons: Record<string, string>;
  browserCode: string;
  workerCode: string;
  browserFiles: Array<string>;
};

const remote = (facts: Facts): VendorPlatform => ({
  base: {
    rev: "base-rev-1",
    shellRev: "",
    rscShellRev: "",
    modules: {
      react: "react",
      "@tanstack/react-router": "tanstack-react-router",
    },
    rscModules: {},
    paths: {
      baseFromProject: "../vendor/",
      projectVendorDir: "pvendor/",
      rscVendorBase: "../vendor-rsc/",
      rscRuntimeSpecifier: "",
      rscRuntimePath: "",
      flightServer: "",
      serverFnBase: "/_serverFn/",
    },
    ...facts,
  },
  resolvePlatformModule: () => null,
  baseLayerDir: null,
});

const pkg = (name: string, version: string, exports: string) =>
  JSON.stringify({ name, version, type: "module", exports });

const PROJECT: Record<string, string> = {
  "package.json": JSON.stringify({ name: "fixture", dependencies: {} }),
  "node_modules/dep-a/package.json": pkg("dep-a", "1.0.0", "./index.js"),
  "node_modules/dep-a/index.js":
    'import { helper } from "@tanstack/start-server-core";\n' +
    'import { useRouter } from "@tanstack/react-router";\n' +
    "export const a = () => [helper(), useRouter];\n",
  "node_modules/@tanstack/start-server-core/package.json": pkg(
    "@tanstack/start-server-core",
    "1.169.37",
    "./dist/esm/index.js",
  ),
  // A nested manifest with no name or version, as real packages ship one: the
  // version has to come from the manifest above it.
  "node_modules/@tanstack/start-server-core/dist/esm/package.json":
    JSON.stringify({ type: "module" }),
  "node_modules/@tanstack/start-server-core/dist/esm/index.js":
    "export const helper = () => 1;\n",
  // Cannot build at all, which sends a layer down the per-dependency probe.
  "node_modules/broken/package.json": pkg("broken", "1.0.0", "./index.js"),
  "node_modules/broken/index.js": 'export * from "./missing.js";\n',
  // Server-only: Node builtins, statically, through a module of its own -- and
  // a named import, which a stub with no exports would fail to link.
  "node_modules/server-dep/package.json": pkg(
    "server-dep",
    "1.0.0",
    "./index.js",
  ),
  "node_modules/server-dep/index.js":
    'import { fileOf } from "./files.js";\n' +
    "export const read = (name) => fileOf(name);\n",
  "node_modules/server-dep/files.js":
    'import path from "path";\n' +
    'import { randomUUID } from "node:crypto";\n' +
    'export const fileOf = (name) => path.join("/", name, randomUUID());\n',
  // A builtin behind import() only: the browser gets it, and the import
  // rejects at runtime, as it always did.
  "node_modules/lazy-dep/package.json": pkg("lazy-dep", "1.0.0", "./index.js"),
  "node_modules/lazy-dep/index.js":
    'export const tryFs = () => import("node:fs").then(() => true, () => false);\n',
  // Loads a native binary, which nothing can bundle: not layered, for either
  // side, and not a reason to build every other dependency on its own.
  "node_modules/native-dep/package.json": JSON.stringify({
    name: "native-dep",
    version: "1.0.0",
    main: "./index.js",
  }),
  "node_modules/native-dep/index.js":
    'module.exports = require("./addon.node");\n',
  "node_modules/native-dep/addon.node": "\u007fELF not really a binary",
  // `events` is a builtin's name AND an installed npm package, which a browser
  // build has always used. It stays the package.
  "node_modules/events/package.json": pkg("events", "3.3.0", "./events.js"),
  "node_modules/events/events.js":
    "export class EventEmitter { on() { return 'from-the-events-package'; } }\n",
  "node_modules/emitter-dep/package.json": pkg(
    "emitter-dep",
    "1.0.0",
    "./index.js",
  ),
  // Val's server entry point for a demo, which builds for a browser -- and is
  // nothing a browser imports, so it is built for the worker only.
  "node_modules/@valbuild/tanstack/package.json": JSON.stringify({
    name: "@valbuild/tanstack",
    version: "1.0.0",
    type: "module",
    exports: {
      ".": "./index.js",
      "./demo": "./demo.js",
      "./server": "./server.js",
    },
  }),
  "node_modules/@valbuild/tanstack/index.js":
    "export const ValProvider = () => 'the-provider';\n",
  // Server-only by contract AND unbuildable: skipped, and not also reported as
  // server-only.
  "node_modules/@valbuild/tanstack/server.js":
    'export * from "./missing.js";\n',
  "node_modules/@valbuild/tanstack/demo.js":
    "export const initValDemoServer = () => 'the-built-studio-as-strings';\n",
  // CommonJS that no static analysis can read the names of: a webpack UMD
  // bundle, the shape `@typeform/embed-react` ships. rolldown finds no named
  // exports in it, so `export *` re-exported nothing, and a project's
  // `import { PopupButton }` failed to link in the isolate -- every page 503.
  "node_modules/umd-dep/package.json": JSON.stringify({
    name: "umd-dep",
    version: "5.6.0",
    main: "./build/index.js",
  }),
  "node_modules/umd-dep/build/index.js":
    '!function(e,t){"object"==typeof exports&&"object"==typeof module?' +
    'module.exports=t():"function"==typeof define&&define.amd?define([],t):' +
    '"object"==typeof exports?exports["umd-dep"]=t():e["umd-dep"]=t()}' +
    '(this,function(){return{PopupButton:function(){return"the-popup"},' +
    'Widget:function(){return"the-widget"},"not-an-identifier":1}});\n',
  // The same, with the mark webpack's `__webpack_require__.r` puts on what
  // its factory returns: `__esModule` and a `Module` tag, neither enumerable.
  // That is the shape `@typeform/embed-react` really ships, and the default
  // is then not `module.exports`.
  "node_modules/webpack-dep/package.json": JSON.stringify({
    name: "webpack-dep",
    version: "5.6.0",
    main: "./build/index.js",
  }),
  "node_modules/webpack-dep/build/index.js":
    '!function(e,t){"object"==typeof exports&&"object"==typeof module?' +
    'module.exports=t():"function"==typeof define&&define.amd?define([],t):' +
    '"object"==typeof exports?exports["webpack-dep"]=t():e["webpack-dep"]=t()}' +
    '(this,function(){var x={PopupButton:function(){return"the-popup"},' +
    'Widget:function(){return"the-widget"}};' +
    'Object.defineProperty(x,Symbol.toStringTag,{value:"Module"});' +
    'Object.defineProperty(x,"__esModule",{value:!0});return x});\n',
  // CommonJS that throws when loaded outside a browser. Its names cannot be
  // learned by loading it, and that must not fail the layer.
  "node_modules/window-dep/package.json": JSON.stringify({
    name: "window-dep",
    version: "1.0.0",
    main: "./index.js",
  }),
  "node_modules/window-dep/index.js":
    "var w = window.innerWidth;\nmodule.exports = { width: function () { return w; } };\n",
  // A webpack UMD bundle that `require`s base-layer modules in its CommonJS
  // branch, the shape `@typeform/embed-react` really ships:
  // `module.exports = t(require("react"))`. React is CommonJS in the base
  // layer (a default that is module.exports), the router an ES module (no
  // default). It reads React both directly and through webpack's interop,
  // which unwraps `default` under `__esModule`.
  "node_modules/requiring-umd-dep/package.json": JSON.stringify({
    name: "requiring-umd-dep",
    version: "5.9.0",
    main: "./build/index.js",
  }),
  "node_modules/requiring-umd-dep/build/index.js":
    '!function(e,t){"object"==typeof exports&&"object"==typeof module?' +
    'module.exports=t(require("react"),require("@tanstack/react-router")):' +
    '"function"==typeof define&&define.amd?define(["react","@tanstack/react-router"],t):' +
    '"object"==typeof exports?exports["requiring-umd-dep"]=t(require("react"),require("@tanstack/react-router")):' +
    'e["requiring-umd-dep"]=t(e.react,e.router)}' +
    "(this,function(r,router){var R=r&&r.__esModule?r.default:r;" +
    "return{viaInterop:function(){return R.useState()}," +
    "direct:function(){return r.useState()}," +
    "route:function(){return router.useRouter()}}});\n",
  // The project's own copies, which the layer never bundles (the base layer's
  // are used) but which Node loads when it is asked for the UMD's names.
  "node_modules/react/package.json": JSON.stringify({
    name: "react",
    version: "19.0.0",
    main: "./index.js",
  }),
  "node_modules/react/index.js":
    'module.exports = { useState: function () { return "the-project-react"; } };\n',
  "node_modules/@tanstack/react-router/package.json": JSON.stringify({
    name: "@tanstack/react-router",
    version: "1.0.0",
    main: "./index.js",
  }),
  "node_modules/@tanstack/react-router/index.js":
    'module.exports = { useRouter: function () { return "the-project-router"; } };\n',
  // ESM with a default export and nothing else: nothing to add.
  "node_modules/default-only/package.json": pkg(
    "default-only",
    "1.0.0",
    "./index.js",
  ),
  "node_modules/default-only/index.js":
    "export default function defaultOnly() { return 'the-default'; }\n",
  "node_modules/emitter-dep/index.js":
    'import { EventEmitter } from "events";\n' +
    "export const emitter = () => new EventEmitter();\n",
};

async function layer(deps: Array<string>, facts: Facts): Promise<Outcome> {
  const root = await mkdtemp(join(tmpdir(), "vendor-layer-facts-"));
  try {
    for (const [path, text] of Object.entries(PROJECT)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
    const built = await buildVendorLayer(root, deps, {}, remote(facts));
    return {
      built: true,
      modules: built?.modules ?? {},
      skipped: built?.skipped ?? [],
    };
  } catch (error) {
    return {
      built: false,
      pinSkew: error instanceof PinSkewError ? error.skew : null,
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function serverOnly(deps: Array<string>): Promise<ServerOnlyOutcome> {
  const root = await mkdtemp(join(tmpdir(), "vendor-layer-server-only-"));
  try {
    for (const [path, text] of Object.entries(PROJECT)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
    const built = await buildVendorLayer(root, deps, {}, remote({}));
    return {
      modules: built?.modules ?? {},
      skipped: built?.skipped ?? [],
      workerOnly: built?.workerOnly ?? [],
      workerOnlyReasons: built?.workerOnlyReasons ?? {},
      browserCode: Object.values(built?.browser ?? {}).join("\n"),
      workerCode: Object.values(built?.worker ?? {}).join("\n"),
      browserFiles: Object.keys(built?.browser ?? {}).sort(),
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

/**
 * What each entry chunk of a layer EXPORTS once linked, per target, and what
 * calling the umd fixture's named imports answers: the built chunks written
 * out and imported, so this is the module linker's answer and not a reading
 * of the text.
 */
export type CommonJsOutcome = Record<
  "worker" | "browser",
  {
    names: Record<string, Array<string>>;
    /** Per UMD fixture: what its named imports answer when called. */
    calls: Record<string, { popup: unknown; widget: unknown }>;
    /** The plain UMD's default: still the whole of `module.exports`. */
    defaultPopup: unknown;
    /**
     * What the UMD that `require`s base-layer modules answers, linked
     * against stand-in base chunks: React read directly and through
     * webpack's interop, and the router.
     */
    requires: { viaInterop: unknown; direct: unknown; route: unknown };
  }
> & { skipped: Array<{ specifier: string; reason: string }> };

async function commonJs(deps: Array<string>): Promise<CommonJsOutcome> {
  const root = await mkdtemp(join(tmpdir(), "vendor-layer-cjs-"));
  try {
    for (const [path, text] of Object.entries(PROJECT)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
    const built = await buildVendorLayer(root, deps, {}, remote({}));
    if (!built) throw new Error("no layer");
    const outcome = { skipped: built.skipped } as CommonJsOutcome;
    for (const target of ["worker", "browser"] as const) {
      const out = join(root, "linked", target);
      for (const [key, code] of Object.entries(built[target])) {
        // Written as .mjs, so Node links them as the ES modules they are.
        const file = join(out, key.replace(/\.js$/, ".mjs"));
        await mkdir(dirname(file), { recursive: true });
        await writeFile(
          file,
          code
            .replace(/(\.\/[\w.-]+)\.js(["'])/g, "$1.mjs$2")
            // The browser's base chunks are URLs on the site, which here are
            // the stand-ins below.
            .replace(/(["'])\/_vendor\//g, "$1./_vendor/"),
        );
      }
      // Stand-ins for the base layer, shaped as the platform's base build
      // makes them: a CommonJS package's names plus a default that is its
      // module.exports, and an ES module's names alone.
      const baseDir = join(out, target === "worker" ? "vendor" : "_vendor");
      await mkdir(baseDir, { recursive: true });
      await writeFile(
        join(baseDir, "package.json"),
        JSON.stringify({ type: "module" }),
      );
      await writeFile(
        join(baseDir, "react.js"),
        'const React = { useState: () => "the-base-react" };\n' +
          "export default React;\n" +
          "export const useState = React.useState;\n",
      );
      await writeFile(
        join(baseDir, "tanstack-react-router.js"),
        'export const useRouter = () => "the-base-router";\n',
      );
      const dir = target === "worker" ? join(out, "pvendor") : out;
      const names: Record<string, Array<string>> = {};
      const load = async (specifier: string) =>
        (await import(
          pathToFileURL(join(dir, `${built.modules[specifier]}.mjs`)).href
        )) as Record<string, unknown>;
      for (const specifier of Object.keys(built.modules)) {
        if (specifier === "window-dep") {
          // Throws when evaluated here, which is the point of it: only its
          // exports are asked about, without running it.
          continue;
        }
        // Read with a lexer rather than off `import()`: the names are what
        // the isolate links against, and tsx, which runs this probe, unwraps
        // the namespace of a module whose default is marked `__esModule`.
        await initLexer;
        const [, exported] = lexModule(
          built[target][
            `${target === "worker" ? "pvendor/" : ""}${built.modules[specifier]}.js`
          ]!,
        );
        names[specifier] = exported.map((entry) => entry.n).sort();
      }
      const call = (value: unknown) =>
        typeof value === "function" ? (value as () => unknown)() : value;
      const calls: Record<string, { popup: unknown; widget: unknown }> = {};
      for (const specifier of ["umd-dep", "webpack-dep"]) {
        const umd = await load(specifier);
        calls[specifier] = {
          popup: call(umd.PopupButton),
          widget: call(umd.Widget),
        };
      }
      const umd = await load("umd-dep");
      const requiring = await load("requiring-umd-dep");
      outcome[target] = {
        names,
        calls,
        defaultPopup: call(
          (umd.default as Record<string, unknown> | undefined)?.PopupButton,
        ),
        requires: {
          viaInterop: call(requiring.viaInterop),
          direct: call(requiring.direct),
          route: call(requiring.route),
        },
      };
    }
    return outcome;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const skewed = { pins: { "@tanstack/start-server-core": "1.169.39" } };
const agreeing = { pins: { "@tanstack/start-server-core": "1.169.37" } };
const exportsOf = (names: Array<string>) => {
  const chunks = { "tanstack-react-router": names };
  return { worker: chunks, browser: chunks };
};

async function main() {
  const result = {
    skewed: await layer(["dep-a"], skewed),
    skewedBesideABrokenDependency: await layer(["broken", "dep-a"], skewed),
    agreeing: await layer(["dep-a"], agreeing),
    noPins: await layer(["dep-a"], {}),
    missingExport: await layer(["dep-a"], {
      exports: exportsOf(["createRouter"]),
    }),
    presentExport: await layer(["dep-a"], {
      exports: exportsOf(["useRouter"]),
    }),
    chunkNotListed: await layer(["dep-a"], {
      exports: { worker: {}, browser: {} },
    }),
    serverOnly: await serverOnly([
      "native-dep",
      "server-dep",
      "lazy-dep",
      "emitter-dep",
    ]),
    serverOnlyBesideABrokenDependency: await serverOnly([
      "broken",
      "server-dep",
    ]),
    serverEntry: await serverOnly([
      "@valbuild/tanstack",
      "@valbuild/tanstack/demo",
    ]),
    serverEntryBesideABrokenDependency: await serverOnly([
      "broken",
      "@valbuild/tanstack",
      "@valbuild/tanstack/demo",
    ]),
    unbuildableServerEntry: await serverOnly([
      "@valbuild/tanstack",
      "@valbuild/tanstack/server",
    ]),
    commonJs: await commonJs([
      "requiring-umd-dep",
      "umd-dep",
      "webpack-dep",
      "window-dep",
      "default-only",
    ]),
  };
  console.log(JSON.stringify(result));
}

void main();
