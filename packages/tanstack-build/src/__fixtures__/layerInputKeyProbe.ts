/**
 * `layerInputKey` over throwaway projects, one input changed at a time. A
 * separate process for the reason `runProbe` gives: the node entry imports
 * rolldown, which is ESM-only.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import type { BuildTarget } from "../contract";
import { layerInputKey } from "../node/layerInputKey";

const BASE: BuildTarget["base"] = {
  rev: "base-rev-1",
  shellRev: "shell-1",
  rscShellRev: "rsc-shell-1",
  modules: { "@tanstack/react-router": "tanstack-react-router" },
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
  pins: { "@tanstack/react-router": "1.0.0" },
};

const DEPS = ["zod", "@scope/ui/button"];
const CSS = { "@scope/ui/style.css": ".button { color: red }" };

const pkg = (name: string, version: string) =>
  JSON.stringify({ name, version });

const PROJECT: Record<string, string> = {
  "package.json": JSON.stringify({ name: "fixture" }),
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\npackages:\n  zod@3.0.0: {}\n",
  "node_modules/zod/package.json": pkg("zod", "3.0.0"),
  "node_modules/@scope/ui/package.json": pkg("@scope/ui", "1.0.0"),
};

const made: string[] = [];

function project(files: Record<string, string | null> = {}, at = ""): string {
  const root = mkdtempSync(join(tmpdir(), "layer-input-key-"));
  made.push(root);
  const dir = join(root, at);
  for (const [name, text] of Object.entries({ ...PROJECT, ...files })) {
    if (text === null) continue;
    const file = join(name === "pnpm-lock.yaml" && at ? root : dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return dir;
}

const key = (
  dir: string,
  options: {
    deps?: string[];
    css?: Record<string, string>;
    base?: BuildTarget["base"];
  } = {},
) =>
  layerInputKey(
    dir,
    options.deps ?? DEPS,
    options.css ?? CSS,
    options.base ?? BASE,
  );

(async () => {
  try {
    const plain = project();

    // A package linked in rather than installed: a workspace package.
    const linked = project({ "node_modules/zod/package.json": null });
    const workspacePackage = join(dirname(linked), "zod-source");
    mkdirSync(workspacePackage, { recursive: true });
    writeFileSync(join(workspacePackage, "package.json"), pkg("zod", "3.0.0"));
    symlinkSync(workspacePackage, join(linked, "node_modules", "zod"), "dir");

    // pnpm's layout: node_modules/<name> links into node_modules/.pnpm.
    const pnpmLayout = project({ "node_modules/zod/package.json": null });
    const store = join(
      pnpmLayout,
      "node_modules/.pnpm/zod@3.0.0/node_modules/zod",
    );
    mkdirSync(store, { recursive: true });
    writeFileSync(join(store, "package.json"), pkg("zod", "3.0.0"));
    symlinkSync(store, join(pnpmLayout, "node_modules", "zod"), "dir");

    const result = {
      plain: await key(plain),
      again: await key(plain),
      elsewhere: await key(project()),
      depsInAnotherOrder: await key(plain, { deps: [...DEPS].reverse() }),
      otherShell: await key(plain, {
        base: { ...BASE, shellRev: "shell-2", rscShellRev: "rsc-shell-2" },
      }),
      otherLockfile: await key(
        project({
          "pnpm-lock.yaml":
            "lockfileVersion: '9.0'\npackages:\n  zod@3.1.0: {}\n",
        }),
      ),
      otherInstalledVersion: await key(
        project({ "node_modules/zod/package.json": pkg("zod", "3.1.0") }),
      ),
      anotherDependency: await key(plain, { deps: [...DEPS, "zod/mini"] }),
      otherCss: await key(plain, {
        css: { "@scope/ui/style.css": ".button { color: blue }" },
      }),
      otherBaseRev: await key(plain, { base: { ...BASE, rev: "base-rev-2" } }),
      otherPins: await key(plain, {
        base: { ...BASE, pins: { "@tanstack/react-router": "1.0.1" } },
      }),
      withPatch: await key(
        project({ "patches/zod+3.0.0.patch": "- a\n+ b\n" }),
      ),
      noLockfile: await key(project({ "pnpm-lock.yaml": null })),
      notInstalled: await key(
        project({ "node_modules/@scope/ui/package.json": null }),
      ),
      linked: await key(linked),
      pnpmLayout: await key(pnpmLayout),
      workspaceLockfile: await key(project({}, "apps/site")),
      noDependencies: await key(plain, { deps: [], css: {} }),
      // npm reads the shrinkwrap and ignores package-lock.json beside it.
      shrinkwrap: await key(
        project({
          "pnpm-lock.yaml": null,
          "package-lock.json": '{"lockfileVersion":3}',
          "npm-shrinkwrap.json": '{"lockfileVersion":3,"packages":{"a":1}}',
        }),
      ),
      shrinkwrapMoved: await key(
        project({
          "pnpm-lock.yaml": null,
          "package-lock.json": '{"lockfileVersion":3}',
          "npm-shrinkwrap.json": '{"lockfileVersion":3,"packages":{"a":2}}',
        }),
      ),
      packageLockMovedBesideShrinkwrap: await key(
        project({
          "pnpm-lock.yaml": null,
          "package-lock.json": '{"lockfileVersion":3,"packages":{"b":1}}',
          "npm-shrinkwrap.json": '{"lockfileVersion":3,"packages":{"a":1}}',
        }),
      ),
      // Resolved from a local directory, anywhere in the tree.
      pnpmFileDependency: await key(
        project({
          "pnpm-lock.yaml":
            "lockfileVersion: '9.0'\npackages:\n  local@file:../local:\n    resolution: {directory: ../local, type: directory}\n",
        }),
      ),
      pnpmInjected: await key(
        project({
          "pnpm-lock.yaml":
            "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependenciesMeta:\n      ui:\n        injected: true\n",
        }),
      ),
      npmFileDependency: await key(
        project({
          "pnpm-lock.yaml": null,
          "package-lock.json":
            '{"packages":{"node_modules/local":{"resolved":"file:../local"}}}',
        }),
      ),
      // Packages NAMED like a protocol are not one.
      lookAlikeNames: await key(
        project({
          "pnpm-lock.yaml":
            "lockfileVersion: '9.0'\npackages:\n  get-caller-file@2.0.5: {}\n  require-directory@2.1.1: {}\nsnapshots:\n  x:\n    dependencies:\n      get-caller-file: 2.0.5\n      require-directory: 2.1.1\n",
        }),
      ),
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    for (const dir of made) rmSync(dir, { recursive: true, force: true });
  }
})();
