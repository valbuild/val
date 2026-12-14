import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { BrowserType } from "playwright";
import type { ChecksRuntime } from "../expect";

/**
 * The developer's own Playwright, found from the project.
 *
 * A peer dependency, not ours: nothing in Val ships a browser. So it is
 * resolved from the project's root, as the project's own code would resolve
 * it, and a project without it gets the one command that installs it.
 */

export type LoadedPlaywright = {
  chromium: BrowserType;
  expect: ChecksRuntime["expect"];
  /** Where it was found, for the curious. */
  version: string | null;
};

export type PlaywrightLookup =
  | { status: "found"; playwright: LoadedPlaywright }
  | {
      status: "missing";
      /** The command that installs it, for this project's package manager. */
      installCommand: string;
      message: string;
    };

type PackageManager = "pnpm" | "yarn" | "bun" | "npm";

/** Which package manager the project uses, by its lockfile. */
export function detectPackageManager(root: string): PackageManager {
  let dir = path.resolve(root);
  for (;;) {
    if (fs.existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm";
    if (fs.existsSync(path.join(dir, "yarn.lock"))) return "yarn";
    if (
      fs.existsSync(path.join(dir, "bun.lockb")) ||
      fs.existsSync(path.join(dir, "bun.lock"))
    ) {
      return "bun";
    }
    if (fs.existsSync(path.join(dir, "package-lock.json"))) return "npm";
    const parent = path.dirname(dir);
    if (parent === dir) return "npm";
    dir = parent;
  }
}

/** The command that installs Playwright and its Chromium in this project. */
export function playwrightInstallCommand(root: string): string {
  switch (detectPackageManager(root)) {
    case "pnpm":
      return "pnpm add -D playwright && pnpm exec playwright install chromium";
    case "yarn":
      return "yarn add -D playwright && yarn playwright install chromium";
    case "bun":
      return "bun add -d playwright && bunx playwright install chromium";
    case "npm":
      return "npm install -D playwright && npx playwright install chromium";
  }
}

function isBrowserTypeModule(
  value: unknown,
): value is { chromium: BrowserType } {
  return (
    typeof value === "object" &&
    value !== null &&
    "chromium" in value &&
    typeof value.chromium === "object" &&
    value.chromium !== null &&
    "launch" in value.chromium &&
    typeof value.chromium.launch === "function"
  );
}

function isExpectModule(
  value: unknown,
): value is { expect: ChecksRuntime["expect"] } {
  // `playwright/test` exports `test`, a function, with `expect` on it.
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    "expect" in value &&
    typeof value.expect === "function"
  );
}

function versionOf(load: NodeJS.Require, name: string): string | null {
  try {
    const pkg: unknown = load(`${name}/package.json`);
    return typeof pkg === "object" &&
      pkg !== null &&
      "version" in pkg &&
      typeof pkg.version === "string"
      ? pkg.version
      : null;
  } catch {
    return null;
  }
}

/**
 * `playwright` from the project, or through its `@playwright/test`, which
 * depends on it.
 */
export function findPlaywright(root: string): PlaywrightLookup {
  const fromRoot = createRequire(path.join(path.resolve(root), "package.json"));
  const candidates: NodeJS.Require[] = [fromRoot];
  try {
    const testPackage = fromRoot.resolve("@playwright/test/package.json");
    candidates.push(createRequire(testPackage));
  } catch {
    // no @playwright/test
  }
  for (const load of candidates) {
    let lib: unknown;
    let test: unknown;
    try {
      lib = load("playwright");
      test = load("playwright/test");
    } catch {
      continue;
    }
    if (isBrowserTypeModule(lib) && isExpectModule(test)) {
      return {
        status: "found",
        playwright: {
          chromium: lib.chromium,
          expect: test.expect,
          version: versionOf(load, "playwright"),
        },
      };
    }
  }
  const installCommand = playwrightInstallCommand(root);
  return {
    status: "missing",
    installCommand,
    message: `Checks run in your own Playwright, and this project does not have it. Install it with:\n\n  ${installCommand}`,
  };
}

/** Whether a launch failed because the browser itself is not installed. */
export function isMissingBrowserError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Executable doesn't exist|playwright install/i.test(message);
}
