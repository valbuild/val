import {
  Internal,
  missingDeclaredKeys,
  resolveSettingsModule,
  type Json,
  type ModuleFilePath,
  type SerializedSchema,
  type SourcePath,
  type ValidationError,
  type ValidationFix,
} from "@valbuild/core";
import { externalReferenceOf } from "./externalReferences";
import {
  filterRoutesByPatterns,
  validateRoutePatterns,
  type SerializedRegExpPattern,
} from "./routeValidation";

export type SchemaSourceSnapshot = {
  schemas: Record<ModuleFilePath, SerializedSchema>;
  sources: Record<ModuleFilePath, Json>;
};

const TYPE_ERROR_MESSAGE = `This is most likely a Val version mismatch or Val bug.`;

export type RouteInfo = {
  route: string;
  moduleFilePath: ModuleFilePath;
};

export function getRoutesWithModulePaths(
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): RouteInfo[] {
  const routeMap = new Map<string, ModuleFilePath>();

  for (const moduleFilePathS in schemas) {
    const moduleFilePath = moduleFilePathS as ModuleFilePath;
    const schema = schemas[moduleFilePath];
    const source = sources[moduleFilePath];

    if (
      schema &&
      schema.type === "record" &&
      schema.router &&
      source &&
      typeof source === "object" &&
      !Array.isArray(source)
    ) {
      for (const key in source) {
        if (!routeMap.has(key)) {
          routeMap.set(key, moduleFilePath);
        }
      }
    }
  }

  const routes: RouteInfo[] = Array.from(routeMap.entries()).map(
    ([route, moduleFilePath]) => ({ route, moduleFilePath }),
  );
  return routes.sort((a, b) => a.route.localeCompare(b.route));
}

export function getRoutesOf(
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, Json>,
): string[] {
  return getRoutesWithModulePaths(schemas, sources).map((r) => r.route);
}

// GPT generated levenshtein distance algorithm
export const levenshtein = (a: string, b: string): number => {
  const [m, n] = [a.length, b.length];
  if (!m || !n) return Math.max(m, n);

  const dp = Array.from({ length: m + 1 }, (_, i) => i);

  for (let j = 1; j <= n; j++) {
    let prev = dp[0];
    dp[0] = j;

    for (let i = 1; i <= m; i++) {
      const temp = dp[i];
      dp[i] =
        a[i - 1] === b[j - 1]
          ? prev
          : Math.min(prev + 1, dp[i - 1] + 1, dp[i] + 1);
      prev = temp;
    }
  }

  return dp[m];
};

export function findSimilar(
  key: string,
  targets: string[],
): { target: string; distance: number }[] {
  return targets
    .map((target) => ({ target, distance: levenshtein(key, target) }))
    .sort((a, b) => a.distance - b.distance);
}

type CheckResult = { error: false } | { error: true; message: string };

/**
 * The record a `keyof:check-keys` error resolves against — the value and the
 * schema at the error's `sourcePath`.
 *
 * Exported for the one consumer that has to know what a resolution DEPENDED
 * on rather than what it concluded: `ValidationStore` re-reads the keys here
 * to decide whether a change to the referenced module can have moved the
 * answer. Keep this and {@link checkKeyIsValid} reading the same record, or the
 * store will invalidate on one record and the resolution answer from another.
 */
export function getKeyOfRecordAt(
  sourcePath: SourcePath,
  snapshot: SchemaSourceSnapshot,
): { source: unknown; schema: SerializedSchema | undefined } {
  const [moduleFilePath, modulePath] =
    Internal.splitModuleFilePathAndModulePath(sourcePath);
  const moduleSource = snapshot.sources[moduleFilePath];
  const moduleSchema = snapshot.schemas[moduleFilePath];
  if (!moduleSchema || moduleSource === undefined) {
    return { source: undefined, schema: undefined };
  }
  if (!modulePath) {
    return { source: moduleSource, schema: moduleSchema };
  }
  // Walk both schema and source. This intentionally only follows the
  // patterns produced by keyOf().sourcePath — typically a top-level record or
  // an object property pointing at a record. The walk is best-effort and
  // returns undefined source on any mismatch.
  let source: unknown = moduleSource;
  let schema: SerializedSchema | undefined = moduleSchema;
  for (const part of Internal.splitModulePath(modulePath)) {
    if (
      source &&
      typeof source === "object" &&
      !Array.isArray(source) &&
      part in source
    ) {
      source = (source as Record<string, unknown>)[part];
    } else {
      source = undefined;
    }
    if (schema && schema.type === "object" && schema.items[part]) {
      schema = schema.items[part];
    } else if (schema && schema.type === "record") {
      schema = schema.item;
    } else {
      schema = undefined;
    }
  }
  return { source, schema };
}

