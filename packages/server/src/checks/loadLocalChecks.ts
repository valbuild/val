import type * as LocalChecks from "./localChecks";

/**
 * The local checks runner, loaded when first asked for.
 *
 * The one way in, for the Val server (`nodePlatform.checks`) and for
 * `@valbuild/mcp`'s `run_checks`: a dynamic import, so neither Playwright nor
 * the runner is loaded by a server that never runs a check.
 */
export function localChecks(): Promise<typeof LocalChecks> {
  return import("./localChecks");
}
