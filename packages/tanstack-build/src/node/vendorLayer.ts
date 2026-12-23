// A project's own vendor layer, built from its package.json.
//
// The base layer -- react, react-dom, the router, react-start -- has to stay
// global, because the natively-built shell imports it as `./vendor/react.js`
// and a single React instance in the isolate depends on the shell and the
// user's bundle naming the same module. Everything a project additionally
// declares is built here instead, once per project, *with the base layer as
// externals*: the same trick the architecture already uses, one level down.
//
// This is what makes "no new dependencies at publish time" a CI-time step a
// developer owns rather than a platform limitation. The layer changes when
// package.json does, which is rarely; publishing code against an existing layer
// stays a browser build and two KV writes.
//
// The risk this has to keep closing is not the plumbing. It is a project layer
// quietly bundling its own React instead of resolving into the base chunks --
// waste for a stateless helper, and for React the exact failure the whole
// architecture exists to prevent. It surfaces as broken hooks at runtime, not
// as a build error. `spike/vendorlayers` proves identity holds, against a
// deliberately duplicated negative control; the import audit below is the
// cheap check that runs every time.
import {
  build,
  type OutputAsset,
  type OutputChunk,
  type Plugin,
} from "rolldown";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, resolve } from "node:path";
import type { BuildAssets, BuildTarget } from "../contract";
import { nodeShims } from "./nodeShims";
import {
  assetsRev,
  studioAssetsOf,
  studioServedByPlatform,
  type StudioFound,
} from "./studioAssets";
import { ASSET_BASE } from "../assets";
import { parseAstAsync } from "rolldown/parseAst";
import {
  ImportType,
  init as initLexer,
  parse as lexModule,
} from "es-module-lexer";

/**
 * Packages the base layer already provides.
 *
 * A project declares these and must -- `packages/verify` fails a project that
 * does not -- but they are supplied by the platform, so building them into a
 * project layer would be the duplication described above.
 */
export const BASE_PROVIDED = new Set([
  "react",
  "react-dom",
  "@tanstack/react-router",
  "@tanstack/react-start",
]);

/**
 * Chunk filename for a package.
 *
 * `@scope/name` becomes `scope__name`: a flat, filesystem-safe name, since
 * these are module-map keys and URL segments. A package literally named
 * `scope__name` would collide with a scoped one; that is unlikely enough to
 * take, and it would be caught here as a duplicate rather than silently.
 */
export const chunkNameFor = (specifier: string) =>
  specifier
    .replace(/^@/, "")
    .replace(/\//g, "__")
    .replace(/[^\w.-]/g, "-");

/**
 * Stub source for one project dependency.
 *
 * The *base* vendor build asks Node what a package exports and writes explicit
 * re-exports, because `export *` from an external CommonJS module yields no
 * static named exports. That reasoning does not carry here, and copying it is
 * actively wrong:
 *
 *   - These packages are bundled, not externalised, so rolldown resolves their
 *     named exports statically.
 *   - Node's `import()` resolves under Node's conditions; the bundle resolves
 *     under workerd's or the browser's. For a package with no `exports` map
 *     those are different files with different shapes -- `react-error-boundary`
 *     is exactly this, and the introspected stub fails with "Missing export".
 *
 * So the bundler does the resolving. The default export is derived at runtime
 * rather than probed, which keeps `import x from 'pkg'` working for CommonJS
 * packages; a package with genuinely no default hands back its namespace, which
 * is laxer than Vite but cannot fail the build.
 */
const stubSource = (specifier: string, commonJsNames: Array<string> = []) =>
  `import * as __ns from ${JSON.stringify(specifier)}\n` +
  `export * from ${JSON.stringify(specifier)}\n` +
  `const __default = __ns.default ?? __ns\n` +
  `export default __default\n` +
  commonJsReExports(commonJsNames);

/**
 * Named exports for a CommonJS package whose names the bundler cannot see.
 *
 * `export *` from CommonJS re-exports what rolldown can find statically:
 * `exports.x =`, `module.exports = { x }` and the shapes transpilers emit. A
 * webpack UMD bundle has none of those -- its exports are whatever a factory
 * returns -- so the stub re-exported nothing, and a project's
 * `import { PopupButton } from '@typeform/embed-react'` failed to LINK when the
 * isolate started: "does not provide an export named 'PopupButton'", and every
 * page of blankno-v4's Full update answered 503 (2026-12-08). Vite gets this
 * right by rewriting the importer; this layer is linked by name, so the names
 * have to be in the chunk.
 *
 * Read off the bundler's namespace object for the module, which copies every
 * own property of `module.exports` onto itself -- with or without the
 * `__esModule` mark webpack sets (its `__webpack_require__.r`), where the
 * DEFAULT is then not `module.exports` and a name read off it would be the
 * wrong value. That is what Node and Vite hand a named import of CommonJS.
 * Aliased through locals so a name that is a reserved word (`class`,
 * `delete`) is still exportable.
 */
const commonJsReExports = (names: Array<string>) =>
  names.length === 0
    ? ""
    : `const { ${names.map((name, i) => `${JSON.stringify(name)}: __cjs${i}`).join(", ")} } = __ns\n` +
      `export { ${names.map((name, i) => `__cjs${i} as ${name}`).join(", ")} }\n`;

/** What a named import of a CommonJS module can ask for, as an export name. */
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Asks Node what a CommonJS file's `module.exports` holds, without loading it
 * into this process.
 *
 * The only way to know a UMD bundle's names is to run its factory, and a
 * package's top level can do anything: so a child process, a minimal
 * environment, a deadline, and nothing it does reaches the build. It runs
 * where the rest of the layer build does -- on Val's builder that is the
 * layer sandbox, which already runs the project's own Vite plugin and
 * framework (adept.md, "In a sandbox").
 *
 * Null when it cannot be loaded here -- a browser bundle that reads `window`
 * at its top level -- which leaves the stub as it was: no worse than before,
 * and never a failed layer. An ES module answers its own export names, which
 * rolldown already reads, so asking about one changes nothing.
 */
const COMMONJS_NAMES_SCRIPT = `
const file = process.argv[1];
let names = null;
try {
  const exported = require(file);
  if (
    exported !== null &&
    (typeof exported === "object" || typeof exported === "function")
  ) {
    names = Object.keys(exported);
  }
} catch {}
// Exit once the answer is written: a package can leave a timer running, and
// a pipe is not written synchronously everywhere (Windows).
process.stdout.write(JSON.stringify(names), () => process.exit(0));
`;

function commonJsNamesOf(file: string): Promise<Array<string> | null> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      ["-e", COMMONJS_NAMES_SCRIPT, file],
      {
        cwd: dirname(file),
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        // Nothing of the builder's: no secrets, no NODE_OPTIONS.
        env: { NODE_ENV: "production", PATH: process.env.PATH ?? "" },
      },
      (error, stdout) => {
        if (error) return done(null);
        try {
          const parsed: unknown = JSON.parse(stdout);
          if (!Array.isArray(parsed)) return done(null);
          done(
            parsed.filter(
              (name): name is string =>
                typeof name === "string" &&
                IDENTIFIER.test(name) &&
                name !== "default" &&
                name !== "__esModule",
            ),
          );
        } catch {
          done(null);
        }
      },
    );
  });
}

/**
 * Records the file each entry stub's specifier resolves to, under the
 * target's own conditions.
 *
 * First in the plugin list and resolving with `skipSelf`, so what it records
 * is what every other plugin together decided -- the file rolldown bundles,
 * which for a package with a `browser` field is not the file Node would pick.
 */
function recordEntryResolutions(
  stubFiles: ReadonlySet<string>,
  resolved: Map<string, string>,
): Plugin {
  return {
    name: "platform:entry-resolutions",
    async resolveId(source, importer, extraOptions) {
      if (!importer || !stubFiles.has(importer)) return null;
      const result = await this.resolve(source, importer, {
        ...extraOptions,
        skipSelf: true,
      });
      if (result && !result.external && !result.id.startsWith("\0")) {
        resolved.set(importer, result.id);
      }
      return result;
    },
  };
}

/**
 * Where each target's chunks address the base layer from.
 *
 * Module-map specifiers resolve against the *importing* module, so a project
 * chunk at `pvendor/zod.js` importing `./vendor/react.js` would look for
 * `pvendor/vendor/react.js` and fail at isolate startup. Hence `../vendor/`.
 * The browser has no such problem because its paths are absolute URLs.
 */
interface Target {
  name: "worker" | "browser";
  platform: "neutral" | "browser";
  conditions: Array<string>;
  mainFields?: Array<string>;
  /** Where THIS target's chunks address the base layer from. */
  baseFrom: string;
}

/**
 * The platform a layer is built against, as facts rather than as imports.
 *
 * This module used to read `@valbuild/vendor/externals` and
 * `@valbuild/vendor/resolve` directly, which is what kept it in the same
 * repository as the vendor package -- the same knot `BuildTarget` untied for
 * the browser builder, one level down. The facts have not changed and they are
 * still the platform's; they now ARRIVE.
 *
 * The three are separate because they answer at different times.
 * {@link base} crosses a wire, so it is data. The other two cannot: one
 * resolves against a node_modules that only the platform's own checkout has,
 * and the other is a directory in it. A host that has neither passes
 * `() => null` and `null`, and says so by doing it.
 */
export interface VendorPlatform {
  /** `BuildTarget.base`: the specifier map and the paths that read it. */
  base: BuildTarget["base"];
  /**
   * Where the PLATFORM's own copy of `specifier` is, as opposed to a project's.
   *
   * Null is the ordinary answer and not a failure: a project depends on plenty
   * the platform has never heard of, and those layer from the project's own
   * node_modules. What it is FOR is the `@tanstack/*` set, which has to agree
   * with the base layer version for version -- see `pinPlatformTanstack`.
   */
  resolvePlatformModule: (specifier: string) => string | null;
  /**
   * Where the built base layer's chunks are, or null when this checkout has
   * not built them.
   *
   * Only the export audit reads it, and only to check a named import against
   * the chunk it will link to. Null means the audit reads what the platform
   * said instead (`base.exports`), and skips a chunk the platform said nothing
   * about, which is the honest answer rather than a refusal -- see
   * `baseChunkExports`.
   */
  baseLayerDir: string | null;
}