function checkKeyIsValid(
  key: string,
  sourcePath: SourcePath,
  snapshot: SchemaSourceSnapshot,
): CheckResult {
  const { source: keyOfModuleSource, schema: keyOfModuleSchema } =
    getKeyOfRecordAt(sourcePath, snapshot);

  if (keyOfModuleSchema && keyOfModuleSchema.type !== "record") {
    return {
      error: true,
      message: `Expected key at ${sourcePath} to be of type 'record'`,
    };
  }
  if (
    keyOfModuleSource &&
    typeof keyOfModuleSource === "object" &&
    !Array.isArray(keyOfModuleSource) &&
    key in keyOfModuleSource
  ) {
    return { error: false };
  }
  if (
    !keyOfModuleSource ||
    typeof keyOfModuleSource !== "object" ||
    Array.isArray(keyOfModuleSource)
  ) {
    return {
      error: true,
      message: `Expected ${sourcePath} to be a truthy object`,
    };
  }
  const alternatives = findSimilar(
    key,
    Object.keys(keyOfModuleSource as Record<string, unknown>),
  );
  if (alternatives.length === 0) {
    return {
      error: true,
      message: `Key '${key}' does not exist in ${sourcePath}.`,
    };
  }
  return {
    error: true,
    message: `Key '${key}' does not exist in ${sourcePath}. Closest match: '${alternatives[0].target}'. Other similar: ${alternatives
      .slice(1, 4)
      .map((a) => `'${a.target}'`)
      .join(", ")}${alternatives.length > 4 ? ", ..." : ""}`,
  };
}

function checkRouteIsValid(
  route: string,
  includePattern: SerializedRegExpPattern | undefined,
  excludePattern: SerializedRegExpPattern | undefined,
  snapshot: SchemaSourceSnapshot,
): CheckResult {
  const routerModules: Record<string, string[]> = {};
  for (const moduleFilePathS in snapshot.schemas) {
    const moduleFilePath = moduleFilePathS as ModuleFilePath;
    const schema = snapshot.schemas[moduleFilePath];
    if (schema?.type === "record" && schema.router) {
      const source = snapshot.sources[moduleFilePath];
      if (source && typeof source === "object" && !Array.isArray(source)) {
        routerModules[moduleFilePath] = Object.keys(
          source as Record<string, unknown>,
        );
      }
    }
  }

  const moduleEntries = Object.entries(routerModules);
  let foundInModule: string | null = null;
  for (const [moduleFilePath, routes] of moduleEntries) {
    if (routes.includes(route)) {
      foundInModule = moduleFilePath;
      break;
    }
  }

  if (!foundInModule) {
    // Two modules can list the same URL; suggest it once.
    let allRoutes = [...new Set(moduleEntries.flatMap(([, routes]) => routes))];
    const externalHint = externalRouteHint(
      route,
      includePattern,
      excludePattern,
      snapshot,
    );
    if (allRoutes.length === 0) {
      return {
        error: true,
        message: `Route '${route}' could not be validated: No router modules found in the project. Use s.record(...).router(...) to define router modules.${
          externalHint === null ? "" : ` ${externalHint}`
        }`,
      };
    }
    allRoutes = filterRoutesByPatterns(
      allRoutes,
      includePattern,
      excludePattern,
    );
    // A URL with a scheme is an external link, and the closest PAGE route to
    // `mailto:post@example.com` is a different thing altogether: suggesting it
    // sends whoever reads this (an editor, or the assistant) to link the wrong
    // page. Compare like with like. Only on a scheme, though: `om-oss` is far
    // more likely `/om-oss` with its slash forgotten than a URL elsewhere, so
    // a scheme-less route keeps its page suggestions.
    if (Internal.schemeOf(route) !== null) {
      allRoutes = allRoutes.filter(
        (candidate) => Internal.schemeOf(candidate) !== null,
      );
    }
    const alternatives = findSimilar(route, allRoutes);
    return {
      error: true,
      message: `Route '${route}' does not exist in any router module. ${
        alternatives.length > 0
          ? `Closest match: '${alternatives[0].target}'. Other similar: ${alternatives
              .slice(1, 4)
              .map((a) => `'${a.target}'`)
              .join(", ")}${alternatives.length > 4 ? ", ..." : ""}`
          : "No similar routes found."
      }${externalHint === null ? "" : ` ${externalHint}`}`,
    };
  }

  const patternValidation = validateRoutePatterns(
    route,
    includePattern,
    excludePattern,
  );
  if (!patternValidation.valid) {
    return { error: true, message: patternValidation.message };
  }
  return { error: false };
}

