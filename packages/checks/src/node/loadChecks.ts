import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { transform } from "sucrase";
import {
  collectChecks,
  type CheckDefinition,
  type SignInDefinition,
} from "../check";

/**
 * Finding and loading a project's `*.check.ts` files, on a developer's machine.
 *
 * A check file is the project's own code, at the trust level of its build, so
 * it is evaluated in this process (not a sandbox). It is transpiled with
 * sucrase, which strips types and turns `import` into `require`, and its
 * relative imports are loaded the same way, so a check can share a helper
 * with another check. Packages (`@valbuild/checks`, anything in
 * `node_modules`) are loaded with Node's own `require`, from the check file.
 * Path aliases from `tsconfig.json` are not followed.
 */

const CHECK_FILE = /\.check\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Directories a check never lives in, and that can be large. */
const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "test-results",
  "playwright-report",
]);

export function findCheckFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        // Dot directories are tools' (.git, .val, .next, .output, .tanstack).
        if (entry.name.startsWith(".") || SKIPPED_DIRS.has(entry.name)) {
          continue;
        }
        walk(path.join(dir, entry.name));
      } else if (entry.isFile() && CHECK_FILE.test(entry.name)) {
        found.push(path.join(dir, entry.name));
      }
    }
  };
  walk(root);
  return found.sort();
}

export type LoadedChecks = {
  checks: CheckDefinition[];
  signIns: SignInDefinition[];
  /** Everything wrong with the files, each a sentence naming the file. */
  problems: string[];
};

const RESOLVE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
];

function resolveLocal(fromDir: string, spec: string): string | null {
  const base = path.resolve(fromDir, spec);
  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = base + ext;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  // `./helpers.js` written for a `helpers.ts`, as TypeScript lets you.
  const withoutJs = base.replace(/\.(m|c)?js$/, "");
  if (withoutJs !== base) {
    for (const ext of [".ts", ".tsx", ".mts", ".cts"]) {
      if (fs.existsSync(withoutJs + ext)) return withoutJs + ext;
    }
  }
  for (const index of ["index.ts", "index.tsx", "index.js"]) {
    const candidate = path.join(base, index);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

type ModuleRecord = { exports: unknown };

function evaluateFile(
  absPath: string,
  cache: Map<string, ModuleRecord>,
): unknown {
  const cached = cache.get(absPath);
  if (cached) return cached.exports;
  const code = fs.readFileSync(absPath, "utf-8");
  if (absPath.endsWith(".json")) {
    const record: ModuleRecord = { exports: JSON.parse(code) };
    cache.set(absPath, record);
    return record.exports;
  }
  const jsx = /\.(tsx|jsx)$/.test(absPath);
  const typescript = /\.(ts|tsx|mts|cts)$/.test(absPath);
  const transforms: ("typescript" | "imports" | "jsx")[] = ["imports"];
  if (typescript) transforms.push("typescript");
  if (jsx) transforms.push("jsx");
  const compiled = transform(code, {
    transforms,
    filePath: absPath,
    production: true,
    jsxRuntime: "automatic",
  }).code;

  const record: ModuleRecord = { exports: {} };
  // Before evaluating, so an import cycle gets the partial exports, as Node's.
  cache.set(absPath, record);

  const realRequire = createRequire(absPath);
  const dir = path.dirname(absPath);
  const localRequire = (spec: string): unknown => {
    if (spec.startsWith(".") || path.isAbsolute(spec)) {
      const resolved = resolveLocal(dir, spec);
      if (!resolved) {
        throw new Error(`Cannot find "${spec}", imported from ${absPath}`);
      }
      if (resolved.includes(`${path.sep}node_modules${path.sep}`)) {
        return realRequire(resolved);
      }
      return evaluateFile(resolved, cache);
    }
    return realRequire(spec);
  };
  const wrapper = vm.runInThisContext(
    `(function (exports, require, module, __filename, __dirname) {${compiled}\n})`,
    { filename: absPath },
  );
  if (typeof wrapper !== "function") {
    throw new Error(`Could not evaluate ${absPath}`);
  }
  wrapper(record.exports, localRequire, record, absPath, dir);
  return record.exports;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Load the check files, collecting what they declare.
 *
 * Never throws for a problem in a file: a syntax error, an invalid option, two
 * checks with one name and a check naming a sign-in that does not exist all
 * come back as `problems`, so the caller can show every one of them at once.
 */
export function loadChecks(root: string, files: string[]): LoadedChecks {
  const checks: CheckDefinition[] = [];
  const signIns: SignInDefinition[] = [];
  const problems: string[] = [];
  const cache = new Map<string, ModuleRecord>();
  for (const file of files) {
    const relative = path.relative(root, file);
    try {
      const collected = collectChecks(relative, () => {
        evaluateFile(file, cache);
      });
      checks.push(...collected.checks);
      signIns.push(...collected.signIns);
    } catch (error) {
      problems.push(`${relative}: ${errorText(error)}`);
    }
  }

  const checkFiles = new Map<string, string | null>();
  for (const definition of checks) {
    const earlier = checkFiles.get(definition.name);
    if (earlier !== undefined) {
      problems.push(
        `Two checks are called "${definition.name}" (${earlier ?? "?"} and ${definition.file ?? "?"}). A check's name is how it is run and reported, so give each its own.`,
      );
    } else {
      checkFiles.set(definition.name, definition.file);
    }
  }
  const signInFiles = new Map<string, string | null>();
  for (const definition of signIns) {
    const earlier = signInFiles.get(definition.name);
    if (earlier !== undefined) {
      problems.push(
        `Two sign-ins are called "${definition.name}" (${earlier ?? "?"} and ${definition.file ?? "?"}). Give each its own name.`,
      );
    } else {
      signInFiles.set(definition.name, definition.file);
    }
  }
  for (const definition of checks) {
    const wanted = definition.options.signIn;
    if (wanted !== null && !signInFiles.has(wanted)) {
      const known = [...signInFiles.keys()];
      problems.push(
        `The check "${definition.name}" (${definition.file ?? "?"}) signs in as "${wanted}", and no signIn("${wanted}", ...) is declared.${
          known.length > 0
            ? ` The sign-ins there are: ${known.map((n) => `"${n}"`).join(", ")}.`
            : ""
        }`,
      );
    }
  }
  return { checks, signIns, problems };
}
