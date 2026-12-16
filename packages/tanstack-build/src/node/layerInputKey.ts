import { createHash } from "crypto";
import { readdir, readFile, realpath, stat } from "fs/promises";
import { dirname, join, sep } from "path";
import { VERSION as ROLLDOWN_VERSION } from "rolldown";
import type { BuildTarget } from "../contract";
import { canonicalJson } from "../inputId";
import { VERSION } from "../version";
import { packageOf } from "./vendorLayer";

/**
 * A dependency layer's NAME BY ITS INPUTS: a hash of everything
 * `buildVendorLayer` reads, so a publisher whose inputs match the layer
 * content already holds can name that layer instead of building it again.
 *
 * The layer's own `rev` is a digest of what came OUT, which is only known
 * after the build -- eight to thirteen seconds of it on a CI runner, for a
 * layer that is the same as last time on nearly every publish. This is known
 * before.
 *
 * What is in it:
 *
 * - this builder's version and rolldown's, either of which can emit
 *   different chunks from the same packages;
 * - the base half of the target, less the shell revisions (as
 *   `buildInputId`): its rev, specifier map, pins and exports decide what is
 *   externalised and what is refused;
 * - the specifiers the layer is built for, and the stylesheets it carries,
 *   by content;
 * - the lockfile, whole: the packages' contents are what it pins, transitive
 *   ones included;
 * - the version installed of each package a specifier names, in case
 *   node_modules was not installed from that lockfile;
 * - a `patches/` directory beside the project or its lockfile, which
 *   patch-package applies after the install and no lockfile records.
 *
 * `null`, so nothing is skipped, when one of them cannot be read: no
 * lockfile, a package that is not installed -- or one that is LINKED rather
 * than installed (a workspace package, `file:`, `link:`), whose files no
 * lockfile pins. Rebuilding is always correct; skipping is only correct when
 * every input is known.
 */
export async function layerInputKey(
  dir: string,
  deps: ReadonlyArray<string>,
  css: Readonly<Record<string, string>>,
  base: BuildTarget["base"],
): Promise<string | null> {
  const lockfile = await findLockfile(dir);
  if (lockfile === null) return null;
  const installed: Record<string, string> = {};
  for (const name of [...new Set(deps.map(packageOf))].sort()) {
    const version = await installedVersion(dir, name);
    if (version === null) return null;
    installed[name] = version;
  }
  const { shellRev: _shell, rscShellRev: _rscShell, ...baseInputs } = base;
  const record = {
    v: 1,
    builder: VERSION,
    rolldown: ROLLDOWN_VERSION,
    base: baseInputs,
    deps: [...deps].sort(),
    css: Object.fromEntries(
      Object.entries(css).map(([specifier, text]) => [specifier, sha256(text)]),
    ),
    lockfile: {
      name: lockfile.name,
      sha256: sha256(lockfile.bytes),
    },
    installed,
    patches: await patchDigests(dir, lockfile.dir),
  };
  return `l1-${sha256(canonicalJson(record)).slice(0, 32)}`;
}

/** Every package manager's, in the order a project is likelier to have. */
const LOCKFILES = [
  "pnpm-lock.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
];

/**
 * The lockfile that pins this project: its own, or a workspace root's above
 * it. The first directory up that has one, as each package manager looks.
 */
async function findLockfile(
  dir: string,
): Promise<{ name: string; dir: string; bytes: Buffer } | null> {
  let current = dir;
  for (;;) {
    for (const name of LOCKFILES) {
      const bytes = await readFile(join(current, name)).catch(() => null);
      if (bytes !== null) return { name, dir: current, bytes };
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * The version of `name` the layer would bundle: the first
 * `node_modules/<name>` up from the project, as Node resolves it. `null` when
 * it is not there, or when it resolves outside any `node_modules` -- a link
 * to a directory the lockfile does not pin.
 */
async function installedVersion(
  dir: string,
  name: string,
): Promise<string | null> {
  let current = dir;
  for (;;) {
    const candidate = join(current, "node_modules", name);
    const found = await stat(candidate).catch(() => null);
    if (found !== null) {
      const real = await realpath(candidate).catch(() => null);
      if (real === null || !real.includes(`${sep}node_modules${sep}`)) {
        return null;
      }
      const manifest = await readFile(join(real, "package.json"), "utf8")
        .then((text): unknown => JSON.parse(text))
        .catch(() => null);
      return typeof manifest === "object" &&
        manifest !== null &&
        "version" in manifest &&
        typeof manifest.version === "string"
        ? manifest.version
        : null;
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/**
 * The files of the project's `patches/`, and of its lockfile's directory's
 * when that is another, by content. Named relative to the directory, so the
 * key is the same in every checkout: a runner's path is not an input.
 */
async function patchDigests(
  project: string,
  lockfileDir: string,
): Promise<Record<string, string>> {
  const digests: Record<string, string> = {};
  const dirs: Array<[string, string]> = [["project", project]];
  if (lockfileDir !== project) dirs.push(["workspace", lockfileDir]);
  for (const [label, dir] of dirs) {
    const patches = join(dir, "patches");
    const names = await readdir(patches).catch((): string[] => []);
    for (const name of names.sort()) {
      const bytes = await readFile(join(patches, name)).catch(() => null);
      if (bytes !== null) digests[`${label}/${name}`] = sha256(bytes);
    }
  }
  return digests;
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}
