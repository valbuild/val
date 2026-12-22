import type { ValConfig, ValModules } from "@valbuild/core";
import type { ValHttpMode } from "./initValServer";

/**
 * The `http` options this app's Val API was given, by project
 * (`valModules`), for the MCP endpoint to run with the same.
 *
 * On Val's hosting they come from the wired `val.server.ts`
 * (`@valbuild/tanstack-build`): the build's own source (`projectSource`),
 * the proposal this address serves, the content version, and the rest. The
 * MCP route is not wired, and builds its options from the config alone, so
 * without these it ran with less than the API: at a proposal's address,
 * saving the proposal's pending content before a code write had no build
 * source to save into. With the same options, the API and the MCP also share
 * one runtime (`valRuntime`), so an edit through either is read by both.
 *
 * The config too, as the API got it: the wired file adds what the platform
 * says to the app's own (`VAL_PROJECT`, for a repository whose `val.config`
 * names no project), and an MCP with only the app's config refused to start
 * for want of a project the API had.
 *
 * Recorded when `initValServer` is called -- which is when the wired file is
 * imported, with the route tree, before any request -- and read by the MCP's
 * first request (`initValMcp` loads lazily). A WeakMap, so a hot reload's new
 * `valModules` starts clean.
 */
export type HostedServer = { http: ValHttpMode; config: ValConfig };

const hosted = new WeakMap<ValModules, HostedServer>();

export function rememberHostedHttp(
  valModules: ValModules,
  http: ValHttpMode,
  config: ValConfig,
): void {
  hosted.set(valModules, { http, config });
}

export function hostedHttpOf(valModules: ValModules): HostedServer | undefined {
  return hosted.get(valModules);
}