const EXTERNAL_URL_ROUTER_ID = "external-url-router";

/**
 * Whether a route is written as a link to somewhere else rather than as a
 * page of this site. Page routes start with `/`; anything else is either a URL
 * with a scheme or someone's attempt at one (`www.example.com`).
 */
function isMeantAsExternalUrl(route: string): boolean {
  return !route.startsWith("/");
}

/**
 * What to do about a link to an external URL that no router lists, or null
 * when the route is a page of this site.
 *
 * A link (`s.route()`, and richtext's `a: true`) can only point at a key of a
 * router module, and for a URL elsewhere that is a module on
 * `externalPageRouter`. So `mailto:post@example.com` IS a valid link — once it
 * has been added there. The bare "does not exist" message left that step out,
 * and the assistant read it as "mailto links are not supported" and gave up on
 * the link. Say the step, and name the module it happens in.
 */
function externalRouteHint(
  route: string,
  includePattern: SerializedRegExpPattern | undefined,
  excludePattern: SerializedRegExpPattern | undefined,
  snapshot: SchemaSourceSnapshot,
): string | null {
  if (!isMeantAsExternalUrl(route)) {
    return null;
  }
  const rejection = Internal.rejectScheme(route);
  if (rejection !== null && rejection.reason === "unsafe") {
    return Internal.describeSchemeRejection(rejection);
  }
  // Adding the URL to a router helps nothing when this link field would refuse
  // it anyway.
  const patternValidation = validateRoutePatterns(
    route,
    includePattern,
    excludePattern,
  );
  if (!patternValidation.valid) {
    return `This field does not accept it either: ${patternValidation.message}`;
  }

  const externalModules: { path: ModuleFilePath; schemes?: string[] }[] = [];
  for (const moduleFilePathS in snapshot.schemas) {
    const moduleFilePath = moduleFilePathS as ModuleFilePath;
    const schema = snapshot.schemas[moduleFilePath];
    if (schema?.type === "record" && schema.router === EXTERNAL_URL_ROUTER_ID) {
      externalModules.push({
        path: moduleFilePath,
        ...(schema.routerSchemes ? { schemes: schema.routerSchemes } : {}),
      });
    }
  }
  externalModules.sort((a, b) => a.path.localeCompare(b.path));

  if (rejection !== null && rejection.reason === "no-scheme") {
    const where =
      externalModules.length > 0
        ? ` and be added as a key in ${externalModules[0].path}`
        : "";
    return `If this is meant as a link to another site, it must start with a scheme, like https:// or mailto:,${where}.`;
  }

  if (externalModules.length === 0) {
    return `No module lists external URLs. To link to '${route}', create a module with s.router(externalPageRouter, item) and add '${route}' as a key in it.`;
  }

  const accepting = externalModules.filter(
    (module) =>
      Internal.rejectScheme(
        route,
        module.schemes ? { schemes: module.schemes } : {},
      ) === null,
  );
  if (accepting.length === 0) {
    const scheme = Internal.schemeOf(route);
    return `None of the modules that list external URLs allow "${scheme}:" (${externalModules
      .map(
        (module) =>
          `${module.path} allows ${(module.schemes ?? []).join(", ")}`,
      )
      .join("; ")}).`;
  }
  if (accepting.length === 1) {
    return `External URLs are listed in ${accepting[0].path}: add '${route}' as a key there, then link to it.`;
  }
  return `External URLs are listed in ${accepting
    .map((module) => module.path)
    .join(", ")}: add '${route}' as a key in one of them, then link to it.`;
}

