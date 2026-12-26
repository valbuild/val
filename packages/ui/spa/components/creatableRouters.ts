import {
  ModuleFilePath,
  SerializedRecordSchema,
  SerializedSchema,
  mayAddEntries,
} from "@valbuild/core";
import {
  getPageRouterSourceFolder,
  getPatternFromModuleFilePath,
  RoutePattern,
  parseRoutePattern,
} from "@valbuild/shared/internal";
import { sameDeep, sameItems } from "../stores/react/useStoreValue";

/** The id `s.router(externalPageRouter, ...)` serializes to. */
const EXTERNAL_ROUTER_ID = "external-url-router";

/**
 * A router module an editor can create an entry in.
 */
export type CreatableRouter = {
  moduleFilePath: ModuleFilePath;
  /** Router id, e.g. `next-app-router`, `tanstack-router` or `external-url-router`. */
  routerId: string;
  /** Parsed pattern of the route, for the key inputs. */
  routePattern: RoutePattern[];
  /** Human-readable pattern, e.g. `/blogs/[blog]`. */
  patternString: string;
  /** Keys that already exist, so the form can refuse a duplicate. */
  existingKeys: string[];
  /** The router key schema's description, if it has one. */
  keyDescription?: string;
  /** The router's route parameter schemas, by name. See `AvailableRoute`. */
  routeParams?: Record<string, SerializedSchema>;
  /**
   * The URL schemes the router allows, where it narrowed them.
   *
   * Only the external router ever has this - `externalPageRouter({ schemes })`
   * serializes to `routerSchemes` - and absent means the wide default, not
   * "none allowed".
   */
  schemes?: string[];
  /**
   * Whether this person may add to it (`.readonly()`, `.allow()`). Only the
   * external router is ever listed with `false`: what its keys may be is asked
   * of it whether or not one can be added. A page router that takes no pages
   * is not listed.
   */
  canAdd: boolean;
};

function isRouterSchema(
  schema: SerializedSchema | undefined,
): schema is SerializedRecordSchema & { router: string } {
  return schema?.type === "record" && typeof schema.router === "string";
}

function patternStringOf(routePattern: RoutePattern[]): string {
  if (routePattern.length === 0) {
    return "/";
  }
  return routePattern
    .map((part) =>
      part.type === "literal"
        ? `/${part.name}`
        : part.type === "array-param"
          ? `/[...${part.paramName}]`
          : `/[${part.paramName}]`,
    )
    .join("");
}

/** Whether a router id is that of the external page router. */
export function isExternalRouter(routerId: string): boolean {
  return routerId === EXTERNAL_ROUTER_ID;
}

/**
 * The route pattern a router module serves, e.g. `/blogs/[blog]`.
 *
 * Exported because a key of a router record IS a route: anything that lets an
 * editor create one - the sitemap, a `s.route()` field, a `s.keyOf()` field
 * pointing at a router - needs the pattern to know which segments to ask for.
 */
export function routePatternOfRouterModule(
  moduleFilePath: ModuleFilePath,
): RoutePattern[] {
  return parseRoutePattern(routePatternSourceOf(moduleFilePath));
}

/**
 * A page-router module lives at the route it serves, so the route pattern is
 * the module path with the framework's file conventions stripped.
 *
 * `getPatternFromModuleFilePath` knows both sets of conventions; the fallback
 * is for a module that is under neither route folder, where stripping the Val
 * suffix is the most that can honestly be said about it.
 */
function routePatternSourceOf(moduleFilePath: ModuleFilePath): string {
  const srcFolder = getPageRouterSourceFolder(moduleFilePath);
  if (srcFolder) {
    return getPatternFromModuleFilePath(moduleFilePath, srcFolder);
  }
  return moduleFilePath.replace(/\.val\.[tj]sx?$/, "");
}

/**
 * Reads the routers out of the schemas and sources, split by kind.
 *
 * `schemas` as the person sees them (`AccessView.asSeenAll`): whether an entry
 * may be added is read off them.
 *
 * Pure, so it can be tested without a provider tree: `useCreatableRouters` is
 * only the memoised React wrapper around this.
 */
export function collectCreatableRouters(
  schemas: Record<ModuleFilePath, SerializedSchema>,
  sources: Record<ModuleFilePath, unknown>,
): { pageRouters: CreatableRouter[]; externalRouter: CreatableRouter | null } {
  const pageRouters: CreatableRouter[] = [];
  let externalRouter: CreatableRouter | null = null;
  for (const moduleFilePathS in schemas) {
    const moduleFilePath = moduleFilePathS as ModuleFilePath;
    const schema = schemas[moduleFilePath];
    if (!isRouterSchema(schema)) {
      continue;
    }
    const source = sources[moduleFilePath];
    const existingKeys =
      source && typeof source === "object" && !Array.isArray(source)
        ? Object.keys(source)
        : [];
    const routePattern = routePatternOfRouterModule(moduleFilePath);
    const entry: CreatableRouter = {
      moduleFilePath,
      routerId: schema.router,
      routePattern,
      patternString: patternStringOf(routePattern),
      existingKeys,
      keyDescription: schema.key?.description,
      ...(schema.params ? { routeParams: schema.params } : {}),
      ...(schema.routerSchemes ? { schemes: schema.routerSchemes } : {}),
      canAdd: mayAddEntries(schema),
    };
    if (isExternalRouter(schema.router)) {
      // At most one external router per project, as elsewhere in the studio.
      externalRouter = externalRouter ?? entry;
    } else if (entry.canAdd) {
      pageRouters.push(entry);
    }
  }
  pageRouters.sort((a, b) => a.patternString.localeCompare(b.patternString));
  return { pageRouters, externalRouter };
}

/** What {@link collectCreatableRouters} answers. */
export type CreatableRouters = {
  pageRouters: CreatableRouter[];
  externalRouter: CreatableRouter | null;
};

/** An answer of {@link keepCreatableRouters}, with what it was made of. */
export type KeptCreatableRouters = {
  schemas: Record<ModuleFilePath, SerializedSchema>;
  /** The source of each of `routerPaths`, in their order. */
  sources: unknown[];
  routers: CreatableRouters;
};

/**
 * {@link collectCreatableRouters}, with the answer before handed back while
 * it is the same one: for a reader that is asked on every source change in
 * the project and must not hand its own readers a new object for each.
 *
 * Not collected again while the schemas and every router's source are the
 * objects they were. BOTH: a router's key description, its parameters and
 * its schemes are read off the schemas, and code can change those and leave
 * every source as it was. And when they are collected again and say the same
 * -- a page being typed in is an entry of its router, so the router's source
 * is a new object for every write -- the routers before are the ones kept.
 */
export function keepCreatableRouters(
  previous: KeptCreatableRouters | null,
  schemas: Record<ModuleFilePath, SerializedSchema>,
  routerPaths: readonly ModuleFilePath[],
  sources: unknown[],
): KeptCreatableRouters {
  if (
    previous !== null &&
    previous.schemas === schemas &&
    sameItems(previous.sources, sources)
  ) {
    return previous;
  }
  const byModule: Record<ModuleFilePath, unknown> = {};
  routerPaths.forEach((moduleFilePath, index) => {
    byModule[moduleFilePath] = sources[index];
  });
  const routers = collectCreatableRouters(schemas, byModule);
  return {
    schemas,
    sources,
    routers:
      previous !== null && sameDeep(previous.routers, routers)
        ? previous.routers
        : routers,
  };
}
