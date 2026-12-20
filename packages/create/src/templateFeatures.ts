/**
 * Taking optional features out of a project made from a template.
 *
 * A template is made with every feature switched on, and a project is made by
 * taking back the ones that were not wanted. What a feature is made of is the
 * template's to say, in `valbuild/templates`' catalog (`catalog.ts`), and it is
 * said declaratively, so the same removal runs the same wherever it runs: here
 * in `npm create @valbuild`, on the server that makes a project for
 * admin.val.build/new, or in a browser. Hence nothing from Node in this file:
 * a project is anything that lists, reads, writes and removes its files.
 *
 * Every removal is a whole file, a whole directory, a named dependency or
 * script, or a marked region — never a line matched by its shape:
 *
 * - `paths`: files, directories and globs (`*`, `**`) to delete;
 * - `dependencies` and `scripts`: dropped from package.json, and from
 *   `allowBuilds` in pnpm-workspace.yaml;
 * - `regions`: files with marked regions to cut. A region is every line from
 *   a `val:<id>:start` marker line to its `val:<id>:end` line, the marker
 *   alone on its line in the file's comment syntax (`// val:blog:start`,
 *   `{/* val:blog:start *\/}`, `<!-- val:blog:start -->`, `# val:blog:start`).
 *   Regions of different features nest; a line in two goes with either;
 * - `requires`: features this one cannot exist without, and is removed with.
 *
 * The reference implementation is `scripts/features.mjs` in
 * valbuild/templates, which checks its catalog with it on every push; this
 * one passes the same cases (`templateFeatures.test.ts`).
 */

/** What a project is, to a removal. Paths are relative, with forward slashes. */
export type ProjectFiles = {
  list(): string[];
  read(path: string): string | null;
  write(path: string, text: string): void;
  remove(path: string): void;
};

/** One optional feature, as the runner reads it. */
export type TemplateFeature = {
  id: string;
  name: string;
  description: string;
  removes: string;
  requires: string[];
  paths: string[];
  dependencies: string[];
  scripts: string[];
  regions: string[];
  /** Files written whole instead of deleted: `imageUploads`'s tools file. */
  replace: Record<string, string>;
};

/** What a removal did. */
export type RemovalResult = {
  /** The ids removed, those that required them included, in catalog order. */
  removed: string[];
  /** Ids asked for that the template does not have. Nothing is done for them. */
  unknown: string[];
  changed: string[];
  deleted: string[];
  /**
   * Whether the template's generated files (its `regenerate` step) must be
   * brought up to date: run its script where there is Node, or leave it to the
   * build.
   */
  regenerate: boolean;
  /** Regions that could not be cut; everything else was still removed. */
  problems: string[];
  /**
   * What `dropDependencies` would have taken out of package.json, left there
   * because it was off: nothing uses them any more.
   */
  keptDependencies: string[];
  keptScripts: string[];
};

export type RemovalOptions = {
  /**
   * Also take the removed features' `dependencies` and `scripts` out of
   * package.json (and `allowBuilds`). Off by default, so package.json and
   * pnpm-workspace.yaml stay exactly the template's: a host that reuses the
   * template's lockfile and installed dependencies while package.json matches
   * (the platform behind admin.val.build/new) keeps doing so, and what is left
   * is a few dependencies nothing imports, which cost nothing at run time.
   * `npm create @valbuild`, which installs fresh anyway, turns it on.
   */
  dropDependencies?: boolean;
};

