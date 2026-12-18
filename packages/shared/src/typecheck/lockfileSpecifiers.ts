import { parseAllDocuments } from "yaml";

/**
 * Whether a `pnpm-lock.yaml` was made from these `package.json` files: the
 * question `pnpm install --frozen-lockfile` asks first, and refuses with
 * `ERR_PNPM_OUTDATED_LOCKFILE` when the answer is no.
 *
 * Asked before a lockfile is sent anywhere it will be installed from, so that
 * a pair that does not belong together -- a site's recorded lockfile beside a
 * `package.json` written since by something that did not record one -- is
 * found by name, rather than as an install that fails on Val Build.
 *
 * Only what pnpm compares by default is compared: each importer's direct
 * dependencies and the range each is asked for at. A lockfile this cannot
 * read is not called a mismatch: it says nothing either way.
 */

const SECTIONS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
] as const;

/** The sections in the order pnpm merges a manifest's: the last one wins. */
const MANIFEST_ORDER = [
  "devDependencies",
  "dependencies",
  "optionalDependencies",
] as const;

/** One direct dependency a lockfile and its package.json disagree about. */
export type SpecifierMismatch = {
  /** The importer, as the lockfile names it: `.` is the root. */
  importer: string;
  name: string;
  /** `null`: not there. */
  lockfile: string | null;
  manifest: string | null;
};

export type LockfileMatch =
  | { matches: true }
  | { matches: false; mismatched: SpecifierMismatch[] }
  /** The lockfile or a package.json could not be read. */
  | { matches: "unknown"; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The package.json that an importer of the lockfile is. */
export function packageJsonPathOf(importer: string): string {
  return importer === "." ? "package.json" : `${importer}/package.json`;
}

type Read<T> = { ok: true; value: T } | { ok: false; error: string };

function manifestSpecifiers(text: string): Read<Record<string, string>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!isRecord(parsed)) return { ok: false, error: "not an object" };
  // As pnpm reads a manifest: `{ ...devDependencies, ...dependencies,
  // ...optionalDependencies }`, so a later section's range wins.
  const out: Record<string, string> = {};
  for (const section of MANIFEST_ORDER) {
    const deps = parsed[section];
    if (!isRecord(deps)) continue;
    for (const [name, range] of Object.entries(deps)) {
      if (typeof range === "string") out[name] = range;
    }
  }
  return { ok: true, value: out };
}

function lockfileImporters(
  text: string,
): Read<Record<string, Record<string, string>>> {
  let document: unknown;
  try {
    // Failsafe: every scalar is the text pnpm wrote, so `specifier: 4` is "4".
    const documents = parseAllDocuments(text, { schema: "failsafe" });
    const last = Array.isArray(documents)
      ? documents[documents.length - 1]
      : undefined;
    if (last === undefined || last.errors.length > 0) {
      return { ok: false, error: "not YAML" };
    }
    document = last.toJS();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!isRecord(document) || !isRecord(document["importers"])) {
    return { ok: false, error: "no importers" };
  }
  const importers: Record<string, Record<string, string>> = {};
  for (const [importer, snapshot] of Object.entries(document["importers"])) {
    if (!isRecord(snapshot)) continue;
    const specifiers: Record<string, string> = {};
    for (const section of SECTIONS) {
      const deps = snapshot[section];
      if (!isRecord(deps)) continue;
      for (const [name, entry] of Object.entries(deps)) {
        if (!isRecord(entry)) continue;
        const specifier = entry["specifier"];
        if (typeof specifier === "string" && specifiers[name] === undefined) {
          specifiers[name] = specifier;
        }
      }
    }
    importers[importer] = specifiers;
  }
  return { ok: true, value: importers };
}

/**
 * Compare `lockfile` with the `package.json` files among `files` (paths
 * relative to the project root, no leading slash). An importer whose
 * package.json is not among them is not compared, nor is a package.json the
 * lockfile has no importer for, except the root's: a lockfile always has one.
 */
export function lockfileMatches(
  lockfile: string,
  files: Record<string, string>,
): LockfileMatch {
  const importers = lockfileImporters(lockfile);
  if (!importers.ok) return { matches: "unknown", reason: importers.error };
  const read = importers.value;
  const mismatched: SpecifierMismatch[] = [];
  const names = new Set(Object.keys(read));
  if (files["package.json"] !== undefined) names.add(".");
  for (const importer of [...names].sort()) {
    const text = files[packageJsonPathOf(importer)];
    if (text === undefined) continue;
    const manifest = manifestSpecifiers(text);
    if (!manifest.ok) {
      return {
        matches: "unknown",
        reason: `${packageJsonPathOf(importer)}: ${manifest.error}`,
      };
    }
    const wanted = manifest.value;
    const locked = read[importer] ?? {};
    const all = new Set([...Object.keys(wanted), ...Object.keys(locked)]);
    for (const name of [...all].sort()) {
      const inLockfile = locked[name] ?? null;
      const inManifest = wanted[name] ?? null;
      if (inLockfile !== inManifest) {
        mismatched.push({
          importer,
          name,
          lockfile: inLockfile,
          manifest: inManifest,
        });
      }
    }
  }
  return mismatched.length === 0
    ? { matches: true }
    : { matches: false, mismatched };
}