/**
 * The languages the project declares, from its settings module.
 *
 * Empty where there is no settings module, no `locales` section, or nothing in
 * it — all of which mean the same thing: this project has not said it is
 * translated.
 */
export function declaredLocales(snapshot: SchemaSourceSnapshot): string[] {
  const { moduleFilePath } = resolveSettingsModule(snapshot.schemas);
  if (moduleFilePath === null) {
    return [];
  }
  const source = snapshot.sources[moduleFilePath];
  if (typeof source !== "object" || source === null || Array.isArray(source)) {
    return [];
  }
  const locales = (source as Record<string, Json>)["locales"];
  if (
    typeof locales !== "object" ||
    locales === null ||
    Array.isArray(locales)
  ) {
    return [];
  }
  const available = (locales as Record<string, Json>)["available"];
  if (!Array.isArray(available)) {
    return [];
  }
  return available.filter((tag): tag is string => typeof tag === "string");
}

export type ResolvedFix =
  | { status: "resolved" }
  | { status: "remaining"; error: ValidationError };

/**
 * The fixes {@link resolveSchemaSourceFixForError} answers for.
 *
 * A marker error carrying one of these is NOT a message: it says "ask the whole
 * project about this" and carries the value to ask with, because the schema
 * that raised it can only see its own module. Left unresolved, what a user sees
 * is the marker's own placeholder text — "should typically be processed by Val
 * internally … version mismatch" — which is alarming and says nothing.
 *
 * A list rather than a check per call site: every caller that resolves some of
 * these has to resolve all of them, and the two that leaked did so by adding a
 * fix here and not to a condition somewhere else.
 */
export const SCHEMA_SOURCE_FIXES: ValidationFix[] = [
  "keyof:check-keys",
  "image:check-gallery",
  "file:check-gallery",
  "video:check-gallery",
  "router:check-route",
  "locale:check-locale",
  "router:check-locale-param",
  "record:fill-keys",
];

/** Whether an error is a marker only the whole project can answer. */
export function isSchemaSourceFixError(error: ValidationError): boolean {
  return (error.fixes ?? []).some((fix) => SCHEMA_SOURCE_FIXES.includes(fix));
}

/**
 * The record a `keyof:check-keys` error resolves against -- or a gallery
 * marker's (`image:check-gallery` and the rest): its gallery module -- or null
 * for any other error, including a malformed marker, which
 * {@link resolveSchemaSourceFixForError} reports and this has nothing to say
 * about.
 *
 * For a consumer that needs to know what the resolution READS, not what it
 * concludes: `ValidationStore` keeps this per validated module, so that a change
 * to the referenced record can invalidate the module holding the reference.
 */
export function keyOfRecordPath(error: ValidationError): SourcePath | null {
  // A gallery-backed field's marker reads its gallery the same way: the
  // record whose keys say whether the field's path is there.
  const gallery = Internal.media.galleryMarkerOf(error);
  if (gallery !== null) {
    return gallery.gallery as SourcePath;
  }
  if (!(error.fixes ?? []).includes("keyof:check-keys")) {
    return null;
  }
  const value = error.value;
  if (!value || typeof value !== "object") {
    return null;
  }
  const sourcePath = (value as { sourcePath?: unknown }).sourcePath;
  return typeof sourcePath === "string" ? (sourcePath as SourcePath) : null;
}

/**
 * Resolves a single marker error (see {@link SCHEMA_SOURCE_FIXES}) against the
 * given schema/source snapshot. Returns:
 *   - null if the error is not one of these fixes (caller should pass through)
 *   - { status: "resolved" } if the reference is valid (drop error)
 *   - { status: "remaining"; error } if invalid (rewritten error to surface)
 */
