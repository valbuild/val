import type { ValConfig, ValModules } from "@valbuild/core";
import type { ExternalOptionFor } from "@valbuild/server/internal";
import type { ValMcp, ValToolImpl, ValOAuthConfig } from "@valbuild/mcp";
import {
  valMcpIsOff,
  valMcpMetadataOf,
  valMcpOffResponse,
} from "@valbuild/mcp/metadata";
import { keptOnce } from "@valbuild/shared/internal";
import { VERSION } from "../version";
import { hostedHttpOf } from "./hostedHttp";
import type { HostedServer } from "./hostedHttp";
import type { ValHttpMode } from "./initValServer";

function withHosted(hosted: HostedServer | undefined): {
  server?: ValHttpMode;
} {
  return hosted !== undefined ? { server: hosted.http } : {};
}

/**
 * Val's tools over MCP, bound to this package.
 *
 * The MCP endpoint itself — the tools, the request guards, the access-token
 * verification — lives in `@valbuild/mcp`, which knows nothing about any
 * framework. All that is left here is the one thing this package can answer and
 * that one cannot: which version of `@valbuild/tanstack` is running, which
 * `initHandlerOptions` insists on before it will build a proxy-mode config.
 *
 * The version goes in the `next` field because that is the field name in the
 * wire contract; see `initValServer`.
 *
 * `@valbuild/mcp` is loaded by the first MCP request, not by this module: it
 * brings Val's whole server (the tools run against its data layer), and an
 * app's MCP route is imported by TanStack Start's route tree on every cold
 * start, so a static import made every visitor's first request pay for it. The
 * metadata document is the one part that must exist up front, and comes from
 * `@valbuild/mcp/metadata`, which is light.
 */
export function initValMcp<Modules extends ValModules>(
  valModules: Modules,
  // `external` as `initValServer` takes it, so MCP shares its data layer.
  config: ValConfig & ExternalOptionFor<Modules>,
  opts?: {
    formatter?: (code: string, filePath: string) => string | Promise<string>;
    /**
     * Where to authorize, and what audience to expect. Usually left out: the
     * endpoint reads `VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`, and on Val's
     * hosting it is given the platform's own settings. See `initValMcp` in
     * `@valbuild/mcp` for the order.
     */
    oauth?: ValOAuthConfig;
    /**
     * The path the endpoint is mounted at, `/api/mcp` by default. On Val's
     * hosting the resource is this path at the address a request came to.
     */
    path?: string;
    /**
     * Tools to serve alongside the built-in ones — the image tool arrives this
     * way. See `createValImageTools` in `@valbuild/mcp`.
     */
    extraTools?: ValToolImpl[];
  },
): ValMcp {
  const tanstackVersion = VERSION;
  if (!tanstackVersion) {
    throw new Error("Could not get @valbuild/tanstack package version");
  }
  // Loaded by the first MCP request, and kept once it is -- the tools, never
  // the promise of them: on workerd a promise made by a request that has ended
  // fails every other request awaiting it. One that fails is loaded again.
  const loadMcp = keptOnce(
    (): Promise<ValMcp> =>
      import("@valbuild/mcp").then(({ initValMcp: initValMcpCore }) => {
        // What the API was given -- its config and its http options -- read
        // at the first MCP request: see `hostedHttp.ts`.
        const hosted = hostedHttpOf(valModules);
        return initValMcpCore(
          valModules,
          hosted !== undefined ? { ...config, ...hosted.config } : config,
          {
            ...opts,
            versions: { next: tanstackVersion },
            ...withHosted(hosted),
          },
        );
      }),
  );
  // `VAL_MCP=off` is answered here, without loading `@valbuild/mcp`: a site
  // that turned MCP off should not pay for Val's server to say so.
  const off = valMcpIsOff();
  return {
    valMcpMetadata: valMcpMetadataOf(opts?.oauth, { path: opts?.path }),
    async valMcpTools() {
      return (await loadMcp()).valMcpTools();
    },
    async valMcpAuthorize(request) {
      if (off) {
        return { status: "refused", response: valMcpOffResponse() };
      }
      return (await loadMcp()).valMcpAuthorize(request);
    },
  };
}
