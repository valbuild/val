import {
  isPageRouter,
  type Json,
  type SerializedSchema,
  type ValConfig,
} from "@valbuild/core";

/**
 * What `checks.pages` in `val.config.ts` needs from the project: the config's
 * patterns, and every page router's keys to resolve a `/blog/*` against.
 *
 * One function, called by everything that runs checks for a Val project:
 * `val check` (from the modules it evaluates), and the local Studio and the
 * MCP tool `run_checks` (from the server's own sources). The shape is
 * `@valbuild/checks/node`'s `ChecksPagesInput`, written out here so this
 * package does not import that one where it does not run checks.
 */
export type ChecksPagesConfig = {
  patterns: string[];
  routers: { module: string; keys: string[] }[];
  failOnConsole?: boolean | { allow: RegExp[] };
};

/** The keys of each page router, in module order and source order. */
export function pageRouterKeys(
  serializedSchemas: Record<string, SerializedSchema>,
  sources: Record<string, Json>,
): { module: string; keys: string[] }[] {
  const routers: { module: string; keys: string[] }[] = [];
  for (const [moduleFilePath, schema] of Object.entries(serializedSchemas)) {
    if (
      schema.type !== "record" ||
      typeof schema.router !== "string" ||
      !isPageRouter(schema.router)
    ) {
      continue;
    }
    const source = sources[moduleFilePath];
    if (
      typeof source !== "object" ||
      source === null ||
      Array.isArray(source)
    ) {
      continue;
    }
    routers.push({ module: moduleFilePath, keys: Object.keys(source) });
  }
  return routers;
}

/**
 * `checks` from the config, with the routers it needs. Null when the project
 * lists no pages.
 */
export async function checksPagesConfig(
  config: ValConfig | null,
  routers: () => Promise<{ module: string; keys: string[] }[]>,
): Promise<ChecksPagesConfig | null> {
  const patterns = config?.checks?.pages ?? [];
  if (patterns.length === 0) {
    return null;
  }
  return {
    patterns,
    // Only a pattern needs the routers, and finding them evaluates modules.
    routers: patterns.some((p) => p.includes("*")) ? await routers() : [],
    ...(config?.checks?.failOnConsole !== undefined
      ? { failOnConsole: config.checks.failOnConsole }
      : {}),
  };
}