export function resolveSchemaSourceFixForError(
  error: ValidationError,
  snapshot: SchemaSourceSnapshot,
): ResolvedFix | null {
  const fixes = error.fixes ?? [];
  const gallery = Internal.media.galleryMarkerOf(error);
  if (gallery !== null) {
    // The gallery as it is now -- with what a pending change, a save in a
    // proposal or a content-only publish added -- not as the schema was built.
    const entries = getKeyOfRecordAt(
      gallery.gallery as SourcePath,
      snapshot,
    ).source;
    const has =
      typeof entries === "object" &&
      entries !== null &&
      !Array.isArray(entries) &&
      Internal.media.galleryKeyOf(gallery.path, (key) => key in entries) !==
        null;
    if (has) {
      return { status: "resolved" };
    }
    return {
      status: "remaining",
      error: { ...error, value: gallery.source, fixes: undefined },
    };
  }
  if (
    fixes.includes("image:check-gallery") ||
    fixes.includes("file:check-gallery") ||
    fixes.includes("video:check-gallery")
  ) {
    return {
      status: "remaining",
      error: {
        ...error,
        message: `${error.message} The gallery could not be read from this error. ${TYPE_ERROR_MESSAGE}`,
        typeError: true,
        fixes: undefined,
      },
    };
  }
  if (externalReferenceOf(error, snapshot.schemas) !== null) {
    // The entries are in a store, and this has only the project's Source. A
    // caller that can ask the store has (`settleExternalReferences`), so no
    // marker is left here; one that cannot (the CLI, an editor's language
    // server) has nothing to say about it, and must not say it is missing.
    return { status: "resolved" };
  }
  if (fixes.includes("keyof:check-keys")) {
    if (!error.value) {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Could not find a value for keyOf. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    if (typeof error.value !== "object") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected keyOf validation error to have a 'value' property of type 'object'. Found: ${typeof error.value}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const valueObj = error.value as { key?: unknown; sourcePath?: unknown };
    const key = valueObj.key;
    const valueSourcePath = valueObj.sourcePath;
    if (typeof key !== "string") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected keyOf validation error 'value' to have property 'key' of type 'string'. Found: ${typeof key}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    if (typeof valueSourcePath !== "string") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected keyOf validation error 'value' to have property 'sourcePath' of type 'string'. Found: ${typeof valueSourcePath}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const res = checkKeyIsValid(key, valueSourcePath as SourcePath, snapshot);
    if (res.error) {
      return {
        status: "remaining",
        error: { ...error, message: res.message, fixes: undefined },
      };
    }
    return { status: "resolved" };
  }

  if (fixes.includes("locale:check-locale")) {
    const value = error.value;
    if (typeof value !== "object" || value === null) {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected locale validation error to have a 'value' object. Found: ${typeof value}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const { locale } = value as { locale?: unknown };
    if (typeof locale !== "string") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected locale validation error 'value' to have property 'locale' of type 'string'. Found: ${typeof locale}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const available = declaredLocales(snapshot);
    if (available.length === 0) {
      return {
        status: "remaining",
        error: {
          ...error,
          // The project has not said it is translated, so the value is not
          // wrong so much as premature — and the fix is in another file.
          message: `This project has no languages. Declare them under 'locales.available' in the settings module before using s.locale().`,
          fixes: undefined,
        },
      };
    }
    if (available.includes(locale)) {
      return { status: "resolved" };
    }
    return {
      status: "remaining",
      error: {
        ...error,
        message: `'${locale}' is not one of this project's languages: ${available
          .map((each) => `'${each}'`)
          .join(", ")}`,
        fixes: undefined,
      },
    };
  }

  if (fixes.includes("router:check-locale-param")) {
    const value = error.value;
    const { name, segment } =
      typeof value === "object" && value !== null
        ? (value as { name?: unknown; segment?: unknown })
        : {};
    if (typeof name !== "string" || typeof segment !== "string") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected route locale parameter validation error to have a 'value' with 'name' and 'segment'. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    // A project that declares no languages is not translated, and a
    // `[locale]` segment there is the app's own business.
    if (declaredLocales(snapshot).length === 0) {
      return { status: "resolved" };
    }
    return {
      status: "remaining",
      error: {
        ...error,
        message: `This route has a '${name}' segment (${segment}), but nothing says which of the project's languages it can be, so its pages are not in any language and '/xx/…' validates. Give the parameter a locale schema: s.router(router, { ${name}: urlLocale, … }, item), where urlLocale is an s.enum(…).locales({ … }) or s.locale(). If '${name}' is not a language here, give it a schema of its own instead, e.g. { ${name}: s.enum(…) }.`,
        fixes: undefined,
      },
    };
  }

  if (fixes.includes("record:fill-keys")) {
    const value = error.value;
    if (typeof value !== "object" || value === null) {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected record key validation error to have a 'value' object. Found: ${typeof value}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const { present, declared } = value as {
      present?: unknown;
      declared?: unknown;
    };
    if (!Array.isArray(present)) {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected record key validation error 'value' to have property 'present' of type 'array'. Found: ${typeof present}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const presentKeys = present.filter(
      (key): key is string => typeof key === "string",
    );
    // A literal union brought its keys along; a locale record left them to be
    // read out of the settings module, which is the whole reason this check is
    // resolved here rather than in the schema.
    const declaredKeys = Array.isArray(declared)
      ? declared.filter((key): key is string => typeof key === "string")
      : declaredLocales(snapshot);
    if (declaredKeys.length === 0) {
      // A locale record on a project that has declared no languages. There is
      // nothing to require, and the locale field's own check already says the
      // project has not declared any — saying it twice on one record would not
      // add anything.
      return { status: "resolved" };
    }
    const missing = missingDeclaredKeys(declaredKeys, presentKeys);
    if (missing.length === 0) {
      return { status: "resolved" };
    }
    return {
      status: "remaining",
      error: {
        ...error,
        message: `Missing ${missing.length === 1 ? "key" : "keys"}: ${missing
          .map((each) => `'${each}'`)
          .join(
            ", ",
          )}. This record's keys are declared by its schema, so every one of them is an entry — an entry nobody has written yet is null, not absent.`,
        value: { missing, declared: declaredKeys },
        fixes: undefined,
      },
    };
  }

  if (fixes.includes("router:check-route")) {
    if (!error.value) {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Could not find a value for route. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    if (typeof error.value !== "object") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected route validation error to have a 'value' property of type 'object'. Found: ${typeof error.value}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const valueObj = error.value as {
      route?: unknown;
      include?: unknown;
      exclude?: unknown;
    };
    const route = valueObj.route;
    if (typeof route !== "string") {
      return {
        status: "remaining",
        error: {
          ...error,
          message: `Expected route validation error 'value' to have property 'route' of type 'string'. Found: ${typeof route}. ${TYPE_ERROR_MESSAGE}`,
          typeError: true,
          fixes: undefined,
        },
      };
    }
    const include = asRegExpPattern(valueObj.include);
    const exclude = asRegExpPattern(valueObj.exclude);
    const res = checkRouteIsValid(route, include, exclude, snapshot);
    if (res.error) {
      return {
        status: "remaining",
        error: { ...error, message: res.message, fixes: undefined },
      };
    }
    return { status: "resolved" };
  }

  return null;
}

function asRegExpPattern(value: unknown): SerializedRegExpPattern | undefined {
  if (
    value &&
    typeof value === "object" &&
    "source" in value &&
    "flags" in value &&
    typeof (value as { source: unknown }).source === "string" &&
    typeof (value as { flags: unknown }).flags === "string"
  ) {
    return value as SerializedRegExpPattern;
  }
  return undefined;
}

/**
 * Apply schema/source fix resolution across a map of validation errors.
 *
 * Errors carrying one of {@link SCHEMA_SOURCE_FIXES} are resolved against the
 * in-memory schema/source snapshot — valid references drop the error, invalid
 * ones are rewritten with a "did you mean…" message and have their `fixes`
 * cleared (so downstream code reports them as plain validation errors).
 * All other errors pass through untouched.
 *
 * Source paths with no remaining errors are removed from the result.
 */
export function resolveSchemaSourceFixes(
  validationErrors: Record<SourcePath, ValidationError[]>,
  snapshot: SchemaSourceSnapshot,
): Record<SourcePath, ValidationError[]> {
  const result: Record<SourcePath, ValidationError[]> = {};
  for (const sourcePathS in validationErrors) {
    const sourcePath = sourcePathS as SourcePath;
    const remaining: ValidationError[] = [];
    for (const error of validationErrors[sourcePath]) {
      const resolved = resolveSchemaSourceFixForError(error, snapshot);
      if (resolved === null) {
        remaining.push(error);
      } else if (resolved.status === "remaining") {
        remaining.push(resolved.error);
      }
    }
    if (remaining.length > 0) {
      result[sourcePath] = remaining;
    }
  }
  return result;
}
