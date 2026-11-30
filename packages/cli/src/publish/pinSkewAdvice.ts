import fs from "fs";
import path from "path";
import type { PinSkew } from "@valbuild/tanstack-build/node";

/**
 * What to change when a project's TanStack is not the platform's.
 *
 * `PinSkewError` is right about the cause and leaves the person to work out
 * the edit: which of the packages it names are in their `package.json`, which
 * came in through one that is, what version each has to be, and where an
 * override goes. Every one of those is something this side can read, so it is
 * worked out here and printed as the lines to paste.
 *
 * A package the project depends on directly is pinned in `package.json`, to
 * the exact version: a `^` is what let the install move past the platform in
 * the first place. One that only comes in through another is pinned with an
 * override -- in `pnpm-workspace.yaml` where the project has one, since pnpm
 * reads its settings there, and in `package.json`'s `pnpm` field otherwise.
 */
export function pinSkewAdvice(
  root: string,
  skew: ReadonlyArray<PinSkew>,
  baseRev: string,
  install: string,
): string {
  // One row per package, whatever versions the install found it at.
  const byName = new Map<string, { pinned: string; found: Set<string> }>();
  for (const entry of skew) {
    const row = byName.get(entry.name) ?? {
      pinned: entry.pinned,
      found: new Set<string>(),
    };
    row.found.add(entry.found);
    byName.set(entry.name, row);
  }
  const names = [...byName.keys()].sort();
  const direct = directDependencyNames(root);
  const inManifest = names.filter((name) => direct.has(name));
  // An override for every one that is not direct -- and for a direct one
  // found at more than one version too: pinning its own declaration moves
  // only the copy the project asks for, and another package's range can
  // still bring in the skewed one.
  const transitive = names.filter(
    (name) => !direct.has(name) || byName.get(name)!.found.size > 1,
  );
  const width = Math.max(...names.map((name) => name.length));

  const lines: string[] = [
    `The site could not be built: its TanStack packages are not the versions Val's hosting runs.`,
    ``,
    `Val's hosting serves every site with one shared copy of TanStack (base layer ${baseRev}),`,
    `so a site has to install exactly those versions. This one has:`,
    ``,
    ...names.map((name) => {
      const row = byName.get(name)!;
      return `  ${name.padEnd(width)}  ${[...row.found].join(", ")}  ->  ${row.pinned}`;
    }),
    ``,
    `To fix it:`,
  ];
  let step = 1;
  if (inManifest.length > 0) {
    lines.push(
      ``,
      `  ${step++}. In package.json, set these to the exact version (no ^):`,
      ``,
      ...inManifest.map(
        (name, i) =>
          `       "${name}": "${byName.get(name)!.pinned}"${i < inManifest.length - 1 ? "," : ""}`,
      ),
    );
  }
  if (transitive.length > 0) {
    const workspaceYaml = fs.existsSync(path.join(root, "pnpm-workspace.yaml"));
    if (workspaceYaml) {
      lines.push(
        ``,
        `  ${step++}. In pnpm-workspace.yaml, pin every copy, including the ones that come in through other packages:`,
        ``,
        `       overrides:`,
        ...transitive.map(
          (name) => `         "${name}": "${byName.get(name)!.pinned}"`,
        ),
      );
    } else {
      lines.push(
        ``,
        `  ${step++}. In package.json, pin every copy, including the ones that come in through other packages:`,
        ``,
        `       "pnpm": {`,
        `         "overrides": {`,
        ...transitive.map(
          (name, i) =>
            `           "${name}": "${byName.get(name)!.pinned}"${i < transitive.length - 1 ? "," : ""}`,
        ),
        `         }`,
        `       }`,
      );
    }
  }
  lines.push(
    ``,
    `  ${step}. Run "${install}", commit package.json and the lockfile, and publish again.`,
  );
  return lines.join("\n");
}

function directDependencyNames(root: string): Set<string> {
  const names = new Set<string>();
  let manifest: unknown;
  try {
    manifest = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8"),
    );
  } catch {
    return names;
  }
  if (typeof manifest !== "object" || manifest === null) return names;
  for (const group of [
    "dependencies",
    "devDependencies",
    "optionalDependencies",
  ]) {
    const deps: unknown = Reflect.get(manifest, group);
    if (typeof deps !== "object" || deps === null) continue;
    for (const name of Object.keys(deps)) names.add(name);
  }
  return names;
}