/** A pinned package, bundled into the layer at a version the base set is not. */
export interface PinSkew {
  name: string;
  /** What the base set was built from: `BuildTarget.base.pins`. */
  pinned: string;
  /** What the project's own install resolved, and the layer would carry. */
  found: string;
}

/**
 * A layer that would carry a pinned package at another version.
 *
 * Its own class because it is the one failure `buildVendorLayer` must NOT
 * absorb. Every other build error drops the dependency that caused it and
 * carries on (see `skipped`), which is right for a Vite plugin nobody imports
 * and wrong here: dropping `@valbuild/tanstack` because its TanStack disagrees
 * with the platform's turns "your lockfile is out of step" into "this import
 * is not available", which names the wrong thing to fix.
 */
export class PinSkewError extends Error {
  readonly skew: Array<PinSkew>;
  constructor(skew: Array<PinSkew>, baseRev: string) {
    // One entry per pinned package: a package bundled at two versions is two
    // skews, and the same pin twice.
    const pinned = [...new Map(skew.map((s) => [s.name, s.pinned])).entries()];
    super(
      `The project's install resolves ${skew
        .map((s) => `${s.name} ${s.found}`)
        .join(", ")}, but the base layer it builds against (${baseRev}) is ` +
        `built from ${pinned.map(([name, version]) => `${name} ${version}`).join(", ")}. ` +
        `These are shipped in lockstep with the base layer, and a copy at ` +
        `another version links against the base layer's at runtime -- which ` +
        `fails only when something first imports it, as "does not provide an ` +
        `export named ...". Pin ${skew.length === 1 ? "it" : "them"} to the ` +
        `base layer's version (in package.json, or with pnpm.overrides for a ` +
        `transitive dependency) and reinstall.`,
    );
    this.name = "PinSkewError";
    this.skew = skew;
  }
}

/**
 * The package a bundled module belongs to: the nearest package.json above it
 * that has both a name and a version.
 *
 * Both, because packages ship nested package.json files that only set
 * `"type"` -- `dist/esm/package.json` -- and the version is the point.
 * Memoised per directory: a layer bundles thousands of modules from a few
 * dozen packages.
 */
