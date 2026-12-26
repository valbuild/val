import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";
import type { BuildTarget, PublishArtifact } from "@valbuild/tanstack-build";
import type { VendorLayer } from "@valbuild/tanstack-build/node";
import type { InstalledTypecheck } from "@valbuild/shared/typecheck/node";
import { installCommand } from "./installCheck";
import { NO_TIMER, type Timer } from "./timings";
import { pinSkewAdvice } from "./pinSkewAdvice";
import { typecheckOffThread } from "./typecheckOffThread";

/**
 * `val publish`'s build: the site, built from the checkout, as the artifacts
 * the publish API takes (valbuild/home,
 * docs/features/publishing-and-hosting.md, "Connected projects").
 *
 * The same builder the Studio runs in a tab -- `@valbuild/tanstack-build` --
 * plus the half a tab cannot run: the project's dependency layer, built from
 * its own `node_modules` (`@valbuild/tanstack-build/node`). So a CI checkout
 * and a Studio build of the same content produce the same site, and the layer
 * is the one thing only this side can make.
 *
 * Against content's build target, never the loader's: content is the only
 * address a publisher has, and it answers what the platform expects.
 *
 * Written to a directory, and then published by the upload path `val publish
 * --artifacts` has always had: one path for bytes to leave by, whoever built
 * them.
 */

/** What `val publish` hands on to the upload. */
export type BuiltArtifacts =
  | {
      status: "built";
      /** A directory of artifacts, laid out as `--artifacts` reads them. */
      dir: string;
      buildHash: string;
      linksOwnCss: boolean;
      /**
       * The layer by name, when content already holds it and it was not
       * written; `null` when the project declares nothing beyond the base set.
       * `undefined` when the layer artifact is in `dir`, which names it.
       */
      layerRev?: string | null;
      /** The base layer this was built against: the build target's `base.rev`. */
      baseRev: string;
      /**
       * What the layer `layerRev` names was built from (`layerInputKey`),
       * for content to keep beside it. Absent when there is no layer, or
       * its inputs could not all be read.
       */
      layerInputKey?: string;
      warnings: string[];
      /** The project's typecheck, made on the install the layer was built from. */
      typecheck: BuildTypecheck;
    }
  | { status: "error"; message: string };

/** `off` when the build was asked not to typecheck (`--no-typecheck`). */
export type BuildTypecheck = InstalledTypecheck | { status: "off" };

type TanstackBuild = typeof import("@valbuild/tanstack-build");
type TanstackBuildNode = typeof import("@valbuild/tanstack-build/node");

/**
 * The builder, loaded only when a build is asked for: it brings rolldown's
 * native binary with it, and `val validate` has no use for one.
 */
async function loadBuilder(): Promise<
  | { status: "ok"; build: TanstackBuild; node: TanstackBuildNode }
  | { status: "error"; message: string }
> {
  try {
    const [build, node] = await Promise.all([
      import("@valbuild/tanstack-build"),
      import("@valbuild/tanstack-build/node"),
    ]);
    /*
     * Native rolldown rather than its WebAssembly build, whose glue the site's
     * lockfile picks and can break (`rolldown.ts` in tanstack-build). Asked
     * for, because the project's own tanstack-build may predate the choice.
     */
    if ("useRolldown" in build && "nativeRolldown" in node) {
      build.useRolldown(node.nativeRolldown);
    }
    return { status: "ok", build, node };
  } catch (e) {
    return {
      status: "error",
      message:
        "`val publish` builds the site with @valbuild/tanstack-build and rolldown, and " +
        `they could not be loaded: ${e instanceof Error ? e.message : String(e)}\n\n` +
        "Install them in the project:\n\n" +
        "    npm install --save-dev @valbuild/tanstack-build rolldown @tanstack/router-generator @tanstack/router-plugin\n\n" +
        "or publish a build made elsewhere with --artifacts <dir>.",
    };
  }
}