const MARKER =
  /^\s*(?:\/\/|\{\/\*|\/\*|<!--|#)\s*val:([A-Za-z][\w-]*):(start|end)\s*(?:\*\/\}|\*\/|-->)?\s*\r?$/;

/**
 * What the image tools file becomes when image uploads are declined.
 *
 * Replaced whole rather than edited, so there is no partial state to get wrong,
 * and the file stays, with the way back written in it.
 */
export const IMAGE_TOOLS_OFF = `import type { ValToolImpl } from "@valbuild/mcp";

/**
 * Image uploads are off for this project.
 *
 * To turn them on, install \`sharp\` and replace this file with:
 *
 * \`\`\`ts
 * import { createValImageTools } from "@valbuild/mcp";
 * import { sharpImageProcessor } from "@valbuild/mcp/sharp";
 * import sharp from "sharp";
 *
 * export const valImageTools = createValImageTools(sharpImageProcessor(sharp));
 * \`\`\`
 *
 * \`sharp\` is a separate install because it ships a compiled binary per
 * platform, and Val does not put one in every project that installs it.
 */
export const valImageTools: ValToolImpl[] = [];
`;

/** The catalog's `features` of one template, as far as removing them goes. */
export type FeaturesInput = {
  mcp?: { paths: string[]; dependencies: string[]; docs: string[] };
  imageUploads?: { file: string; dependencies: string[] };
  /** Every other feature, by id, in catalog order. */
  removable?: Omit<TemplateFeature, "replace">[];
};

/** Every optional feature of a template, in one shape. */
export function featuresOf(features: FeaturesInput): TemplateFeature[] {
  const out: TemplateFeature[] = (features.removable ?? []).map((feature) => ({
    ...feature,
    replace: {},
  }));
  if (features.mcp) {
    out.push({
      id: "mcp",
      name: "MCP",
      description: "",
      removes: "",
      requires: [],
      // The image tools file goes with the endpoint even where the catalog
      // names it only under `imageUploads`: left behind, it imports packages
      // that go with MCP.
      paths: [
        ...features.mcp.paths,
        ...(features.imageUploads ? [features.imageUploads.file] : []),
      ],
      dependencies: features.mcp.dependencies,
      scripts: [],
      regions: features.mcp.docs,
      replace: {},
    });
  }
  if (features.imageUploads) {
    out.push({
      id: "imageUploads",
      name: "Image uploads",
      description: "",
      removes: "",
      requires: ["mcp"],
      paths: [],
      dependencies: features.imageUploads.dependencies,
      scripts: [],
      regions: [],
      replace: { [features.imageUploads.file]: IMAGE_TOOLS_OFF },
    });
  }
  return out;
}

/** The features that go when `ids` do: those, and all that require them. */
export function resolveRemoval(
  features: TemplateFeature[],
  ids: string[],
): { ids: string[]; unknown: string[] } {
  const known = new Set(features.map((feature) => feature.id));
  const unknown = ids.filter((id) => !known.has(id));
  const removed = new Set(ids.filter((id) => known.has(id)));
  let grew = true;
  while (grew) {
    grew = false;
    for (const feature of features) {
      if (
        !removed.has(feature.id) &&
        feature.requires.some((id) => removed.has(id))
      ) {
        removed.add(feature.id);
        grew = true;
      }
    }
  }
  return {
    ids: features.map((feature) => feature.id).filter((id) => removed.has(id)),
    unknown,
  };
}

/** `*` within a path segment, `**` across them. */
export function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^$()|[\]\\{}]/g, "\\$&")
    .replace(/\*\*\//g, "\u0000")
    .replace(/\*\*/g, "\u0001")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]")
    // The placeholders are swapped back with split/join rather than a regex:
    // a control character in a regex literal is a lint error (no-control-regex).
    .split("\u0000")
    .join("(?:.*/)?")
    .split("\u0001")
    .join(".*");
  return new RegExp(`^${escaped}$`);
}

/** The files `entry` names: itself, everything under it, or a glob's matches. */
export function filesMatching(files: string[], entry: string): string[] {
  if (/[*?]/.test(entry)) {
    const pattern = globToRegExp(entry);
    return files.filter((file) => pattern.test(file));
  }
  return files.filter((file) => file === entry || file.startsWith(`${entry}/`));
}

/**
 * Cut the regions of `ids` out of a text.
 *
 * Markers that do not pair up leave the text as it was, with a problem: a
 * region that cannot be told apart from the rest is not cut at a guess.
 */
