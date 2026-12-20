import {
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "fs";
import { dirname, join, relative, resolve, sep } from "path";
import type { CatalogFeatures } from "./catalog";
import { removeFeatures, type ProjectFiles } from "./templateFeatures";

/**
 * Turning the two optional parts of the template off.
 *
 * The template is downloaded whole and with everything switched on, and this
 * takes back what the answers said no to. That direction is deliberate: a
 * template that is complete is one a person can clone directly and run, and it
 * is one repository rather than a set of fragments that only assemble
 * correctly here. The cost is that every removal below has to be exact, which
 * is why each one is a whole file, a whole directory, a named dependency or a
 * marked region — never a line matched by shape. The removal itself is
 * `templateFeatures.ts`, which runs anywhere; this is it on a directory.
 */

export type Features = {
  /** Serve Val's content tools over MCP, so coding agents can edit content. */
  mcp: boolean;
  /** Let those agents upload images. Needs `sharp`, and needs `mcp`. */
  imageUploads: boolean;
};

/**
 * Take the declined features out of a freshly downloaded template.
 *
 * WHAT to take out is the template's to say, in the catalog (`catalog.ts`):
 * the template knows which of its files serve MCP, and this package would be
 * wrong the first time one moved. Each path there has already been checked to
 * stay inside the project.
 *
 * Best effort by design: a template that has moved on and no longer has one of
 * these files should not fail a project's creation over it, and everything
 * removed here is additive to a project that works without it.
 *
 * `without` are further features to remove by id (`--without blog,docs`), for
 * the templates that have them.
 *
 * Returns whether anything was removed, which is what decides whether the
 * template's generated files have to be brought up to date afterwards.
 */
export function applyFeatures(
  projectPath: string,
  features: Features,
  available: CatalogFeatures,
  without: string[] = [],
): boolean {
  const ids = [
    ...without,
    ...(available.mcp !== undefined && !features.mcp ? ["mcp"] : []),
    ...(available.imageUploads !== undefined && !features.imageUploads
      ? ["imageUploads"]
      : []),
  ];
  if (ids.length === 0) {
    return false;
  }
  // Dependencies too: this project is installed fresh just after, so there
  // is no lockfile or cached install to keep matching, and `sharp` in
  // particular is a compiled binary not worth downloading for nothing.
  const result = removeFeatures(
    directoryProject(projectPath),
    { features: available },
    ids,
    { dropDependencies: true },
  );
  return result.deleted.length > 0 || result.changed.length > 0;
}

/**
 * A project on disk, for `removeFeatures`.
 *
 * Removing a file also removes the directories it leaves empty, because they
 * are part of what the feature was: `src/app/api/mcp` is the only thing in
 * `src/app/api` in a Next template, and a project with an empty `api` folder
 * looks like something was half-deleted. Never above the project itself, and
 * never a path outside it. A file that cannot be read, written or removed is
 * skipped rather than failing the creation.
 */
export function directoryProject(projectPath: string): ProjectFiles {
  const root = resolve(projectPath);
  const inside = (file: string): string | null => {
    const full = resolve(root, file);
    return full.startsWith(root + sep) ? full : null;
  };
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else out.push(relative(root, full).split(sep).join("/"));
    }
    return out;
  };
  return {
    list: () => {
      try {
        return walk(root).sort();
      } catch {
        return [];
      }
    },
    read: (file) => {
      const full = inside(file);
      if (full === null) return null;
      try {
        return readFileSync(full, "utf-8");
      } catch {
        return null;
      }
    },
    write: (file, text) => {
      const full = inside(file);
      if (full === null) return;
      try {
        writeFileSync(full, text, "utf-8");
      } catch {
        // Not worth failing the whole creation over.
      }
    },
    remove: (file) => {
      const full = inside(file);
      if (full === null) return;
      try {
        rmSync(full, { recursive: true, force: true });
      } catch {
        return;
      }
      let parent = dirname(full);
      while (parent !== root && parent.startsWith(root + sep)) {
        try {
          if (readdirSync(parent).length > 0) return;
          rmdirSync(parent);
        } catch {
          return;
        }
        parent = dirname(parent);
      }
    },
  };
}