/**
 * Whether `val publish` could build here: the builder loaded as a publish
 * loads it, and its bundler made to parse and bundle a module. Nothing is
 * read from the project and nothing is asked of content.
 *
 * What Val Build runs on an upgrade's install before a connected project
 * may publish it, since the project's CI is what builds a connected publish:
 * an upgrade that resolved a bundler which cannot load would otherwise land
 * on the branch and fail every build after it (architecture/quirks.md,
 * 2026-10-26).
 */
export async function checkBuildTools(): Promise<
  { status: "ok" } | { status: "error"; message: string }
> {
  const loaded = await loadBuilder();
  if (loaded.status === "error") return loaded;
  try {
    // A builder older than `loadRolldown` loaded its bundler on import.
    if (!("loadRolldown" in loaded.build)) return { status: "ok" };
    const { build, parseAstAsync } = await loaded.build.loadRolldown();
    await parseAstAsync("export const checked = true;");
    const ENTRY = "\0val-check-build-tools";
    await build({
      input: ENTRY,
      cwd: "/",
      write: false,
      plugins: [
        {
          name: "val-check-build-tools",
          resolveId: (id) => (id === ENTRY ? id : null),
          load: (id) => (id === ENTRY ? "export default 1;" : null),
        },
      ],
    });
    return { status: "ok" };
  } catch (e) {
    return {
      status: "error",
      message: `rolldown loaded, and could not build: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

/**
 * The `@valbuild/ui` this checkout runs: the one its `@valbuild/tanstack`
 * resolves, which is a transitive dependency pnpm does not hoist -- so it is
 * looked for FROM that package, and only then from the project itself. `null`
 * when neither has one installed.
 *
 * Handed to `wireUp`, which declares `@valbuild/ui` for a project that does
 * not and can only see source files.
 */
export function installedStudioVersion(root: string): string | null {
  const tanstack = installedPackageDir(root, "@valbuild/tanstack");
  const ui =
    (tanstack ? installedPackageDir(tanstack, "@valbuild/ui") : null) ??
    installedPackageDir(root, "@valbuild/ui");
  if (ui === null) return null;
  try {
    const manifest: unknown = JSON.parse(
      fs.readFileSync(path.join(ui, "package.json"), "utf8"),
    );
    return typeof manifest === "object" &&
      manifest !== null &&
      "version" in manifest &&
      typeof manifest.version === "string"
      ? manifest.version
      : null;
  } catch {
    return null;
  }
}

/**
 * Where `name` is installed as Node would find it from `from`: in the nearest
 * `node_modules` upward, through pnpm's symlinks. Walked by hand rather than
 * with `require.resolve`, which a test runner replaces with its own resolver.
 */
function installedPackageDir(from: string, name: string): string | null {
  let dir = path.resolve(from);
  for (;;) {
    const candidate = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return fs.realpathSync(candidate);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Never the project's own files, at any depth: installed packages. Dot
 * directories (`.git`, `.tanstack`, `.val`, `.output`) are tooling too.
 */
const IGNORED_DIRS = new Set(["node_modules"]);

/**
 * Build output, at the project's root only: `src/routes/build/` is a route
 * called "build", not a previous build.
 */
const ROOT_OUTPUT_DIRS = new Set(["dist", "build"]);

/** Lockfiles are JSON, and nothing imports them. */
const ROOT_LOCKFILES = new Set(["package-lock.json"]);

const CODE_FILE = /\.(tsx?|jsx?|mjs|cjs|css)$/;

/**
 * JSON is the project's too: `tsconfig.json` and `tsr.config.json` are read
 * by the build, a `.val.json` holds a `.jsonValues()` entry no import points
 * at, and a module may import one -- the starter's `val.server.ts` imports
 * `.prettierrc.json`, which is also why a dot FILE is read.
 */
const JSON_FILE = /\.json$/;

/**
 * The project's source as it is STORED, which is what the Studio's build and
 * Val Build start from: every file this build read -- with its stylesheets,
 * unless the tab could not compile them.
 *
 * Kept, the next build compiles the CSS from the code it builds, so a class a
 * code-mode change adds is styled in its quick preview and its Build. Left
 * out, every such build had no stylesheet of its own and shipped the live
 * site's, compiled before the change and with no rule for its new classes
 * (`studioStyles.test.ts`, the code-mode catalogue's K2, K7, K17 and K22); a
 * stylesheet imported for its effect did not even resolve (K1).
 *
 * Left out only when a stylesheet needs a module loader -- `@plugin` or
 * `@config`, which Tailwind resolves and EXECUTES while compiling. A build in
 * the browser has no loader and refuses them (`refuseModule` in
 * tanstack-build's `tailwind.ts`), so a stored stylesheet with one made every
 * Studio publish after the first fail. Then all of them are left out: half a
 * set would compile into a stylesheet missing whatever the rest held, with no
 * error. Those projects keep the live-stylesheet fallback, which cannot style
 * a new class -- publishing from the repository can.
 */
export function storedSource(
  sources: Record<string, string>,
): Record<string, string> {
  const stylesheets = Object.entries(sources).filter(([key]) =>
    key.endsWith(".css"),
  );
  if (!stylesheets.some(([, css]) => needsModuleLoader(css))) return sources;
  return Object.fromEntries(
    Object.entries(sources).filter(([key]) => !key.endsWith(".css")),
  );
}

/** A directive Tailwind loads a JS module for, outside comments. */
export function needsModuleLoader(css: string): boolean {
  return /@(plugin|config)\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, ""));
}

/**
 * The project's own files: its source as text, and the binaries it imports
 * (an image, a font) base64, as `BuildInput.assets` takes them. `public/` is
 * neither: it is served as is, and read by `readPublicFiles`.
 */
export function readProjectFiles(
  root: string,
  isAsset: (path: string) => boolean,
): { sources: Record<string, string>; assets: Record<string, string> } {
  const sources: Record<string, string> = {};
  const assets: Record<string, string> = {};
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || IGNORED_DIRS.has(entry.name))
          continue;
        if (dir === root && ROOT_OUTPUT_DIRS.has(entry.name)) continue;
        if (dir === root && entry.name === "public") continue;
        walk(full);
        continue;
      }
      const key = path.relative(root, full).split(path.sep).join("/");
      if (CODE_FILE.test(entry.name)) {
        sources[key] = fs.readFileSync(full, "utf8");
      } else if (JSON_FILE.test(entry.name)) {
        if (!ROOT_LOCKFILES.has(key)) {
          sources[key] = fs.readFileSync(full, "utf8");
        }
      } else if (isAsset(key)) {
        assets[key] = fs.readFileSync(full).toString("base64");
      }
    }
  };
  walk(root);
  return { sources, assets };
}

/** Files under `public/`, base64, keyed `public/<path>` as the build takes them. */
export function readPublicFiles(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const base = path.join(root, "public");
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const key = path.relative(root, full).split(path.sep).join("/");
        out[key] = fs.readFileSync(full).toString("base64");
      }
    }
  };
  walk(base);
  return out;
}

/** The project's build-time variables: `PUBLIC_*` reach the browser, by the builder's rule. */
function publicEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("PUBLIC_") && value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * The target, with this project's layer as built here rather than as content
 * last stored it: a build has to link against the layer it ships with.
 */
export function targetWithLayer(
  target: BuildTarget,
  layer: VendorLayer | null,
): BuildTarget {
  return {
    ...target,
    project: {
      ...target.project,
      rev: layer?.rev ?? null,
      modules: layer?.modules ?? {},
      css: layer?.css ?? {},
      workerOnly: layer?.workerOnly ?? [],
    },
  };
}

function writeArtifact(dir: string, key: string, body: string | Buffer) {
  const file = path.join(dir, ...key.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}

export async function buildArtifacts(options: {
  root: string;
  target: BuildTarget;
  /** The project, as the platform names it; only for the wiring's record. */
  project: string;
  /** Content, which is the platform as far as this publisher knows. */
  contentHost: string;
  /** The commit this checkout is at, and the branch it publishes. */
  git: { commit: string; branch: string } | null;
  /**
   * What content says the layer it holds (`target.project.rev`) was built
   * from: its `project.inputKey`. When this build's inputs are the same, the
   * layer is named rather than built.
   */
  heldLayerKey?: string | null;
  /** Build the layer even when content holds one of the same inputs. */
  rebuildLayer?: boolean;
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
  /** Where to write; a fresh temporary directory by default. */
  outDir?: string;
  /**
   * Typecheck the project too, on the install the layer is built from, so
   * the declarations are read from disk rather than fetched again. Runs
   * while the layer and the site are built, and a type error stops the
   * publish before anything is declared. On by default.
   */
  typecheck?: boolean;
  /** Times each step, for `val publish --timings`. */
  timer?: Timer;
}): Promise<BuiltArtifacts> {
  const log = options.log ?? (() => {});
  const timer = options.timer ?? NO_TIMER;
  const loaded = await timer.step("load builder", () => loadBuilder());
  if (loaded.status === "error") return loaded;
  const { build: builder, node } = loaded;
  const { root, target } = options;
  const warnings: string[] = [];
  /** The typecheck, while it runs: stopped when the build fails first. */
  let typecheckStopped = false;
  let cancelTypecheck = () => {};
  const stopTypecheck = () => {
    typecheckStopped = true;
    cancelTypecheck();
  };
  let typechecking: Promise<BuildTypecheck> = Promise.resolve({
    status: "off",
  });

  try {
    /*
     * Wired for the platform at publish time, as the Studio's builds are: the
     * wired `val.server.ts` reads its files from a module the BUILD emits, so
     * no checkout can carry it. `rebakeGit` would be the tab's spelling of the
     * same thing for a record that is already wired.
     */
    const { sources: onDisk, assets } = await timer.step(
      "read project files",
      async (reading) => {
        const read = readProjectFiles(root, builder.isAsset);
        reading.note(`${Object.keys(read.sources).length} files`);
        return read;
      },
    );
    const studioVersion = installedStudioVersion(root);
    const wiring =
      builder.isValProject(onDisk) && !builder.isWired(onDisk)
        ? builder.wireUp(onDisk, {
            project: options.project,
            loader: options.contentHost,
            ...(options.git ? { git: options.git } : {}),
            ...(studioVersion ? { studioVersion } : {}),
          })
        : null;
    // Less the one about the layer, which is the thing this goes on to build.
    warnings.push(
      ...(wiring?.warnings ?? []).filter(
        (warning) => !warning.includes("dependency layer built for it"),
      ),
    );
    const sources = wiring?.files ?? onDisk;
    const projectSource = storedSource(sources);

    const fileBased = await node.isFileBased(root);
    const files = fileBased
      ? await timer.step("route tree", () =>
          node.generateRouteTree(root, sources),
        )
      : sources;

    /*
     * The typecheck: the one `typecheckProject` the Studio and the upgrade
     * page run, reading the declarations from the install on disk instead of
     * fetching them. Of the files this build builds -- wired, and with the
     * generated route tree a checkout may not have -- since there is no site
     * to compare with here, and an import of a file only the build makes is
     * not an error in the project.
     *
     * On a worker thread, WHILE the layer and the site are built: the two
     * took about as long as each other, one after the other, and neither
     * needs the other's answer. A type error still stops the publish before
     * content hears of it -- the answer is awaited before this returns -- so
     * what changes is only that the build no longer waits for it. A build
     * that fails first stops the check instead of waiting for it, and says
     * why it failed. `--no-typecheck` is how to publish one anyway.
     */
    if (options.typecheck !== false) {
      log("Typechecking");
      // With a route tree that keeps its types: the build's strips them, and
      // without them every `createFileRoute` is a type error.
      typechecking = timer.step("typecheck", async (checking) => {
        const checked = fileBased
          ? await checking.step("route tree, with types", () =>
              node.generateRouteTree(root, sources, { types: true }),
            )
          : sources;
        return checking.step("typescript", async () => {
          // The build failed while the route tree was generated: no worker.
          if (typecheckStopped) {
            return { status: "failed", message: "The typecheck was stopped." };
          }
          const running = typecheckOffThread({ root, files: checked });
          cancelTypecheck = running.cancel;
          return running.result;
        });
      });
      // Read below, or not at all when the build fails first.
      typechecking.catch(() => {});
    }

    // The dependency layer: from what the project imports, of what it declares.
    const manifest: { dependencies?: Record<string, string> } = (() => {
      try {
        return JSON.parse(sources["package.json"] ?? "{}");
      } catch {
        return {};
      }
    })();
    const deps = node.layerDepsOf(manifest, sources);
    // The files those stylesheets point at -- a font package's `.woff2`s --
    // published with the site under the names their `url()`s now use.
    const dependencyAssets: Record<string, string> = {};
    const css = await timer.step("dependency css", () =>
      node.collectDependencyCss(
        root,
        node.cssSpecifiersOf(sources),
        dependencyAssets,
      ),
    );
    /*
     * There is no platform checkout here, so nothing can be PINNED to the
     * platform's copies and no built base layer can be read. What stands in
     * for both is what the platform says about its base set -- `base.pins`,
     * which refuses a layer carrying a pinned package at another version, and
     * `base.exports`, which the export audit reads. A platform that predates
     * them sends neither, and the layer builds unchecked, as it always did
     * here; that is worth a line in the log rather than silence.
     */
    if (deps.length > 0 && !target.base.pins) {
      warnings.push(
        "The platform did not say which versions its base layer carries, so " +
          "this build could not check that the project's TanStack and React " +
          "agree with them.",
      );
    }
    if (deps.length > 0 && !target.base.exports) {
      warnings.push(
        "The platform did not say what its base layer exports, so this build " +
          "could not check that the project's dependencies import only what it has.",
      );
    }
    /*
     * The layer content holds, when this one would be the same.
     *
     * Its `rev` is a digest of the built chunks, so comparing revs needs the
     * build -- which on a CI runner is most of a publish's build, and on
     * nearly every publish makes the layer content already has. The input key
     * is known before: the lockfile, the installed versions, the specifiers
     * and stylesheets, the base layer and the builder. The same key is the
     * same layer, and content's specifier map, stylesheets and server-only
     * list are what this build would have made.
     *
     * A builder from before the key has no `layerInputKey`, and builds.
     */
    const inputKey =
      deps.length > 0 && "layerInputKey" in node
        ? await timer.step("layer input key", () =>
            node.layerInputKey(root, deps, css, target.base),
          )
        : null;
    const heldRev = target.project.rev;
    const reused =
      inputKey !== null &&
      options.rebuildLayer !== true &&
      options.heldLayerKey === inputKey &&
      heldRev !== null &&
      heldRev !== "none"
        ? heldRev
        : null;
    log(
      reused !== null
        ? "Using the dependency layer content holds: nothing it is built from has changed"
        : "Building the dependency layer",
    );
    const layer = await timer.step("dependency layer", async (layering) => {
      if (reused !== null) {
        layering.note(
          `${deps.length} dependencies, not built: content holds the layer of these inputs`,
        );
        return null;
      }
      const built = await node.buildVendorLayer(root, deps, css, {
        base: target.base,
        resolvePlatformModule: () => null,
        baseLayerDir: null,
      });
      // Whether the build was needed: content names the layer it holds, and
      // a rev that matches it is a layer built only to be named.
      layering.note(
        `${deps.length} dependencies` +
          (built !== null && built.rev === target.project.rev
            ? ", content already held it"
            : ""),
      );
      return built;
    });

    /*
     * What the layer left out, and why. A dependency the layer could not build
     * is dropped rather than fatal -- a Vite plugin nobody imports, say -- and
     * one the app DOES import then fails the site build naming only the
     * specifier. The reason is what says whether to fix the import or the
     * package: an export the base layer does not have, most of all, which is a
     * version disagreement with the platform rather than a missing package.
     */
    // The project's own tanstack-build may predate both: then it said
    // nothing about either, as before.
    const unimported = new Set(
      "unimportedDependencies" in node
        ? node.unimportedDependencies(manifest, sources)
        : [],
    );
    for (const { specifier, reason } of layer?.skipped ?? []) {
      warnings.push(
        `${specifier} is not in the dependency layer: ${reason.replace(/\.$/, "")}` +
          (unimported.has(node.packageOf(specifier))
            ? `. Nothing in the project imports it, so the site does not need it to run: ` +
              `if it is a build tool or only used while building, move it to devDependencies.`
            : ""),
      );
    }
    const buildTools =
      "buildToolsInDependencies" in node
        ? node.buildToolsInDependencies(manifest, sources)
        : [];
    if (buildTools.length > 0) {
      warnings.push(
        `${buildTools.join(", ")} ${buildTools.length === 1 ? "is a build tool" : "are build tools"} ` +
          `in dependencies that nothing in the project imports, so ` +
          `${buildTools.length === 1 ? "it was" : "they were"} left out of the dependency layer. ` +
          `Move ${buildTools.length === 1 ? "it" : "them"} to devDependencies: ` +
          `dependencies are what the site needs to run.`,
      );
    }

    log("Building the site");
    /*
     * The project's copy of the splitter first, then the one beside this CLI
     * -- where a package manager puts an optional peer the project installed
     * but did not hoist. Neither is a build that does not split, which costs
     * size and not behaviour.
     */
    const splitter = await timer.step(
      "load route splitter",
      async () =>
        (await node.routeSplitter(root)) ??
        (typeof __dirname === "string"
          ? await node.routeSplitter(__dirname)
          : null),
    );
    if (splitter === null) {
      warnings.push(
        "Routes are not code-split: @tanstack/router-plugin is not installed.",
      );
    }
    const built = await timer.step("site", () =>
      builder.buildUserApp({
        files,
        // Content's half as it is, when that is the layer: it says what this
        // build would have said, from the build that made it.
        target: reused !== null ? target : targetWithLayer(target, layer),
        env: publicEnv(options.env ?? process.env),
        publicFiles: readPublicFiles(root),
        assets,
        dependencyAssets,
        // The project's own files, without the generated tree or the
        // stylesheets: what the next publish -- the Studio's included -- starts
        // from. See `storedSource`.
        projectSource,
        loadCssModule: node.cssModuleLoader(root),
        ...(splitter ? { routeSplitter: splitter } : {}),
        rsc: target.project.rsc,
      }),
    );
    const artifacts: PublishArtifact[] = await timer.step(
      "publish artifacts",
      () => builder.publishArtifacts(built, { projectSource }),
    );

    // Built; now the typecheck's answer, which may still be coming.
    const typecheck = await timer.step(
      "wait for typecheck",
      () => typechecking,
    );
    for (const line of typecheckReport(typecheck)) log(line);
    if (typecheck.status === "checked" && typecheck.result.errors.length > 0) {
      const count = typecheck.result.errors.length;
      return {
        status: "error",
        message:
          `Not published: ${count} type error${count === 1 ? "" : "s"}. ` +
          `Fix ${count === 1 ? "it" : "them"} and publish again, or publish ` +
          `without the check with --no-typecheck.`,
      };
    }

    const dir =
      options.outDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "val-publish-"));
    await timer.step("write artifacts", async (writing) => {
      writing.note(`${artifacts.length} artifacts`);
      for (const artifact of artifacts) {
        writeArtifact(dir, artifact.key, artifact.body);
      }
    });
    /*
     * The layer: sent when content does not hold this one, named when it
     * does. The rev is a digest of the built chunks, so "content has this" is
     * a fact rather than a hope.
     */
    let layerRev: string | null | undefined;
    if (reused !== null) layerRev = reused;
    else if (layer === null) layerRev = null;
    else if (layer.rev === target.project.rev) layerRev = layer.rev;
    else {
      await timer.step("write layer", async () =>
        writeArtifact(dir, "layer", zlib.gzipSync(JSON.stringify(layer))),
      );
    }

    return {
      status: "built",
      dir,
      buildHash: built.hash,
      linksOwnCss: built.linksOwnCss,
      ...(layerRev !== undefined ? { layerRev } : {}),
      baseRev: target.base.rev,
      // The key of the layer this names: the one built here, or the one
      // content holds because the keys matched. Not of no layer, nor of one
      // that could carry nothing.
      ...(inputKey !== null &&
      layerRev !== null &&
      (reused !== null || (layer !== null && layer.rev !== "none"))
        ? { layerInputKey: inputKey }
        : {}),
      warnings,
      typecheck,
    };
  } catch (e) {
    stopTypecheck();
    // Settled before the error goes back, so the timings say how long the
    // check ran rather than nothing. A stopped worker exits at once.
    await typechecking.catch(() => undefined);
    if (e instanceof node.PinSkewError) {
      return {
        status: "error",
        message: pinSkewAdvice(
          root,
          e.skew,
          target.base.rev,
          installCommand(root),
        ),
      };
    }
    return {
      status: "error",
      message: `The site could not be built: ${
        e instanceof Error ? e.message.split("\n")[0] : String(e)
      }`,
    };
  }
}

/** At most this many type errors are printed; the count says how many there were. */
const SHOWN_TYPE_ERRORS = 20;

/**
 * What `val publish` prints of the typecheck, as soon as it has run. Type
 * errors stop the publish (see `buildArtifacts`); a typecheck that could not
 * run, or packages whose types were not installed, are warnings.
 */
export function typecheckReport(typecheck: BuildTypecheck): string[] {
  switch (typecheck.status) {
    case "off":
      return [];
    case "skipped":
      return [`Not typechecked: ${typecheck.reason}.`];
    case "failed":
      return [
        `warn: the project could not be typechecked: ${typecheck.message}`,
      ];
    case "checked": {
      const { errors, missing } = typecheck.result;
      const lines: string[] = [];
      if (errors.length === 0) {
        lines.push("Typechecked: no type errors.");
      } else {
        lines.push(
          `${errors.length} type error${errors.length === 1 ? "" : "s"} (--no-typecheck publishes without the check):`,
        );
        for (const error of errors.slice(0, SHOWN_TYPE_ERRORS)) {
          const at =
            error.file === null
              ? error.tsconfig
              : `${error.file}${error.line !== null ? `:${error.line}:${error.column ?? 1}` : ""}`;
          lines.push(`  ${at} TS${error.code} ${error.message.split("\n")[0]}`);
        }
        if (errors.length > SHOWN_TYPE_ERRORS) {
          lines.push(`  and ${errors.length - SHOWN_TYPE_ERRORS} more`);
        }
      }
      if (missing.length > 0) {
        lines.push(
          `warn: the types of ${missing.length} package${missing.length === 1 ? " were" : "s were"} not installed, ` +
            `so errors about ${missing.length === 1 ? "it" : "them"} may be missing or wrong: ` +
            missing.map((pkg) => `${pkg.name}@${pkg.version}`).join(", "),
        );
      }
      return lines;
    }
  }
}