export function cutRegions(
  text: string,
  ids: Iterable<string>,
): { text: string; cut: boolean; problems: string[] } {
  const removed = new Set(ids);
  const lines = text.split("\n");
  const open: string[] = [];
  const problems: string[] = [];
  const keep: string[] = [];
  let cutting = false;
  let blankBeforeCut = false;
  lines.forEach((line, index) => {
    const marker = MARKER.exec(line);
    let drop = open.some((id) => removed.has(id));
    if (marker) {
      const id = marker[1];
      if (marker[2] === "start") {
        if (open.includes(id)) {
          problems.push(`line ${index + 1}: val:${id}:start inside itself`);
        }
        open.push(id);
      } else {
        const top = open[open.length - 1];
        if (top !== id) {
          problems.push(
            `line ${index + 1}: val:${id}:end ${top === undefined ? "with nothing open" : `closes val:${top}`}`,
          );
        }
        const at = open.lastIndexOf(id);
        if (at !== -1) open.splice(at, 1);
      }
      drop = drop || removed.has(id);
    }
    if (drop) {
      if (!cutting) {
        cutting = true;
        blankBeforeCut =
          keep.length === 0 || keep[keep.length - 1].trim() === "";
      }
      return;
    }
    if (cutting) {
      cutting = false;
      // A cut between two blank lines leaves one.
      if (blankBeforeCut && line.trim() === "") return;
    }
    keep.push(line);
  });
  if (open.length > 0) {
    problems.push(`val:${open.join(", val:")} never ends`);
  }
  if (problems.length > 0) return { text, cut: false, problems };
  while (
    keep.length > 1 &&
    keep[keep.length - 1] === "" &&
    keep[keep.length - 2].trim() === ""
  ) {
    keep.pop();
  }
  const next = keep.join("\n");
  return { text: next, cut: next !== text, problems };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** package.json without the named dependencies and scripts. */
function editPackageJson(
  text: string,
  dependencies: string[],
  scripts: string[],
): string {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) return text;
  const pkg: Record<string, unknown> = { ...parsed };
  for (const block of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const deps = pkg[block];
    if (isRecord(deps)) {
      const remaining = { ...deps };
      for (const name of dependencies) delete remaining[name];
      pkg[block] = remaining;
    }
  }
  if (isRecord(pkg.scripts)) {
    const remaining = { ...pkg.scripts };
    for (const name of scripts) delete remaining[name];
    pkg.scripts = remaining;
  }
  // pnpm before 11 read its build allowlist here.
  if (isRecord(pkg.pnpm) && Array.isArray(pkg.pnpm.onlyBuiltDependencies)) {
    pkg.pnpm = {
      ...pkg.pnpm,
      onlyBuiltDependencies: pkg.pnpm.onlyBuiltDependencies.filter(
        (name: unknown) =>
          typeof name !== "string" || !dependencies.includes(name),
      ),
    };
  }
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

/** pnpm 11's `allowBuilds`, edited as lines so the rest stays as written. */
function editWorkspace(text: string, dependencies: string[]): string {
  let inAllowBuilds = false;
  return text
    .split("\n")
    .filter((line) => {
      if (/^\S/.test(line)) {
        inAllowBuilds = line.startsWith("allowBuilds:");
        return true;
      }
      if (!inAllowBuilds) return true;
      const entry = /^\s+["']?([^"':]+)["']?\s*:/.exec(line);
      return !(entry && dependencies.includes(entry[1]));
    })
    .join("\n");
}

/**
 * Take features out of a project.
 *
 * `ids` are feature ids from the template's catalog entry; the features that
 * require them go too. `regenerate` is the template's `regenerate` step, if it
 * has one: only whether it is there matters here.
 */
export function removeFeatures(
  project: ProjectFiles,
  template: { features: FeaturesInput; regenerate?: unknown },
  ids: string[],
  options: RemovalOptions = {},
): RemovalResult {
  const dropDependencies = options.dropDependencies === true;
  const all = featuresOf(template.features);
  const { ids: removedIds, unknown } = resolveRemoval(all, ids);
  const features = all.filter((feature) => removedIds.includes(feature.id));
  const result: RemovalResult = {
    removed: removedIds,
    unknown,
    changed: [],
    deleted: [],
    regenerate: false,
    problems: [],
    keptDependencies: [],
    keptScripts: [],
  };
  if (features.length === 0) return result;
  const removedSet = new Set(removedIds);
  const files = project.list();

  const doomed = new Set<string>();
  for (const feature of features) {
    for (const entry of feature.paths) {
      for (const file of filesMatching(files, entry)) doomed.add(file);
    }
  }

  const changed = new Set<string>();
  for (const file of new Set(features.flatMap((feature) => feature.regions))) {
    if (doomed.has(file)) continue;
    const text = project.read(file);
    if (text === null) continue;
    const cut = cutRegions(text, removedSet);
    for (const problem of cut.problems) {
      result.problems.push(`${file}: ${problem}`);
    }
    if (cut.cut) {
      project.write(file, cut.text);
      changed.add(file);
    }
  }

  for (const feature of features) {
    for (const [file, text] of Object.entries(feature.replace)) {
      if (doomed.has(file) || project.read(file) === null) continue;
      project.write(file, text);
      changed.add(file);
    }
  }

  const dependencies = [
    ...new Set(features.flatMap((feature) => feature.dependencies)),
  ];
  const scripts = [...new Set(features.flatMap((feature) => feature.scripts))];
  if (!dropDependencies) {
    result.keptDependencies = dependencies;
    result.keptScripts = scripts;
  } else if (dependencies.length > 0 || scripts.length > 0) {
    const pkg = project.read("package.json");
    if (pkg !== null) {
      let next = pkg;
      try {
        next = editPackageJson(pkg, dependencies, scripts);
      } catch {
        result.problems.push("package.json: not JSON, left as it was");
      }
      if (next !== pkg) {
        project.write("package.json", next);
        changed.add("package.json");
      }
    }
    const workspace = project.read("pnpm-workspace.yaml");
    if (workspace !== null && dependencies.length > 0) {
      const next = editWorkspace(workspace, dependencies);
      if (next !== workspace) {
        project.write("pnpm-workspace.yaml", next);
        changed.add("pnpm-workspace.yaml");
      }
    }
  }

  const deleted = [...doomed].sort();
  for (const file of deleted) project.remove(file);

  result.deleted = deleted;
  result.changed = [...changed].filter((file) => !doomed.has(file)).sort();
  result.regenerate =
    template.regenerate !== undefined &&
    (result.deleted.length > 0 || result.changed.length > 0);
  return result;
}

/** A project held in memory, for a browser, a server or a test. */
export function memoryProject(
  files: Map<string, string> | Record<string, string>,
): ProjectFiles & { files: Map<string, string> } {
  const map = files instanceof Map ? files : new Map(Object.entries(files));
  return {
    files: map,
    list: () => [...map.keys()].sort(),
    read: (file) => map.get(file) ?? null,
    write: (file, text) => {
      map.set(file, text);
    },
    remove: (file) => {
      map.delete(file);
    },
  };
}
