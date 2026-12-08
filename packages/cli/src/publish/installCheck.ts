import fs from "fs";
import path from "path";

/**
 * Whether `node_modules` is the install of the `package.json` beside it.
 *
 * `val publish` builds, typechecks and validates against what is INSTALLED,
 * not against what `package.json` asks for. After a `git pull` or a switch to
 * an update's branch that changed the dependencies, an install that was not
 * re-run is an older project than the one being published: the typecheck
 * reports errors that are not there, the layer is built from the old
 * versions, and every step after it is spent on the wrong project. So this is
 * asked first, and a stale install stops the publish before anything else
 * runs, naming the one command that fixes it.
 *
 * pnpm keeps a copy of the lockfile it last installed from at
 * `node_modules/.pnpm/lock.yaml`, with every direct dependency's specifier as
 * `package.json` had it then -- so a specifier that differs is a change that
 * was never installed. Without that file (npm, yarn, or a project inside a
 * workspace whose install is elsewhere), only a dependency that is missing
 * altogether can be told apart.
 */
export type StaleDependency = {
  name: string;
  /** What package.json asks for. */
  wanted: string;
  /** What the install was made for, or null when it is not installed. */
  installed: string | null;
};

export function staleInstall(root: string): StaleDependency[] {
  const manifest = readJson(path.join(root, "package.json"));
  if (manifest === null) return [];
  const wanted = directDependencies(manifest);
  if (wanted.size === 0) return [];

  const current = readText(
    path.join(root, "node_modules", ".pnpm", "lock.yaml"),
  );
  const installed = current === null ? null : rootImporterSpecifiers(current);

  const optional = optionalDependencyNames(manifest);
  const stale: StaleDependency[] = [];
  for (const [name, specifier] of wanted) {
    if (installed !== null) {
      const was = installed.get(name) ?? null;
      if (was !== specifier) {
        stale.push({ name, wanted: specifier, installed: was });
      }
    } else if (!optional.has(name) && !isInstalled(root, name)) {
      // An optional dependency can be absent from a good install: one for
      // another platform, or `--omit=optional`. Installing again does not
      // change that, so it is not a reason to stop.
      stale.push({ name, wanted: specifier, installed: null });
    }
  }
  return stale.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Whether `name` resolves from `root`, the way Node finds it: in
 * `node_modules` here or in any directory above. A workspace hoists its
 * dependencies to the top, and the build reads them there.
 */
function isInstalled(root: string, name: string): boolean {
  let dir = path.resolve(root);
  for (;;) {
    if (fs.existsSync(path.join(dir, "node_modules", name))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

function optionalDependencyNames(manifest: unknown): Set<string> {
  if (typeof manifest !== "object" || manifest === null) return new Set();
  const deps: unknown = Reflect.get(manifest, "optionalDependencies");
  if (typeof deps !== "object" || deps === null) return new Set();
  return new Set(Object.keys(deps));
}

/** The command that installs, for the package manager this project uses. */
export function installCommand(root: string): string {
  if (fs.existsSync(path.join(root, "pnpm-lock.yaml"))) return "pnpm install";
  if (fs.existsSync(path.join(root, "yarn.lock"))) return "yarn install";
  if (fs.existsSync(path.join(root, "bun.lock"))) return "bun install";
  if (fs.existsSync(path.join(root, "bun.lockb"))) return "bun install";
  return "npm install";
}

function directDependencies(manifest: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof manifest !== "object" || manifest === null) return out;
  for (const group of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
  ]) {
    const deps: unknown = Reflect.get(manifest, group);
    if (typeof deps !== "object" || deps === null) continue;
    for (const [name, specifier] of Object.entries(deps)) {
      if (typeof specifier === "string") out.set(name, specifier);
    }
  }
  return out;
}

/**
 * The specifiers pnpm recorded for the project's own importer (`.`), read
 * from a v6+ lockfile without a YAML parser: the shape is fixed and shallow.
 *
 *     importers:
 *       .:
 *         dependencies:
 *           '@scope/name':
 *             specifier: ^1.2.3
 *             version: 1.2.4
 *
 * Null when the file does not have that shape, which is "cannot tell" rather
 * than "nothing is installed".
 */
export function rootImporterSpecifiers(
  lockfile: string,
): Map<string, string> | null {
  const lines = lockfile.split(/\r?\n/);
  const start = lines.indexOf("importers:");
  if (start === -1) return null;
  const out = new Map<string, string>();
  let inRoot = false;
  let sawRoot = false;
  let current: string | null = null;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "") continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) break; // the next top-level key
    if (indent === 2) {
      inRoot = unquote(line.trim().replace(/:$/, "")) === ".";
      if (inRoot) sawRoot = true;
      current = null;
      continue;
    }
    if (!inRoot) continue;
    if (indent === 6) {
      current = unquote(line.trim().replace(/:$/, ""));
    } else if (indent === 8 && current !== null) {
      const match = /^specifier:\s*(.*)$/.exec(line.trim());
      if (match) out.set(current, unquote(match[1]!));
    }
  }
  return sawRoot ? out : null;
}

function unquote(text: string): string {
  const trimmed = text.trim();
  if (
    trimmed.length >= 2 &&
    (trimmed[0] === "'" || trimmed[0] === '"') &&
    trimmed[trimmed.length - 1] === trimmed[0]
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function readJson(file: string): unknown {
  const text = readText(file);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