async function owningPackage(
  id: string,
  cache: Map<string, { name: string; version: string } | null>,
): Promise<{ name: string; version: string } | null> {
  const visited: Array<string> = [];
  let dir = dirname(id);
  let found: { name: string; version: string } | null = null;
  for (;;) {
    const cached = cache.get(dir);
    if (cached !== undefined) {
      found = cached;
      break;
    }
    visited.push(dir);
    const manifest = await readFile(join(dir, "package.json"), "utf8")
      .then((text): unknown => JSON.parse(text))
      .catch(() => null);
    if (
      typeof manifest === "object" &&
      manifest !== null &&
      "name" in manifest &&
      "version" in manifest &&
      typeof manifest.name === "string" &&
      typeof manifest.version === "string"
    ) {
      found = { name: manifest.name, version: manifest.version };
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (const each of visited) cache.set(each, found);
  return found;
}

/**
 * Every pinned package the layer bundled at a version other than the pin.
 *
 * Read off the modules rolldown actually put in the chunks, rather than off
 * the lockfile or the manifest: those say what a project ASKED for, and only
 * the bundle says which copy a specifier resolved to from wherever it was
 * imported -- `start-server-core` is never a project's direct dependency, and
 * it is the package that caused the incident this exists for.
 */
async function pinSkewOf(
  moduleIds: Iterable<string>,
  pins: Record<string, string>,
  cache: Map<string, { name: string; version: string } | null>,
): Promise<Array<PinSkew>> {
  const found = new Map<string, Set<string>>();
  for (const id of moduleIds) {
    // `\0`-prefixed virtual modules and the shims have no package.
    if (!isAbsolute(id)) continue;
    const owner = await owningPackage(id, cache);
    if (!owner) continue;
    const pinned = pins[owner.name];
    if (pinned === undefined || owner.version === pinned) continue;
    const versions = found.get(owner.name) ?? new Set<string>();
    versions.add(owner.version);
    found.set(owner.name, versions);
  }
  return [...found.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([name, versions]) =>
      [...versions].sort().map((version) => ({
        name,
        pinned: pins[name]!,
        found: version,
      })),
    );
}

/**
 * Where each target's chunks address the base layer from.
 *
 * Module-map specifiers resolve against the *importing* module, so a project
 * chunk at `pvendor/zod.js` importing `./vendor/react.js` would look for
 * `pvendor/vendor/react.js` and fail at isolate startup. Hence `../vendor/`,
 * which the platform names as `paths.baseFromProject`. The browser has no such
 * problem because its paths are absolute URLs, so its prefix is a literal
 * here: it is a URL this package mints, not a path the platform owns.
 */
const targetsFor = (platform: VendorPlatform): Array<Target> => [
  {
    name: "worker",
    platform: "neutral",
    conditions: ["workerd", "worker", "import", "module", "default"],
    // The 'neutral' platform configures no main fields, so a package with no
    // `exports` map resolves to nothing and is silently left EXTERNAL -- a bare
    // specifier with no module-map entry, so the cold isolate refuses to boot.
    // The tell is a suspiciously tiny chunk re-exporting its own package name.
    mainFields: ["module", "main"],
    baseFrom: platform.base.paths.baseFromProject,
  },
  {
    name: "browser",
    platform: "browser",
    conditions: ["browser", "import", "module", "default"],
    baseFrom: "/_vendor/",
  },
];

export interface VendorLayer {
  rev: string;
  /**
   * Stylesheets a dependency ships, keyed by the specifier that imports them.
   *
   * `import 'react-day-picker/style.css'` is a bare specifier pointing at a
   * file in node_modules, and the browser build has no node_modules. Resolved
   * and read here, where there is one, and carried across with the layer --
   * the same trade as the code, and for the same reason.
   */
  css: Record<string, string>;
  /**
   * Specifiers built for the worker but not the browser.
   *
   * A server-only dependency is not a failure. `@valbuild/tanstack/server`
   * cannot build for a browser -- it reaches Node's `path` through Val's
   * server -- and has no business in a client bundle either.
   * Dropping it entirely would mean such a package can never be layered, so it
   * is layered for the side that can use it, and the builder rejects a client
   * import of it by name.
   */
  workerOnly: Array<string>;
  /**
   * Why each `workerOnly` specifier failed its browser build.
   *
   * Reporting only, and deliberately not part of what a publish sends: the
   * builder needs to know a dependency is server-only, not why. But without
   * this the diagnosis stopped at "it could not be built for the browser",
   * which does not tell you whether to move the import or fix the package.
   */
  workerOnlyReasons: Record<string, string>;
  /**
   * Specifiers that could not be built, with the reason.
   *
   * Dropped rather than fatal, because a manifest lists things the app never
   * imports -- build plugins especially. `@tailwindcss/vite` is in the starter
   * template's `dependencies` and pulls a native `.node` binary; failing the
   * whole publish over a Vite plugin the isolate will never load would be
   * wrong. Anything the app *does* import still fails, at the verify gate,
   * naming the specifier.
   */
  skipped: Array<{ specifier: string; reason: string }>;
  /** Specifier -> chunk name, which is what the builder resolves imports with. */
  modules: Record<string, string>;
  /** Module-map entries for the isolate, keyed `pvendor/<file>`. */
  worker: Record<string, string>;
  /** Browser chunks, served under `/_pvendor/<rev>/`. */
  browser: Record<string, string>;
  /**
   * Files the platform serves for this layer, by request path: the Studio,
   * where the platform serves build assets (`base.buildAssets`) and the
   * project's `@valbuild/ui` ships its files (see `studioAssets.ts`). Absent
   * otherwise.
   */
  assets?: BuildAssets;
  /**
   * The bytes {@link assets} names, base64, by sha256: for the publisher to
   * upload, and never stored with the layer. The platform keeps each file
   * once, by its hash, so a publisher asks which it is missing and sends
   * only those.
   */
  assetBytes?: Record<string, string>;
}

/** Digest of the dependency stylesheets, for the layer revision. */
const cssRev = (css: Record<string, string>) => {
  const entries = Object.entries(css).sort();
  if (entries.length === 0) return "";
  const digest = createHash("sha256");
  for (const [specifier, text] of entries) {
    digest.update(specifier);
    digest.update(text);
  }
  return digest.digest("hex").slice(0, 8);
};

/** Rolldown's errors run to dozens of lines of code frame; the first is enough. */
const firstLine = (message: string) =>
  message
    .split("\n")
    // An ANSI escape IS a control character; stripping them is the point.
    // eslint-disable-next-line no-control-regex
    .map((line) => line.replace(/\u001b\[[0-9;]*m/g, "").trim())
    .filter((line) => line && !/^[╭│╰─]/.test(line))
    .slice(0, 2)
    .join(" ")
    .slice(0, 220);

/**
 * Builds the given entries for each target, audits what came out, and digests
 * it.
 *
 * Each target can take two passes. The first finds the entries that cannot be
 * bundled for it (see `stubUnbundlable`); when there are any, the second
 * builds the rest, and those are reported -- in `unusable` when they cannot be
 * layered at all, in `serverOnly` when only the browser cannot have them --
 * rather than failing the build. Either way each target ends with exactly one
 * build that is audited and shipped.
 */
async function buildTargets(
  names: Array<string> | { worker: Array<string>; browser: Array<string> },
  input: Record<string, string>,
  /** Entry -> the specifier its stub imports, to write the stub again. */
  specifiers: Record<string, string>,
  outRoot: string,
  quiet: boolean,
  platform: VendorPlatform,
) {
  const out: {
    worker: Record<string, string>;
    browser: Record<string, string>;
  } = {
    worker: {},
    browser: {},
  };
  const digest = createHash("sha256");
  /** The Studio the worker build replaced, if it replaced one. */
  const studio: StudioFound = { root: null };
  /** Directory -> the package it belongs to, for the pin check. */
  const packages = new Map<string, { name: string; version: string } | null>();
  /** Entry -> why it cannot be built for a browser. */
  const serverOnly: Record<string, string> = {};
  /** Entry -> why it cannot be built at all. */
  const unusable: Record<string, string> = {};

  /**
   * Entry -> the names its CommonJS `module.exports` has, where the bundler
   * found none (see `commonJsReExports`). Kept across targets: the worker goes
   * first, and a browser build whose file cannot be loaded in Node -- it reads
   * `window` -- takes the worker's names for the same package.
   */
  const commonJsNames: Record<string, Array<string>> = {};
  const stubFiles = new Set(Object.values(input));

  for (const target of targetsFor(platform)) {
    let forTarget = (Array.isArray(names) ? names : names[target.name]).filter(
      // The worker goes first: what it cannot bundle, neither side has.
      (name) => !(name in unusable),
    );
    const dir = join(outRoot, target.name);
    /** This target's entries, which a CommonJS rebuild points at new stubs. */
    const targetInput: Record<string, string> = { ...input };
    /** Stub file -> the file its specifier resolved to, for this target. */
    const resolved = new Map<string, string>();
    /** Whether the CommonJS pass has run: it runs once, on the final build. */
    let commonJsChecked = false;
    /**
     * The builtins the first pass stubbed, each with the module that asked for
     * it. Null on the second pass, which stubs nothing.
     */
    let stubs: Map<string, string> | null = new Map();
    for (;;) {
      // Nothing for this side: a dependency can be server-only, and building an
      // empty bundle is both pointless and an error. Cleared all the same, so a
      // first browser pass leaves none of its stubbed chunks behind.
      if (forTarget.length === 0) {
        await rm(dir, { recursive: true, force: true });
        break;
      }
      /*
       * Cleared first, because this function EMITS WHATEVER IT FINDS HERE.
       *
       * `buildVendorLayer` calls it twice against the same directory: once with
       * every dependency, and again with the survivors when that fails and the
       * per-dependency probe has worked out which to drop. rolldown writes
       * before the import audit runs, so a first pass that fails IN THE AUDIT
       * has already left chunks on disk -- including the chunk for the
       * dependency about to be dropped.
       *
       * Left in place, the `readdir` below picks that chunk up again, so the
       * retry re-audits the very thing it exists to exclude and fails the same
       * way; and where the first pass failed for some other reason, the dropped
       * dependency's code is shipped and folded into `rev`. rolldown has no
       * `emptyOutDir`, so nothing else clears it.
       */
      await rm(dir, { recursive: true, force: true });
      // Before the build rather than inside the plugin list: the factory asks
      // Node what each builtin exports, which is async, and a plugin's own hooks
      // have to stay synchronous.
      const shims = await nodeShims(target.name === "worker");
      resolved.clear();
      const result = await build({
        input: Object.fromEntries(
          forTarget.map((name) => [name, targetInput[name]!]),
        ),
        platform: target.platform,
        plugins: [
          recordEntryResolutions(stubFiles, resolved),
          externaliseBase(target.baseFrom, platform),
          pinPlatformTanstack(platform),
          stubStartEntries(),
          externaliseStartVirtuals(),
          stubServerEntries(target.name === "browser"),
          // Before anything that could resolve `@valbuild/ui/server` itself.
          ...(target.name === "worker" && platform.base.buildAssets
            ? [studioServedByPlatform(studio)]
            : []),
          ...(stubs ? [stubUnbundlable(target.name === "browser", stubs)] : []),
          // Worker only: a browser has no Node builtins to bridge to, and a
          // package reaching for one there is a real error rather than a missing
          // runtime.
          shims,
        ],
        transform: {
          define: {
            "process.env.NODE_ENV": JSON.stringify("production"),
            // CJS scope variables a bundled CommonJS package can reference at
            // module scope. The TypeScript compiler reads `__filename` while
            // deciding what host it is on, and an undefined reference there is a
            // startup crash rather than a failed feature check.
            //
            // `import.meta.url` is the same problem one module system along, and
            // it is worse because it kills the isolate rather than a feature
            // check: prettier's ESM build opens with `createRequire(import.
            // meta.url)` at module scope, and `createRequire(undefined)` throws
            // `The argument 'path' must be a file URL object...`. The isolate
            // then refuses to start and the request 500s, naming node:module and
            // a minified offset rather than the package.
            //
            // A URL rather than a path, because that is what the name promises
            // and what `createRequire` accepts. Nothing resolves against it --
            // there is no filesystem -- but a package that only wants a require
            // for a lazy optional dependency gets to load.
            ...(target.name === "worker"
              ? {
                  __filename: JSON.stringify("/worker.js"),
                  __dirname: JSON.stringify("/"),
                  "import.meta.url": JSON.stringify("file:///worker.js"),
                  /*
                   * There is no disk in here, and Val is the one dependency that
                   * assumes there is.
                   *
                   * It picks its storage mode by inference -- a content service
                   * when it finds an api key, the local filesystem otherwise --
                   * and the third mode, where the HOST hands over the source,
                   * cannot be inferred at all: it is chosen by passing
                   * `sourceFiles`, which only the app's own server file can do.
                   * `wireUp` writes that file, so a project the platform wired is
                   * already in the right mode.
                   *
                   * A project that brings its OWN server file is not, and the
                   * failure was `patch-error /bundle/.val/patches.lock: EPERM` --
                   * the isolate's read-only filesystem, named two layers below
                   * the decision that led there.
                   *
                   * So this says where the code is running and lets Val decide
                   * what that implies, rather than naming a Val mode. Which mode
                   * an isolate with no disk needs is Val's to know; that it IS an
                   * isolate with no disk is the only part the platform can
                   * actually vouch for, and the part that stays true if the modes
                   * are ever renamed or split. Harmless to every other
                   * dependency, and to a Val too old to look.
                   */
                  "process.env.VAL_ENV": JSON.stringify("app"),
                }
              : {}),
          },
        },
        resolve: {
          conditionNames: target.conditions,
          ...("mainFields" in target ? { mainFields: target.mainFields } : {}),
        },
        output: {
          dir,
          format: "esm",
          entryFileNames: "[name].js",
          chunkFileNames: "_p-[hash].js",
          minify: true,
        },
        onLog(level, log, handler) {
          // Quiet during the attribution probes: they are *expected* to fail, and
          // the failures are reported afterwards with the specifier attached.
          if (quiet) return;
          // `__ns.default ?? __ns` warns for every package with no default
          // export, which is the case the fallback exists for -- see stubSource.
          if (log.code === "IMPORT_IS_UNDEFINED") return;
          /*
           * "use client" in a package being bundled for the worker.
           *
           * Every React package that ships the directive warns, once per module,
           * and TanStack's router alone accounts for a dozen. They are expected
           * and they are not actionable: this build has no client boundary to
           * preserve, the shell owns that split, and nothing here reads the
           * directive.
           *
           * Silenced because the noise did real harm. A successful publish ended
           * with twenty of these and the reader took it for a failed one -- the
           * line that says `published <project> @ <hash>` was the last of about
           * two hundred, and everything above it looked like an error.
           */
          if (log.code === "MODULE_LEVEL_DIRECTIVE") return;
          /*
           * NOT silenced: UNRESOLVED_IMPORT. rolldown downgrades it to a warning
           * and externalises the specifier, which is how an unresolvable bare
           * import reaches the isolate and refuses to start. The audit below is
           * what turns it into an error, and the warning is worth seeing.
           */
          handler(level, log);
        },
      });

      if (stubs) {
        const found = stubbedEntries(result.output, stubs);
        const stubbed = result.output.some(
          (item) =>
            item.type === "chunk" &&
            item.moduleIds.some(
              (id) => id.startsWith(BROWSER_BUILTIN) || isNativeBinary(id),
            ),
        );
        stubs = null;
        for (const [name, { native, reason }] of Object.entries(found)) {
          if (native && target.name === "worker") unusable[name] = reason;
          else serverOnly[name] = reason;
        }
        // Nothing reached a stub, so this pass is the build: no second one.
        // When something did -- even only a builtin behind an `import()`,
        // which leaves every entry usable -- the output carries stubs and is
        // built again without them, so what ships is what an unstubbed build
        // makes.
        if (stubbed) {
          forTarget = forTarget.filter((name) => !(name in found));
          continue;
        }
      }

      // CommonJS the bundler could find no names in: built once more, with
      // the names written into the stub. See `commonJsReExports`.
      if (!commonJsChecked) {
        commonJsChecked = true;
        const rewritten = await withCommonJsNames(
          result.output,
          forTarget,
          input,
          resolved,
          commonJsNames,
        );
        if (rewritten.length > 0) {
          for (const name of rewritten) {
            const file = input[name]!.replace(/\.js$/, `.${target.name}.js`);
            await writeFile(
              file,
              stubSource(specifiers[name]!, commonJsNames[name]),
            );
            targetInput[name] = file;
          }
          continue;
        }
      }

      // Before the import audit, which would otherwise report the same skew as
      // a missing export -- true, and one step removed from the cause.
      const pins = platform.base.pins;
      if (pins) {
        const skew = await pinSkewOf(
          result.output.flatMap((item) =>
            item.type === "chunk" ? item.moduleIds : [],
          ),
          pins,
          packages,
        );
        if (skew.length) throw new PinSkewError(skew, platform.base.rev);
      }

      for (const file of (await readdir(dir)).sort()) {
        const code = await readFile(join(dir, file), "utf8");
        // Part of the build, not a step after it. rolldown downgrades an
        // unresolved import to a *warning* and externalises it, so without this
        // a probe passes on a dependency the real build then rejects -- which is
        // how `prettier` (importing `node:module`) got as far as the audit.
        await auditImports(target, file, code, platform);
        // Worker entries are module-map keys and carry the directory; browser
        // entries are served under `/_pvendor/<rev>/` and do not.
        out[target.name][target.name === "worker" ? `pvendor/${file}` : file] =
          code;
        digest.update(`${target.name}/${file}`);
        digest.update(code);
      }
      break;
    }
  }

  return {
    ...out,
    serverOnly,
    unusable,
    studioRoot: studio.root,
    rev: digest.digest("hex").slice(0, 16),
  };
}

/**
 * The entries whose chunk exports nothing but `default` while the file behind
 * them is CommonJS with names: each gets its names in `commonJsNames`, and is
 * returned so its stub can be rewritten.
 *
 * Only `default` is the tell. A chunk with any named export is one rolldown
 * could read. An ES module with only a default gets asked as well, and answers
 * nothing beyond `default`, so its stub stays as it was.
 */
async function withCommonJsNames(
  output: ReadonlyArray<OutputChunk | OutputAsset>,
  entries: ReadonlyArray<string>,
  input: Record<string, string>,
  resolved: ReadonlyMap<string, string>,
  commonJsNames: Record<string, Array<string>>,
): Promise<Array<string>> {
  const rewritten: Array<string> = [];
  for (const item of output) {
    if (item.type !== "chunk" || !item.isEntry) continue;
    if (!entries.includes(item.name)) continue;
    if (item.exports.length !== 1 || item.exports[0] !== "default") continue;
    const file = resolved.get(input[item.name]!);
    const names =
      (file ? await commonJsNamesOf(file) : null) ??
      commonJsNames[item.name] ??
      [];
    if (names.length === 0) continue;
    commonJsNames[item.name] = names;
    rewritten.push(item.name);
  }
  return rewritten;
}

/**
 * The entries of a stubbed build that load a stub, and why.
 *
 * An entry loads what its own chunk holds and what that chunk statically
 * imports, transitively; a stub found there runs, and throws, when the entry is
 * imported. A builtin stub reached only through `import()` does not count: that
 * import rejects into whatever the package does about it, exactly as an
 * unresolvable `import()` would. A native one does, either way, because an
 * unstubbed build cannot load the binary at all -- which is what dropped the
 * dependency before there were stubs.
 */
function stubbedEntries(
  output: Array<OutputChunk | OutputAsset>,
  builtins: Map<string, string>,
): Record<string, { native: boolean; reason: string }> {
  const chunks = new Map<string, OutputChunk>();
  for (const item of output) {
    if (item.type === "chunk") chunks.set(item.fileName, item);
  }
  const reach = (entry: OutputChunk, dynamic: boolean) => {
    const seen = new Set<string>([entry.fileName]);
    const queue = [entry];
    const ids: Array<string> = [];
    for (let chunk = queue.shift(); chunk; chunk = queue.shift()) {
      ids.push(...chunk.moduleIds);
      for (const file of [
        ...chunk.imports,
        ...(dynamic ? chunk.dynamicImports : []),
      ]) {
        const next = chunks.get(file);
        if (next && !seen.has(file)) {
          seen.add(file);
          queue.push(next);
        }
      }
    }
    return ids;
  };
  const found: Record<string, { native: boolean; reason: string }> = {};
  for (const entry of chunks.values()) {
    if (!entry.isEntry) continue;
    const binary = reach(entry, true).filter(isNativeBinary).sort()[0];
    if (binary !== undefined) {
      found[entry.name] = {
        native: true,
        reason: `loads the native binary ${packagePathOf(binary)}, which cannot be bundled`,
      };
      continue;
    }
    const builtin = reach(entry, false)
      .filter((id) => id.startsWith(BROWSER_BUILTIN))
      .map((id) => id.slice(BROWSER_BUILTIN.length))
      .sort()[0];
    if (builtin === undefined) continue;
    const importer = builtins.get(builtin);
    found[entry.name] = {
      native: false,
      reason:
        `reaches Node's '${builtin}'` +
        (importer ? ` (imported by ${importer})` : "") +
        `, which a browser does not have`,
    };
  }
  return found;
}

/**
 * Start's per-project `imports` subpaths, stubbed for the project layer.
 *
 * `@tanstack/start-server-core` dynamically imports the app's router and server
 * entry through these, and Start's Vite plugin fills them in per project. It is
 * not in the base layer -- the shell needs its own copy, with those resolved
 * for real -- so a project dependency that merely *reaches* start-server-core
 * has nothing to resolve them to and cannot be built at all.
 *
 * Stubbed here rather than left unresolved, because the dependency almost
 * certainly wants a request helper or the storage context, not a second Start
 * handler. If one really does create a handler, this throws with a message
 * saying so instead of failing the layer build with a bare specifier.
 */
const START_ENTRY_STUB = `
export function getRouter() {
  throw new Error(
    'A project dependency tried to create a TanStack Start handler. The platform ' +
      'shell is the handler here, so a dependency cannot create a second one.',
  )
}
export default { getRouter }
`;

const PER_PROJECT_ENTRIES = ["#tanstack-router-entry", "#tanstack-start-entry"];

/**
 * TanStack Start's virtual modules, left external ON PURPOSE.
 *
 * `@tanstack/start-server-core` reads the start manifest with
 * `await import("tanstack-start-manifest:v")`, a module Start's Vite plugin
 * makes for the app's own build. There is nothing to resolve it to here, and
 * nothing here should: a dependency that reaches start-server-core wants a
 * request helper, not the manifest, and the shell -- the one handler there
 * is -- has its own. So external is the right answer, and rolldown would
 * reach it anyway, after printing a full `UNRESOLVED_IMPORT` diagnostic for it
 * on every publish, twice (once per side). A project with nothing wrong then
 * published with warnings that look like something is.
 *
 * Exactly these ids and no pattern: an unresolved import is otherwise worth
 * seeing (see `onLog`), and a `*:v` rule would hide the next one.
 */
export const START_VIRTUAL_MODULES = ["tanstack-start-manifest:v"];

function externaliseStartVirtuals(): Plugin {
  return {
    name: "platform:start-virtuals",
    resolveId(source: string) {
      return START_VIRTUAL_MODULES.includes(source)
        ? { id: source, external: true }
        : null;
    },
  };
}

/**
 * TanStack Start's server entries, for the BROWSER side of a project layer.
 *
 * Reaching these from a browser bundle is never right, and one real package
 * does it by accident. `@valbuild/tanstack`'s root entry -- the one its
 * components come from -- has, inside a server-only helper:
 *
 *     async function isValEnabled() {
 *       try {
 *         const { getCookie } = await import('@tanstack/react-start/server')
 *         ...
 *       } catch { return false }
 *     }
 *
 * At runtime in a browser that is already correct: the import fails, the catch
 * returns false, which is what the function's own documentation says it does
 * anywhere but a server. A bundler cannot know that. It follows the dynamic
 * import, pulls in Start's whole SSR path, lands on `node:stream`, and the
 * import audit rejects the chunk -- so the package is layered for the worker
 * only and every component that imports it fails PLATFORM404.
 *
 * Stubbing restores the runtime truth at build time. The module throws when
 * evaluated, so `await import(...)` rejects into the catch that is already
 * there, and a STATIC import of it -- which no correct browser code has --
 * fails loudly at load rather than silently shipping a server bundle.
 */
const SERVER_ENTRIES = [
  "@tanstack/react-start/server",
  "@tanstack/react-start-server",
  "@tanstack/start-server-core",
];

/**
 * Val's own entry points that are server-only by contract, built for the
 * worker and never for the browser.
 *
 * Without this a dependency goes in the browser half whenever it CAN be built
 * for a browser, whether or not anything there imports it. `@valbuild/tanstack/demo`
 * can: it is the demo's server half, and its 15.5 MB is the built Studio it
 * serves, as strings. A project importing it from its API route got that
 * twice, once in each half, and the browser copy was never loaded -- a third
 * of the demo's layer, built, uploaded and stored for nothing.
 *
 * Only entries whose purpose is the server, named by the package that
 * defines them. A client import of one is still caught, by name: the layer
 * lists it in `workerOnly`, and the app build rejects it (`build.ts`).
 */
export const SERVER_ONLY_ENTRIES: ReadonlyArray<string> = [
  "@valbuild/tanstack/server",
  "@valbuild/tanstack/demo",
];

const SERVER_ONLY_REASON =
  "a server entry point: built for the worker only, by design";

const SERVER_ENTRY_STUB = `
throw new Error(
  'TanStack Start\\'s server entry is not available in the browser. A project ' +
    'dependency reached it from client code; on this platform the shell owns ' +
    'the server side. If this came from a server-only branch guarded by ' +
    'try/catch, this is the failure it expects.',
)
`;

function stubServerEntries(browser: boolean) {
  const prefix = "\0platform:server-entry:";
  return {
    name: "platform:server-entries",
    resolveId(source: string) {
      if (!browser) return null;
      return SERVER_ENTRIES.includes(source) ? prefix + source : null;
    },
    load(id: string) {
      return id.startsWith(prefix) ? SERVER_ENTRY_STUB : null;
    },
  };
}

/**
 * What a first pass stubs, so that it builds: a module that throws, in place
 * of an import that cannot be bundled.
 *
 * - **Node builtins, on the browser side.** A server-only dependency is the
 *   usual case, not the odd one: `@valbuild/tanstack/server` and
 *   `@valbuild/mcp` reach `path` through Val's server, and `sharp` reaches
 *   `node:util`.
 * - **Native binaries (`.node`), on both.** `@tailwindcss/vite` is in every
 *   template's `dependencies` and loads one; nothing can bundle it.
 *
 * Left alone, any one of these failed the layer's single build, and since a
 * failed build does not say which entry pulled the file in, every dependency
 * was then built on its own for both targets to find out: twenty-six builds
 * where two would do, re-bundling Val's server once per entry that shares it,
 * at 3.2 GB.
 *
 * Stubbed, the build succeeds, and its output says which entries load a stub
 * (`stubbedEntries`): those are server-only, or for a binary, not layered at
 * all, each named with the reason. Then the target is built again without
 * them, unstubbed, so what ships is what an unstubbed build of the rest makes.
 *
 * A bare name is only a builtin when nothing resolves it. `events`, `buffer`
 * and `util` are also npm packages that exist to be bundled for a browser, and
 * a project that has one installed gets that package, as it always did. The
 * `node:` scheme is never a package.
 */
const BROWSER_BUILTIN = "\0platform:browser-builtin:";

const isNativeBinary = (id: string) => id.endsWith(".node");

function stubUnbundlable(
  browser: boolean,
  reached: Map<string, string>,
): Plugin {
  return {
    name: "platform:unbundlable",
    async resolveId(source, importer) {
      if (!browser) return null;
      if (!source.startsWith("node:")) {
        if (!isRuntimeBuiltin(source)) return null;
        const installed = await this.resolve(source, importer, {
          skipSelf: true,
        });
        if (installed && !installed.external) return null;
      }
      const by = importer ? packagePathOf(importer) : "";
      const before = reached.get(source);
      // The smallest, so the reason reads the same however resolution was
      // scheduled.
      if (before === undefined || (by && by < before)) reached.set(source, by);
      return BROWSER_BUILTIN + source;
    },
    /*
     * Throws when evaluated, and exports every name the real builtin has.
     * The names are what keep this pass a build: `import { randomUUID } from
     * 'node:crypto'` against a stub with no exports is a MISSING_EXPORT, which
     * fails the build and sent the layer down the per-dependency path anyway.
     * The throw comes LAST: rolldown drops what follows a top-level throw as
     * unreachable, exports included, and the names are missing again.
     */
    async load(id) {
      if (isNativeBinary(id)) {
        return {
          code: `throw new Error(${JSON.stringify(
            `${packagePathOf(id)} is a native binary, which cannot be bundled.`,
          )});`,
          moduleType: "js",
        };
      }
      if (!id.startsWith(BROWSER_BUILTIN)) return null;
      const builtin = id.slice(BROWSER_BUILTIN.length);
      const real: Record<string, unknown> = await import(
        `node:${builtin.replace(/^node:/, "")}`
      ).catch(() => ({}));
      const names = Object.keys(real).filter(
        (key) => key !== "default" && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key),
      );
      return [
        "const none = undefined;",
        `export { ${["none as default", ...names.map((name) => `none as ${name}`)].join(", ")} };`,
        `throw new Error(${JSON.stringify(
          `Node's '${builtin}' is not available in a browser.`,
        )});`,
      ].join("\n");
    },
  };
}

/** `…/node_modules/.pnpm/x/node_modules/@scope/pkg/dist/a.js` -> `@scope/pkg/dist/a.js`. */
const packagePathOf = (id: string) => {
  const at = id.lastIndexOf("node_modules/");
  return at === -1 ? id : id.slice(at + "node_modules/".length);
};

function stubStartEntries() {
  const prefix = "\0platform:start-entry:";
  return {
    name: "platform:start-entries",
    resolveId(source: string) {
      return PER_PROJECT_ENTRIES.includes(source) ? prefix + source : null;
    },
    load(id: string) {
      return id.startsWith(prefix) ? START_ENTRY_STUB : null;
    },
  };
}

/**
 * TanStack is the PLATFORM'S, all of it -- not just the half in the base layer.
 *
 * `externaliseBase` sends the specifiers in VENDOR_MODULES to the base chunks,
 * so a project's own `@tanstack/react-router` is already ignored. What it does
 * not cover is the rest of the family: `@tanstack/start-server-core` is
 * deliberately NOT vendored (it holds `createStartHandler`, which dynamically
 * imports the app's own entry -- see externals.js), so the project layer
 * bundled the PROJECT's copy of it, while that copy's imports of
 * `@tanstack/start-client-core` went to the base layer.
 *
 * TanStack ships those two in lockstep. Splitting the pair across two layers
 * pinned at different versions is a link error, and it is a link error in the
 * worst available place: the module is reached through
 * `await import('@tanstack/react-start/server')`, so nothing loads it until
 * something asks. The isolate starts, every page renders, and the first
 * request that touches a request helper answers
 *
 *     SyntaxError: The requested module '../vendor/tanstack-start-client-core.js'
 *     does not provide an export named 'getSerovalPlugins'
 *
 * from inside a Dynamic Worker, whose console reaches no tail stream. What a
 * user saw was a 500 on signing in and nothing else wrong with the site. The
 * project was two patch versions ahead of the base layer: start-server-core
 * 1.169.37 against start-client-core 1.170.30.
 *
 * So every `@tanstack/*` specifier the platform can resolve is resolved HERE,
 * from `@valbuild/vendor`'s own node_modules, and the project's copy is not
 * consulted. That is the contract PINS.md already states -- "the platform pins
 * these versions, so a project has to use the ones carried here" -- applied
 * rather than hoped for, and it is the same trade already made for react and
 * the router, extended to the packages that have to agree with them.
 *
 * What is NOT pinned falls through to the project, which is the common case
 * and the point: `@tanstack/react-devtools` and `@tanstack/react-router-devtools`
 * are ordinary project dependencies the platform does not carry, and they layer
 * from the project's node_modules exactly as any other dependency does.
 *
 * Ordered AFTER `externaliseBase`, which is what keeps the base set external:
 * rolldown takes the first plugin that answers, and a base specifier resolved
 * to a real file here would be bundled into the project layer instead -- a
 * second React, which is the one failure this whole architecture exists to
 * prevent.
 */
function pinPlatformTanstack(platform: VendorPlatform) {
  // Memoised because rolldown asks for the same specifier once per importer,
  // and resolution walks the filesystem.
  const resolved = new Map<string, string | null>();
  return {
    name: "platform:pin-platform-tanstack",
    resolveId(source: string) {
      if (!source.startsWith("@tanstack/")) return null;
      if (!resolved.has(source))
        resolved.set(source, platform.resolvePlatformModule(source));
      const id = resolved.get(source);
      // Null is the ordinary answer for a package the platform does not carry:
      // fall through, and the project's own copy is layered as usual.
      return id ? { id } : null;
    },
  };
}

/**
 * The resolved-id prefix for a CommonJS `require` of a base-layer specifier.
 * See `externaliseBase`.
 */
const BASE_REQUIRE_PREFIX = "\0platform-base-require:";

/**
 * What a CommonJS `require` of a base chunk is handed: a module that imports
 * the chunk as an ES module, so the require is answered inside the bundle.
 *
 * Every name the chunk exports, and `default` as the chunk's own default where
 * it has one: for a CommonJS package (React) the base build makes that
 * `module.exports`, and for an ES module (the router) there is none, so it is
 * the namespace. rolldown's `require()` of an ES module answers its namespace
 * with `__esModule` set, so `require("react").useState` reads the name and
 * webpack's or Babel's interop, which unwraps `default` under that mark, gets
 * React itself.
 */
const baseRequireSource = (chunk: string) =>
  `import * as __ns from ${JSON.stringify(chunk)}\n` +
  `export * from ${JSON.stringify(chunk)}\n` +
  `export default __ns.default ?? __ns\n`;

/**
 * Externalise every base-layer specifier to its chunk in the base layer.
 *
 * An IMPORT becomes an ESM import of the chunk. A CommonJS `require` cannot:
 * rolldown leaves a require of an external as its `__require`, and the isolate
 * has no `require`, so the chunk loads and the isolate stops before its first
 * page with
 *
 *     Calling `require` for "../vendor/react.js" in an environment that
 *     doesn't expose the `require` function
 *
 * blankno-v4's Full update, 2026-12-17: `@typeform/embed-react` is a webpack
 * UMD bundle whose CommonJS branch is `module.exports = t(require("react"))`.
 * The same in a browser, where `/_vendor/react.js` is the external.
 *
 * So a require is resolved to a bundled module that imports the chunk
 * (`baseRequireSource`), as `nodeShims` does for Node's builtins, and only
 * that module's import of the chunk is external.
 */
function externaliseBase(baseFrom: string, platform: VendorPlatform) {
  const { modules } = platform.base;
  return {
    name: "platform:externalise-base",
    resolveId(
      source: string,
      importer: string | undefined,
      extra?: { kind?: string },
    ) {
      // The bridge's own import of the chunk: external, as any import is.
      if (importer?.startsWith(BASE_REQUIRE_PREFIX)) {
        return { id: source, external: true };
      }
      // One line, and deliberately: `resolveVendor` in the platform's own
      // externals.js says exactly this. The RULE stays with the side that owns
      // the chunks; what crosses the wire is the map it reads.
      const chunk = modules[source];
      if (!chunk) return null;
      const id = `${baseFrom}${chunk}.js`;
      return extra?.kind === "require-call"
        ? `${BASE_REQUIRE_PREFIX}${id}`
        : { id, external: true };
    },
    load(id: string) {
      return id.startsWith(BASE_REQUIRE_PREFIX)
        ? baseRequireSource(id.slice(BASE_REQUIRE_PREFIX.length))
        : null;
    },
  };
}

/**
 * Node builtins the Worker runtime provides.
 *
 * The isolate runs with node compat (implied by its compatibility date), so
 * these resolve at runtime and leaving them external is correct rather than a
 * hole. Without this the audit rejects them, and a dependency that touches
 * streams -- which on the server is most of them -- cannot be layered at all.
 *
 * A list rather than "anything starting with node:", because the point of the
 * audit is to catch specifiers that will *not* resolve. Both spellings: bare
 * `stream` and `node:stream` both occur in real packages, and node compat
 * accepts either.
 *
 * DO NOT EDIT THIS BY HAND FROM MEMORY. It is a claim about someone else's
 * runtime, and it was wrong for months in the expensive direction: it listed
 * twenty names, so `fs`, `os`, `vm`, `module`, `http` and `https` read as
 * unavailable, `@valbuild/tanstack/server` could not be layered, and the answer
 * looked like `--node-shims` -- a whole memory filesystem bundled into every
 * project to supply builtins the isolate already had. Ask the runtime instead:
 *
 *     curl -s localhost:8787/__api/builtins | jq .both
 *
 * That endpoint loads a Dynamic Worker at the loader's compatibility date and
 * imports each name, so its answer is the audit's ground truth. Re-run it when
 * the compatibility date moves.
 *
 * Resolving is not the same as working: workerd's `node:fs` has no disk behind
 * it and its calls fail at runtime. That is the right line for this audit all
 * the same -- it exists to catch an import that breaks the isolate at STARTUP,
 * which a resolvable builtin does not, and a dependency that genuinely needs a
 * filesystem is a problem no import list can catch.
 */
const RUNTIME_BUILTINS = new Set([
  "assert",
  "async_hooks",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "diagnostics_channel",
  "dns",
  "domain",
  "events",
  "fs",
  "fs/promises",
  "http",
  "http2",
  "https",
  "inspector",
  "module",
  "net",
  "os",
  "path",
  "perf_hooks",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "stream/consumers",
  "stream/promises",
  "stream/web",
  "string_decoder",
  "sys",
  "timers",
  "timers/promises",
  "tls",
  "trace_events",
  "tty",
  "url",
  "util",
  "util/types",
  "v8",
  "vm",
  "wasi",
  "worker_threads",
  "zlib",
]);

const isRuntimeBuiltin = (specifier: string) =>
  RUNTIME_BUILTINS.has(specifier.replace(/^node:/, ""));

/**
 * Every import a project chunk emits has to resolve inside the isolate: into
 * the base layer, at a sibling chunk, or at a Node builtin the runtime
 * provides. Anything else is a bare specifier with no module-map entry, and it
 * fails at *startup* rather than at build time -- so it is checked here, where
 * the cause is still in view.
 *
 * Parsed, not matched. This used to scan the emitted text with
 * `/from\s*["']([^"']+)["']/`, which also matches inside string literals -- and
 * TypeScript's diagnostic messages contain
 * `Consider using 'import * as ns from "mod"'`. So bundling the TypeScript
 * compiler was rejected for importing a package called `mod`, which does not
 * exist and which nothing imported. `prettier` was rejected the same way. Both
 * looked exactly like a genuine unresolvable dependency.
 */
interface AuditableImport {
  /** The specifier, exactly as emitted. */
  source: string;
  /**
   * The names taken from it, as the OTHER module has to export them.
   *
   * `import { a as b }` and `export { a as b } from` both want `a`. A default
   * import wants `default`. A namespace import wants nothing in particular, so
   * it contributes no names -- and `export * from` cannot be checked this way
   * either, which is fine: neither can fail to link.
   */
  names: Array<string>;
}

interface ModuleStatement {
  type: string;
  source?: { value?: unknown } | null;
  specifiers?: Array<{
    type: string;
    imported?: { type?: string; name?: string; value?: unknown } | null;
    local?: { type?: string; name?: string } | null;
    exported?: { type?: string; name?: string } | null;
  }>;
  declaration?: {
    type?: string;
    id?: { name?: string } | null;
    declarations?: Array<{ id?: { type?: string; name?: string } | null }>;
  } | null;
}

const nameOf = (node: { name?: string; value?: unknown } | null | undefined) =>
  typeof node?.name === "string"
    ? node.name
    : typeof node?.value === "string"
      ? // `import { "a-b" as c } from` -- a string module-export-name.
        node.value
      : null;

const parseModule = async (code: string, file: string) =>
  (await parseAstAsync(code, { lang: "js" }, file)) as unknown as {
    body: Array<ModuleStatement>;
  };

/**
 * The text of every import and re-export statement in a chunk, and nothing
 * else, as one small module.
 *
 * A lexer finds them and the parser below reads only them. Parsing the whole
 * chunk was the most expensive thing left in a layer build: Val's server chunk
 * is 20 MB, and its syntax tree cost about 650 MB and 4 s to learn the dozen
 * statements at its top. The lexer knows strings, comments, template literals
 * and regular expressions, so a `from "mod"` inside a string is not a
 * statement -- which is the reason this is not a regular expression (see
 * above).
 *
 * Null when the lexer cannot read the chunk, and the caller parses all of it,
 * as it did before.
 */
async function importStatementsOf(code: string): Promise<string | null> {
  await initLexer;
  try {
    const [imports] = lexModule(code);
    return imports
      .filter((entry) => entry.t === ImportType.Static)
      .map((entry) => code.slice(entry.ss, entry.se))
      .join(";\n");
  } catch {
    return null;
  }
}

/** Every import and re-export a chunk emits, with the names it takes. */
export async function auditableImports(
  code: string,
  file: string,
): Promise<Array<AuditableImport>> {
  const ast = await parseModule((await importStatementsOf(code)) ?? code, file);
  const imports: Array<AuditableImport> = [];
  for (const statement of ast.body) {
    if (
      statement.type !== "ImportDeclaration" &&
      statement.type !== "ExportNamedDeclaration" &&
      statement.type !== "ExportAllDeclaration"
    ) {
      continue;
    }
    const source = statement.source?.value;
    if (typeof source !== "string") continue;
    const names: Array<string> = [];
    for (const specifier of statement.specifiers ?? []) {
      if (specifier.type === "ImportDefaultSpecifier") names.push("default");
      else if (specifier.type === "ImportSpecifier") {
        const name = nameOf(specifier.imported);
        if (name) names.push(name);
      } else if (specifier.type === "ExportSpecifier") {
        // Re-export: the name wanted from the OTHER module is the local one.
        const name = nameOf(specifier.local);
        if (name) names.push(name);
      }
      // ImportNamespaceSpecifier contributes nothing: a namespace object links
      // whatever is there.
    }
    imports.push({ source, names });
  }
  return imports;
}

export async function auditableSpecifiers(
  code: string,
  file: string,
): Promise<Array<string>> {
  return (await auditableImports(code, file)).map((entry) => entry.source);
}

/**
 * What a BASE-layer chunk actually exports.
 *
 * Null means "could not be determined, do not check" -- the artifacts are not
 * built, or the chunk re-exports from somewhere this does not follow. A check
 * that cannot be made has to say so rather than report an empty set, which
 * would fail every import into that chunk.
 *
 * Read from the built chunks when this checkout has them, and otherwise from
 * what the platform SAID they export (`BuildTarget.base.exports`). The second
 * is every build that is not the platform's own -- a project's CI publishing
 * with `val publish` above all -- which is where the audit used to be skipped
 * outright, and where a project's lockfile is least likely to agree with the
 * platform's.
 */
async function baseChunkExports(
  target: Target,
  specifier: string,
  platform: VendorPlatform,
): Promise<Set<string> | null> {
  const dist = platform.baseLayerDir;
  if (!dist) {
    const chunk = specifier.slice(target.baseFrom.length).replace(/\.js$/, "");
    const chunks = platform.base.exports?.[target.name];
    // Own keys only: a chunk named like an Object.prototype member must not
    // read back a function.
    const listed =
      chunks && Object.hasOwn(chunks, chunk) ? chunks[chunk] : undefined;
    return listed ? new Set(listed) : null;
  }
  const file = join(
    dist,
    target.name,
    "vendor",
    specifier.slice(target.baseFrom.length),
  );
  let code: string;
  try {
    code = await readFile(file, "utf8");
  } catch {
    return null;
  }
  const ast = await parseModule(code, file);
  const exported = new Set<string>();
  for (const statement of ast.body) {
    if (statement.type === "ExportAllDeclaration") {
      // `export * from` somewhere this does not follow: anything could be in
      // there, so checking would produce false refusals.
      return null;
    }
    if (statement.type === "ExportDefaultDeclaration") {
      exported.add("default");
      continue;
    }
    if (statement.type !== "ExportNamedDeclaration") continue;
    for (const specifierNode of statement.specifiers ?? []) {
      const name = nameOf(specifierNode.exported);
      if (name) exported.add(name);
    }
    // `export const x = ...` / `export function x() {}`, which a hand-written
    // chunk can carry even though a bundled one usually does not.
    const declaration = statement.declaration;
    if (declaration?.id?.name) exported.add(declaration.id.name);
    for (const declarator of declaration?.declarations ?? []) {
      if (declarator.id?.type === "Identifier" && declarator.id.name) {
        exported.add(declarator.id.name);
      }
    }
  }
  return exported;
}

async function auditImports(
  target: Target,
  file: string,
  code: string,
  platform: VendorPlatform,
) {
  for (const { source: specifier, names } of await auditableImports(
    code,
    file,
  )) {
    const intoBase = specifier.startsWith(target.baseFrom);
    const intoSelf =
      specifier.startsWith("./") || specifier.startsWith("../pvendor/");
    // Only the worker target: a browser has no Node builtins, and a chunk that
    // reached for one there is a genuine error rather than a runtime import.
    const builtin = target.name === "worker" && isRuntimeBuiltin(specifier);
    if (!intoBase && !intoSelf && !builtin) {
      throw new Error(
        `${target.name}/${file} imports '${specifier}', which is neither a base-layer chunk, ` +
          `a sibling, nor a Node builtin the runtime provides. It would be an unresolvable ` +
          `bare specifier in the isolate.`,
      );
    }
    if (intoBase && names.length) {
      await auditBaseExports(target, file, specifier, names, platform);
    }
  }
}

/**
 * RESOLVING IS NOT LINKING, and the gap between them cost a day.
 *
 * The check above asks whether a specifier will resolve. A base chunk always
 * does -- it is in the module map by construction -- so an import into the
 * base layer used to be waved through whatever it asked for. But an ES module
 * links by NAME, and the base layer is built from the platform's pinned
 * versions while a project's chunks are built from the project's: ask for an
 * export the platform's copy does not have and the isolate throws
 *
 *     SyntaxError: The requested module '../vendor/tanstack-start-client-core.js'
 *     does not provide an export named 'getSerovalPlugins'
 *
 * at the moment that module is first imported. `pinPlatformTanstack` closes
 * the case that produced that line, and this closes the CLASS: it holds for
 * any package pair the base layer splits, for a project that reaches a vendored
 * package directly, and for the next version of this that nobody has thought
 * of. PINS.md records the same failure once before, on
 * `createServerHistory` -- both would have been refused here.
 *
 * It matters most where it is least visible. A statically imported chunk fails
 * at isolate STARTUP, which is loud. A chunk behind `await import(...)` --
 * which is how `@valbuild/tanstack` reaches TanStack's server half -- fails on
 * whichever request first touches it, so the site serves every page, and one
 * endpoint answers 500 forever.
 */
async function auditBaseExports(
  target: Target,
  file: string,
  specifier: string,
  names: Array<string>,
  platform: VendorPlatform,
) {
  const exported = await baseChunkExports(target, specifier, platform);
  if (!exported) return;
  const missing = names.filter((name) => !exported.has(name));
  if (missing.length === 0) return;
  throw new Error(
    `${target.name}/${file} imports ${missing.map((name) => `'${name}'`).join(", ")} from ` +
      `'${specifier}', which the base layer does not export. The base layer is built from the ` +
      `platform's pinned versions (packages/vendor/package.json, and PINS.md for why they are ` +
      `exact), so this is a project resolving a version of that package which disagrees with ` +
      `the platform's. It would link in the isolate only until something imported it, and then ` +
      `throw "does not provide an export named '${missing[0]}'".`,
  );
}

/**
 * A stylesheet's bare `@import`s -- `@import "@fontsource-variable/inter";` --
 * which name a package's stylesheet whether or not they end in `.css`.
 *
 * Not `tailwindcss`, which Tailwind resolves from its own inlined sheets, and
 * not a URL. Comments are stripped first, so an `@import` in a comment does not
 * pull a package in.
 */
function cssImportSpecifiersOf(css: string) {
  const found: Array<string> = [];
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const match of code.matchAll(
    /@import\s+(?:url\(\s*)?(["'])([^"']+)\1/g,
  )) {
    const specifier = match[2]!;
    if (/^[./]/.test(specifier)) continue;
    if (/^tailwindcss(\/|$)/.test(specifier)) continue;
    if (/^([a-z]+:)?\/\//i.test(specifier)) continue;
    found.push(specifier);
  }
  return found;
}

/**
 * Bare specifiers that point at a stylesheet rather than a module: a `.css`
 * file a module imports, or anything a stylesheet `@import`s.
 */
export function cssSpecifiersOf(files: Record<string, string>) {
  const found = new Set<string>();
  for (const [path, code] of Object.entries(files)) {
    if (/\.css$/.test(path)) {
      for (const specifier of cssImportSpecifiersOf(code)) found.add(specifier);
      continue;
    }
    if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(path)) continue;
    for (const match of code.matchAll(
      /(?:from|import)\s*["']([^"'.][^"']*\.css)["']/g,
    )) {
      found.add(match[1]!);
    }
  }
  return [...found];
}

/** The package a bare specifier belongs to. `@scope/pkg/sub` -> `@scope/pkg`. */
export function packageOf(specifier: string) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

/**
 * A build tool's own config: `vite.config.ts`, `tailwind.config.js` and the
 * like. Read by the build in CI, never loaded by the site, so what it imports
 * is not something the site imports. Without this, the `vite.config.ts` every
 * TanStack Start project has imports `vite` and `@tailwindcss/vite`, and both
 * counted as the app's own imports and were layered.
 */
const BUILD_CONFIG =
  /(^|\/)(vite|vitest|tailwind|postcss|rollup|rolldown)\.config\.[cm]?[jt]sx?$/;

/**
 * Bare specifiers imported anywhere in the project's own source, except a
 * build tool's config (`BUILD_CONFIG`).
 */
function importedSpecifiers(files: Record<string, string>) {
  const found = new Set<string>();
  // A regex rather than a parse: this runs over every file in the project and
  // only needs the specifier, which is unambiguous in both forms. A false
  // positive costs one unused chunk; the builder's own resolver is what
  // actually decides, and it reports anything this missed.
  //
  // `require("x")` too: a `.cjs` file the app imports loads its dependencies
  // that way, and they are as much the app's as an `import` is.
  const IMPORT =
    /(?:from|import)\s*["']([^"'.][^"']*)["']|import\s*\(\s*["']([^"'.][^"']*)["']|\brequire\s*\(\s*["']([^"'.][^"']*)["']\s*\)/g;
  for (const [path, code] of Object.entries(files)) {
    if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(path)) continue;
    if (BUILD_CONFIG.test(path)) continue;
    for (const match of code.matchAll(IMPORT)) {
      const specifier = match[1] ?? match[2] ?? match[3];
      if (specifier && !specifier.startsWith("#")) found.add(specifier);
    }
  }
  return found;
}

/**
 * What the layer has to carry: every specifier the project imports, not every
 * package it declares.
 *
 * Specifiers rather than package names, because a subpath is a different entry
 * point with a different module graph -- the starter template imports
 * `@valbuild/tanstack`, `@valbuild/tanstack/client` *and*
 * `@valbuild/tanstack/server`, and a layer built from package names alone
 * resolves one of the three.
 *
 * Intersected with the manifest, so a typo'd import does not silently become a
 * layer entry and an undeclared dependency still fails the verify gate.
 */
export function layerDepsOf(
  manifest: { dependencies?: Record<string, string> },
  files: Record<string, string> = {},
): Array<string> {
  // Declared dependencies only: a devDependency is tooling, and bundling it
  // into what the isolate loads would be both wasteful and surprising.
  const declared = new Set(
    Object.keys(manifest.dependencies ?? {}).filter(
      (name) => !BASE_PROVIDED.has(name),
    ),
  );

  const specifiers = new Set<string>();
  // Packages reached only for a stylesheet. Those are collected as text by
  // collectDependencyCss; building them as code entries fails, because a
  // package like that may have no JS entry point at all.
  const cssOnly = new Set<string>();

  for (const specifier of importedSpecifiers(files)) {
    const pkg = packageOf(specifier);
    if (!declared.has(pkg) || BASE_PROVIDED.has(pkg)) continue;
    if (specifier.endsWith(".css")) {
      cssOnly.add(pkg);
      continue;
    }
    specifiers.add(specifier);
  }
  // A package a STYLESHEET imports -- a font, typically -- is a stylesheet
  // and its files, with no JS entry to build. Left in, it is built as code,
  // fails, and is reported as skipped on every publish.
  for (const specifier of cssSpecifiersOf(files)) {
    const pkg = packageOf(specifier);
    if (declared.has(pkg) && ![...specifiers].some((s) => packageOf(s) === pkg))
      cssOnly.add(pkg);
  }

  // A declared dependency nothing imports still gets an entry, so that a
  // project can add one and import it from the studio without a CI round-trip.
  // Not a build tool: nothing at runtime imports a Vite plugin, in the Studio
  // or anywhere else, and building one is what dragged `vite` into the layer
  // (see `isBuildTool`).
  for (const name of declared) {
    if (cssOnly.has(name) || isBuildTool(name)) continue;
    if (![...specifiers].some((specifier) => packageOf(specifier) === name))
      specifiers.add(name);
  }

  return [...specifiers].sort();
}

/**
 * Packages that run while a site is BUILT, never while it is served.
 *
 * The starter templates list `@tailwindcss/vite` and `tailwindcss` under
 * `dependencies`, and every declared dependency used to get a layer entry, so
 * every publish bundled a Vite plugin -- which pulls `vite` in, which printed
 * `Could not resolve '@vitejs/devtools/config'`, and loads Tailwind's native
 * scanner, which printed that `@tailwindcss/vite` is not in the dependency
 * layer. Nothing was wrong with the site.
 *
 * Names, and only names this sure of: a false positive is a package the Studio
 * cannot import until the next publish from CI, so anything that might be
 * runtime code is not here. And only when nothing imports it -- `layerDepsOf`
 * still carries a build tool the app really does import.
 *
 * Tailwind itself is here because this build compiles Tailwind with its own
 * copy (`tailwind.ts`); the project's is never loaded at runtime.
 */
const BUILD_TOOLS = [
  /^vite$/,
  /^@vitejs\//,
  /^vite-plugin-/,
  /^@[^/]+\/vite(-plugin.*)?$/,
  /^@[^/]+\/[^/]+-vite$/,
  /^@tailwindcss\/(postcss|oxide|cli)$/,
  /^tailwindcss$/,
  /^(postcss|autoprefixer|esbuild|rollup|rolldown)$/,
  /^@tanstack\/(router-plugin|router-generator)$/,
];

export const isBuildTool = (name: string) =>
  BUILD_TOOLS.some((pattern) => pattern.test(name));

/**
 * Declared `dependencies` that nothing in the project imports, from a module
 * or a stylesheet.
 *
 * For the publish's report, not for the layer: a dependency that cannot be
 * bundled is worth a different sentence when nothing needs it at runtime --
 * it belongs in `devDependencies` -- than when the app imports it.
 */
export function unimportedDependencies(
  manifest: { dependencies?: Record<string, string> },
  files: Record<string, string> = {},
): Array<string> {
  const used = new Set<string>();
  for (const specifier of importedSpecifiers(files)) {
    used.add(packageOf(specifier));
  }
  for (const specifier of cssSpecifiersOf(files))
    used.add(packageOf(specifier));
  return Object.keys(manifest.dependencies ?? {})
    .filter((name) => !BASE_PROVIDED.has(name) && !used.has(name))
    .sort();
}

/**
 * Declared `dependencies` that `layerDepsOf` left out of the layer because
 * they are build tools nothing imports (`isBuildTool`): what to tell a
 * project to move to `devDependencies`.
 */
export function buildToolsInDependencies(
  manifest: { dependencies?: Record<string, string> },
  files: Record<string, string> = {},
): Array<string> {
  return unimportedDependencies(manifest, files).filter(isBuildTool);
}

/**
 * Scratch directory for the entry stubs.
 *
 * Inside the project, not in the system temp dir, and that is load-bearing
 * rather than tidy: a stub is resolved from where it sits, so one in /tmp finds
 * no node_modules at all and every dependency is silently left external. The
 * import audit turns that into an error, but the fix is to put the stubs where
 * the project's own installed versions are -- which is also the only correct
 * place, since the layer is meant to carry exactly what the project resolves.
 */
const STUB_DIR = ".platform-vendor-stubs";

/**
 * Builds the layer, from the dependencies installed in `dir`.
 *
 * Returns `null` when the project declares nothing beyond the base set, which
 * is the same thing as having no layer -- not an empty one, because the head
 * pointer distinguishes "no layer" from "a layer that is missing".
 */
/**
 * Reads the stylesheets a project imports from its dependencies.
 *
 * Separate from the code build: these are not bundled, they are concatenated
 * into the project's stylesheet by the builder's CSS pass. Resolution is the
 * project's own, so the version matches whatever its lockfile pinned.
 */
export async function collectDependencyCss(
  dir: string,
  specifiers: Array<string>,
  /**
   * Where the files a stylesheet points at with `url(...)` go, base64, keyed
   * by the content-addressed name the rewritten `url()` now uses. Pass it to
   * the build as `dependencyAssets`, which publishes them under `/_app/a/`.
   *
   * Without it the stylesheets are carried as they are, and a relative `url()`
   * in one -- every font package's -- points at nothing once it is served.
   */
  assets?: Record<string, string>,
) {
  if (specifiers.length === 0) return {};
  const require = createRequire(join(resolve(dir), "package.json"));

  const css: Record<string, string> = {};
  for (const specifier of specifiers) {
    let file: string;
    try {
      file = require.resolve(specifier);
    } catch {
      // Left out rather than fatal: the builder reports the unresolved import
      // itself, naming the specifier, which is the better error.
      continue;
    }
    if (!file.endsWith(".css")) continue;
    css[specifier] = await readDependencyStylesheet(file, assets, new Set());
  }
  return css;
}

/** `url(...)` with a relative target, quoted or not. */
const RELATIVE_URL = /url\(\s*(["']?)(?![a-z]+:|\/|#)([^"')]+)\1\s*\)/gi;

/**
 * A dependency's stylesheet, made self-contained.
 *
 * Its own relative `@import`s are inlined -- they point into the package, which
 * the browser build will never see -- and, given `assets`, every relative
 * `url()` is read, published as a content-addressed asset and pointed at it.
 * Names follow `resolveAsset`'s: the first 16 hex of the base64's SHA-256, and
 * the file's own extension.
 */
async function readDependencyStylesheet(
  file: string,
  assets: Record<string, string> | undefined,
  seen: Set<string>,
): Promise<string> {
  seen.add(file);
  const base = dirname(file);
  let css = await readFile(file, "utf8");

  const imports = [
    ...css.matchAll(/@import\s+(?:url\(\s*)?(["'])(\.{1,2}\/[^"']+)\1[^;]*;/g),
  ];
  for (const match of imports) {
    const target = join(base, match[2]!);
    const inlined = seen.has(target)
      ? ""
      : await readDependencyStylesheet(target, assets, seen).catch(() => null);
    // A missing file stays an import, so the builder names it.
    if (inlined !== null) css = css.replace(match[0], inlined);
  }

  if (!assets) return css;
  const rewrites = new Map<string, string>();
  for (const match of css.matchAll(RELATIVE_URL)) {
    const reference = match[2]!.trim();
    if (rewrites.has(reference)) continue;
    const path = join(base, reference.split(/[?#]/)[0]!);
    let base64: string;
    try {
      base64 = (await readFile(path)).toString("base64");
    } catch {
      continue; // left as written: a 404 in the browser, and no worse than before
    }
    const hash = createHash("sha256").update(base64).digest("hex").slice(0, 16);
    const name = `${hash}${extname(path).toLowerCase()}`;
    assets[name] = base64;
    rewrites.set(reference, `${ASSET_BASE}${name}`);
  }
  return css.replace(RELATIVE_URL, (whole, _quote, reference: string) => {
    const url = rewrites.get(reference.trim());
    return url ? `url(${url})` : whole;
  });
}

export async function buildVendorLayer(
  dir: string,
  deps: Array<string>,
  css: Record<string, string>,
  platform: VendorPlatform,
): Promise<VendorLayer | null> {
  if (deps.length === 0 && Object.keys(css).length === 0) return null;

  // Stylesheets but no code: a project can depend on a package for its CSS
  // alone. There is nothing to bundle, but the layer still has to exist so the
  // browser build has the text.
  if (deps.length === 0) {
    return {
      rev: cssRev(css),
      modules: {},
      worker: {},
      browser: {},
      css,
      skipped: [],
      workerOnly: [],
      workerOnlyReasons: {},
    };
  }
  const modules: Record<string, string> = {};
  for (const specifier of deps) {
    const name = chunkNameFor(specifier);
    const clash = Object.entries(modules).find(
      ([, existing]) => existing === name,
    );
    if (clash) {
      throw new Error(
        `'${specifier}' and '${clash[0]}' both map to the chunk name '${name}'. ` +
          `Rename is not an option, so this needs chunkNameFor to disambiguate.`,
      );
    }
    modules[specifier] = name;
  }

  // `resolve` rather than `join`, and the CLI's own default argument is why.
  //
  // A stub's path becomes a rolldown entry, and rolldown resolves a relative
  // entry against its own working directory rather than this one. `platform-
  // publish .` -- the usage line in cli.ts, and the natural thing to type --
  // made every entry `.platform-vendor-stubs/<name>.js`, which resolved
  // nowhere, so EVERY dependency failed with UNRESOLVED_ENTRY and the project
  // was reported as declaring nothing beyond the base set. The per-dependency
  // retry then repeated the same failure once per dependency, which reads as
  // nine unrelated problems rather than one.
  //
  // Nothing caught it because every caller that existed passed an absolute
  // path: the suites all build in a mkdtemp. The one caller that does not is
  // the one a person uses.
  const stubs = join(resolve(dir), STUB_DIR);
  await rm(stubs, { recursive: true, force: true });
  await mkdir(stubs, { recursive: true });
  try {
    const input: Record<string, string> = {};
    for (const [specifier, name] of Object.entries(modules)) {
      const file = join(stubs, `${name}.js`);
      await writeFile(file, stubSource(specifier));
      input[name] = file;
    }

    // Fast path: one build with every entry, so shared code is shared, and the
    // usual answer: a server-only dependency, or one that loads a native
    // binary, does not fail it (see `stubUnbundlable`). When something else does, rolldown reports
    // against a file deep inside a package rather than against the entry that
    // pulled it in, so the only way to learn *which* dependency is at fault is
    // to try them one at a time.
    const skipped: Array<{ specifier: string; reason: string }> = [];
    /** Built for the worker but not the browser: server-only dependencies. */
    const workerOnly: Array<string> = [];
    /** Why each of those failed its browser build. Reporting only. */
    const workerOnlyReasons: Record<string, string> = {};
    /** Entry -> the specifier its stub imports. */
    const specifiers = Object.fromEntries(
      Object.entries(modules).map(([specifier, name]) => [name, specifier]),
    );
    const specifierOf = (chunk: string) =>
      Object.entries(modules).find(([, name]) => name === chunk)![0];

    for (const specifier of Object.keys(modules)) {
      if (!SERVER_ONLY_ENTRIES.includes(specifier)) continue;
      workerOnly.push(specifier);
      workerOnlyReasons[specifier] = SERVER_ONLY_REASON;
    }
    const forBrowser = (names: Array<string>) =>
      names.filter((name) => !workerOnly.includes(specifierOf(name)));
    // Those are listed before the first build, so one that then could not be
    // built at all is in `skipped`, and is no longer reported as server-only.
    const forgetUncarried = () => {
      for (const specifier of [...workerOnly]) {
        if (specifier in modules) continue;
        workerOnly.splice(workerOnly.indexOf(specifier), 1);
        delete workerOnlyReasons[specifier];
      }
    };

    let usable = Object.values(modules);
    let built = await buildTargets(
      { worker: usable, browser: forBrowser(usable) },
      input,
      specifiers,
      join(stubs, "out"),
      false,
      platform,
    ).catch((error: unknown) => {
      if (error instanceof PinSkewError) throw error;
      return null;
    });

    if (!built) {
      usable = [];
      for (const name of Object.values(modules)) {
        // Probed per target, because the two sides are not the same question.
        // A package that builds for the worker and not the browser is kept as
        // server-only, and importing it from client code is rejected later by
        // the builder, naming it. Reaching a Node builtin is not a failure here
        // any more than in the first build: `buildTargets` reports it.
        const worked: Record<string, boolean> = {};
        const reasons: Array<string> = [];
        const serverOnlyByContract = SERVER_ONLY_ENTRIES.includes(
          specifierOf(name),
        );
        for (const target of targetsFor(platform)) {
          if (target.name === "browser" && serverOnlyByContract) {
            worked.browser = false;
            continue;
          }
          try {
            const probe = await buildTargets(
              {
                worker: target.name === "worker" ? [name] : [],
                browser: target.name === "browser" ? [name] : [],
              },
              input,
              specifiers,
              join(stubs, "probe", target.name, name),
              true,
              platform,
            );
            const unbundlable = probe.unusable[name] ?? probe.serverOnly[name];
            worked[target.name] = unbundlable === undefined;
            if (unbundlable !== undefined) reasons.push(unbundlable);
          } catch (error) {
            // Not a reason to drop this dependency: see PinSkewError.
            if (error instanceof PinSkewError) throw error;
            worked[target.name] = false;
            reasons.push(firstLine(String((error as Error)?.message ?? error)));
          }
        }
        if (worked.worker && worked.browser) usable.push(name);
        else if (worked.worker) {
          usable.push(name);
          if (serverOnlyByContract) continue; // listed before the first build
          workerOnly.push(specifierOf(name));
          // Kept, because throwing it away is what made this class of failure
          // undebuggable. `workerOnly` says a dependency is server-only and
          // PLATFORM404 says importing it from a component is an error, and
          // between them they never said WHY it could not be built for a
          // browser -- which is the only thing that tells you whether to change
          // the import or fix the package.
          if (reasons[0]) workerOnlyReasons[specifierOf(name)] = reasons[0];
        } else {
          skipped.push({
            specifier: specifierOf(name),
            reason: reasons[0] ?? "build failed",
          });
        }
      }
      for (const [specifier, name] of Object.entries(modules)) {
        if (!usable.includes(name)) delete modules[specifier];
      }
      // Everything failed: a layer with no entries is the same as no layer, and
      // the skip list is what the caller reports.
      if (usable.length === 0) {
        forgetUncarried();
        return {
          rev: "none",
          modules: {},
          worker: {},
          browser: {},
          css,
          skipped,
          workerOnly,
          workerOnlyReasons,
        };
      }
      built = await buildTargets(
        {
          worker: usable,
          browser: forBrowser(usable),
        },
        input,
        specifiers,
        join(stubs, "out"),
        false,
        platform,
      );
    }

    // What the build could not bundle, in the manifest's order. On the
    // per-dependency path the probes found these first and the last build
    // finds none.
    for (const [specifier, name] of Object.entries(modules)) {
      const reason = built.unusable[name];
      if (reason === undefined) continue;
      skipped.push({ specifier, reason });
      delete modules[specifier];
    }
    for (const [specifier, name] of Object.entries(modules)) {
      const reason = built.serverOnly[name];
      if (reason === undefined || workerOnly.includes(specifier)) continue;
      workerOnly.push(specifier);
      workerOnlyReasons[specifier] = reason;
    }

    forgetUncarried();

    // The Studio's files, when the worker build replaced the module that
    // embeds them: see studioAssets.ts.
    const studio = built.studioRoot
      ? await studioAssetsOf(built.studioRoot)
      : null;

    // The revision covers the stylesheets too: changing one is a different
    // dependency set, and the build hash folds in the revision rather than the
    // contents. And the assets, which the code does not show: see `assetsRev`.
    return {
      rev:
        `${built.rev}${cssRev(css) ? `-${cssRev(css)}` : ""}` +
        (studio ? `-a${assetsRev(studio.assets)}` : ""),
      modules,
      worker: built.worker,
      browser: built.browser,
      css,
      skipped,
      workerOnly,
      workerOnlyReasons,
      ...(studio ? { assets: studio.assets, assetBytes: studio.files } : {}),
    };
  } finally {
    await rm(stubs, { recursive: true, force: true });
  }
}
