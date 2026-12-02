import type { FeaturesInput, TemplateFeature } from "./templateFeatures";

/**
 * A template's `features` as `catalog.json` in valbuild/templates writes them
 * (`features.mcp`, `features.imageUploads`, `features.blog`, …), turned into
 * what `removeFeatures` takes. Nothing from Node, so it is exported with the
 * removal (`@valbuild/create/templateFeatures`): whatever reads the catalog —
 * `npm create`, the server behind admin.val.build/new, a builder in a browser —
 * converts it the same way, and refuses the same malformed entries.
 *
 * `error` completes "template X has …", e.g. "an invalid mcp feature".
 */
export function featuresFromCatalog(
  raw: unknown,
): { ok: true; features: FeaturesInput } | { ok: false; error: string } {
  // Absent is "no optional features". Present and not an object is a mistake,
  // and reading it as absent would make `--no-mcp` silently remove nothing.
  if (raw !== undefined && !isRecord(raw)) {
    return { ok: false, error: "an invalid features value" };
  }
  const rawFeatures = isRecord(raw) ? raw : {};
  const features: FeaturesInput = {};
  const removable: Omit<TemplateFeature, "replace">[] = [];
  if (rawFeatures.mcp !== undefined) {
    const mcp = rawFeatures.mcp;
    if (
      !isRecord(mcp) ||
      !isPathList(mcp.paths) ||
      !isStringList(mcp.dependencies) ||
      !isPathList(mcp.docs)
    ) {
      return { ok: false, error: "an invalid mcp feature" };
    }
    features.mcp = {
      paths: mcp.paths,
      dependencies: mcp.dependencies,
      docs: mcp.docs,
    };
  }
  if (rawFeatures.imageUploads !== undefined) {
    const imageUploads = rawFeatures.imageUploads;
    if (
      !isRecord(imageUploads) ||
      !isSafeRelativePath(imageUploads.file) ||
      !isStringList(imageUploads.dependencies)
    ) {
      return { ok: false, error: "an invalid imageUploads feature" };
    }
    if (features.mcp === undefined) {
      return {
        ok: false,
        error: "image uploads without the MCP endpoint that serves them",
      };
    }
    features.imageUploads = {
      file: imageUploads.file,
      dependencies: imageUploads.dependencies,
    };
  }
  for (const [featureId, entry] of Object.entries(rawFeatures)) {
    if (featureId === "mcp" || featureId === "imageUploads") continue;
    const parsed = parseRemovable(featureId, entry);
    if (parsed === null) {
      return { ok: false, error: `an invalid ${featureId} feature` };
    }
    removable.push(parsed);
  }
  if (removable.length > 0) {
    features.removable = removable;
  }
  const ids = new Set([
    ...removable.map((feature) => feature.id),
    ...(features.mcp ? ["mcp"] : []),
    ...(features.imageUploads ? ["imageUploads"] : []),
  ]);
  for (const feature of removable) {
    const missing = feature.requires.find((id) => !ids.has(id));
    if (missing !== undefined) {
      return {
        ok: false,
        error: `a ${feature.id} feature that requires ${missing}, which it does not have`,
      };
    }
  }
  return { ok: true, features };
}

/**
 * One of the features described only by what removing it takes: no code here
 * knows what it is, so a newer catalog adds one with no release of this
 * package. Strict about what is deleted (every path inside the project), as
 * for the others.
 */
function parseRemovable(
  id: string,
  raw: unknown,
): Omit<TemplateFeature, "replace"> | null {
  if (!/^[a-z][a-zA-Z0-9]*$/.test(id) || !isRecord(raw)) return null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const list = (value: unknown) => (value === undefined ? [] : value);
  const paths = list(raw.paths);
  const regions = list(raw.regions);
  const dependencies = list(raw.dependencies);
  const scripts = list(raw.scripts);
  const requires = list(raw.requires);
  if (
    !isGlobList(paths) ||
    !isPathList(regions) ||
    !isStringList(dependencies) ||
    !isStringList(scripts) ||
    !isStringList(requires)
  ) {
    return null;
  }
  return {
    id,
    name: text(raw.name) || id,
    description: text(raw.description),
    removes: text(raw.removes),
    requires,
    paths,
    dependencies,
    scripts,
    regions,
  };
}

/** Paths that may hold `*`: still relative, still inside the project. */
function isGlobList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        isSafeRelativePath(item) &&
        // A glob of everything is not a feature.
        !/^\*\*?(\/|$)/.test(item),
    )
  );
}

/**
 * A path these may delete: relative, forward slashes, and never climbing out of
 * the project it is resolved against.
 */
export function isSafeRelativePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.includes("\\") &&
    !/^[a-zA-Z]:/.test(value) &&
    // `.` too, not only `..`: `src/.` resolves to `src`, and a bare `.` to the
    // project itself, which a feature removal would then delete whole.
    !value
      .split("/")
      .some((segment) => segment === ".." || segment === "." || segment === "")
  );
}

export function isPathList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isSafeRelativePath);
}

export function isStringList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
