import { Internal, ValConfig, ValModules } from "@valbuild/core";
import { initHandlerOptions } from "@valbuild/server";
import type { ValApiOptions } from "@valbuild/server/internal";
import { createValTools } from "./tools";
import { type ValToolContext, type ValToolImpl, type ValTools } from "./tools";
import { VERSION } from "./version";
import { platformProposal } from "./platformProposal";
import {
  readBearerToken,
  verifyValAccessToken,
  type ValOAuthConfig,
} from "./valAccessToken";
import {
  VAL_SCOPES_SUPPORTED,
  valMcpMetadataOf,
  wwwAuthenticate,
  type ValMcpMetadataHandlers,
} from "./valMcpMetadata";
import {
  valMcpIsOff,
  valMcpOAuthSource,
  valMcpOffResponse,
} from "./valMcpOAuth";

/**
 * Val's tools over MCP, and the two checks that have to happen before a request
 * gets to them.
 *
 * Nothing here imports an MCP SDK. The app owns the transport — which SDK, which
 * route, which framework — and this owns the parts that must not be re-decided
 * per app: whether the request is allowed to reach the tools at all, and whose
 * credential it carries. `docs/plans/mcp.md` Part A has the reasoning; the short
 * version is that the SDK reorganised itself once already, and the security
 * checks should not move when it does again.
 */

export type ValMcpAuthorizationResult =
  | { status: "ok"; tools: ValTools; ctx: ValToolContext }
  | { status: "refused"; response: Response };

export type ValMcp = {
  /**
   * Check a request and, if it is allowed, hand back the tools and the context
   * to call them with.
   *
   * Call this per request — both halves are per request. Refusing early is the
   * point: a refused request must not reach the protocol layer, let alone a
   * tool.
   */
  valMcpAuthorize: (
    request: Request | undefined,
  ) => Promise<ValMcpAuthorizationResult>;
  /**
   * The registry itself, for listing tools at startup.
   *
   * Listing needs no credential — it reads no content — so registering tools
   * with an MCP server can happen once rather than per request.
   */
  valMcpTools: () => Promise<ValTools>;
  /**
   * The RFC 9728 protected-resource document, for mounting at
   * `/.well-known/oauth-protected-resource`.
   *
   * `null` when the endpoint has no OAuth settings from anywhere: a project
   * that has not been told where to authorize must not publish a document
   * claiming it knows. See `valMcpMetadataOf`.
   */
  valMcpMetadata: ValMcpMetadataHandlers | null;
};

export function initValMcp(
  valModules: ValModules,
  config: ValConfig,
  opts?: {
    formatter?: (code: string, filePath: string) => string | Promise<string>;
    /**
     * Where to authorize, and what audience to expect.
     *
     * Usually left out. Without it the endpoint reads `VAL_OAUTH_ISSUER` and
     * `VAL_MCP_RESOURCE`, and on Val's hosting it falls back to the platform's
     * own settings: Val's authorization server, and the address each request
     * came to (`valMcpOAuth.ts` has the order and the reasoning). With none of
     * those it serves local filesystem mode only -- where there is no
     * authorization server to talk to and no backend to authenticate to, so
     * local development stays a one-liner -- and refuses proxy mode.
     *
     * With OAuth settings every call needs a verified access token, including
     * in fs mode, where a token is refused rather than ignored: a host that
     * thinks it is authenticating should never silently get unauthenticated
     * local access.
     */
    oauth?: ValOAuthConfig;
    /**
     * The path this endpoint is mounted at, `/api/mcp` by default. Read only
     * to work out the resource on Val's hosting, which is this path at the
     * address a request came to.
     */
    path?: string;
    /**
     * Tools to serve alongside the built-in ones.
     *
     * This is how the image tool gets in. It is not in the default set because
     * it needs an image library to read the dimensions out of a JPEG and to
     * re-encode one, and `sharp` is a native dependency that no project should
     * acquire by installing a CMS. So the host constructs it —
     * `createValImageTools(sharpImageProcessor(sharp))` — and passes it here,
     * which is also what makes it the host's decision rather than ours.
     *
     * A name that collides with a built-in tool is refused rather than
     * silently winning or silently losing: an agent that called `get_source`
     * and reached something else would be a genuinely confusing afternoon.
     */
    extraTools?: ValToolImpl[];
    /**
     * The Val API route the Studio is mounted on. Only the data layer reads it.
     */
    route?: string;
    /**
     * Package versions, for a host that has its own.
     *
     * `initHandlerOptions` refuses to build a proxy-mode config without both,
     * so a Next app passes its own version through
     * (`@valbuild/next/server`'s `initValMcp` does this for you). A host that
     * is not Next gets this package's version, which is the honest answer: it
     * is the package serving the request.
     */
    versions?: { core?: string; next?: string };
    /**
     * The options this app's Val API was given, for a host that has them:
     * `@valbuild/tanstack`'s `initValMcp` passes what its `initValServer`
     * got (`hostedHttp.ts` there). On Val's hosting that is the build's own
     * source (`projectSource`), the proposal this address serves and the
     * content version, which the config alone does not say. Without the
     * source, saving a proposal's pending content before a code write had
     * nothing to save into. The same options also make the API and the MCP
     * share one runtime.
     */
    server?: Partial<Omit<ValApiOptions, "versions">>;
  },
): ValMcp {
  const route = opts?.route ?? "/api/val";
  const coreVersion = opts?.versions?.core ?? Internal.VERSION.core;
  if (!coreVersion) {
    throw new Error("Could not get @valbuild/core package version");
  }
  const hostVersion = opts?.versions?.next ?? VERSION;
  if (!hostVersion) {
    throw new Error("Could not get @valbuild/mcp package version");
  }

  // Resolved once at module-eval time, awaited per request. The no-op catch is
  // load bearing for the same reason it is in createValApiRouter: a config error
  // on a promise with no handler attached becomes an unhandledRejection and
  // takes the dev server down, and the error is reported per request below
  // anyway.
  const setupPromise = (async () => {
    const server = opts?.server;
    // At a proposal's address, the proposal: what the API was given, or
    // else what the platform handed this isolate (`platformProposal`).
    const proposal = server?.proposal ?? platformProposal();
    const options = await initHandlerOptions(
      route,
      {
        ...config,
        ...server,
        versions: { core: coreVersion, next: hostVersion },
        ...(proposal !== undefined ? { proposal } : {}),
      },
      config,
    );
    return {
      mode: options.mode,
      // `org/name`, from val.config or VAL_PROJECT: what an access token's
      // `val_project` has to say (`verifyValAccessToken`).
      project: options.project ?? null,
      tools: createValTools(
        valModules,
        {
          ...options,
          formatter: opts?.formatter,
        },
        opts?.extraTools,
      ),
    };
  })();
  // Kept once it is made, and read rather than awaited from then on: the
  // promise is the request's that first loaded this module, and on workerd a
  // request awaiting a promise of one that has ended is failed. See
  // `SettledCache` in `@valbuild/shared/internal`.
  let setupMade: Awaited<typeof setupPromise> | null = null;
  setupPromise.then(
    (setup) => {
      setupMade = setup;
    },
    () => {
      // handled per request
    },
  );

  const oauthSource = valMcpOAuthSource(opts?.oauth, { path: opts?.path });
  const off = valMcpIsOff();
  const scopesSupported = VAL_SCOPES_SUPPORTED;

  return {
    valMcpMetadata: valMcpMetadataOf(opts?.oauth, { path: opts?.path }),

    async valMcpTools() {
      return (setupMade ?? (await setupPromise)).tools;
    },

    async valMcpAuthorize(request) {
      if (off) {
        // First, before the server is even awaited: a project that turned MCP
        // off should not pay for starting it, and the answer has to say it was
        // a choice (`valMcpOffResponse`), not look like a missing route.
        return { status: "refused", response: valMcpOffResponse() };
      }
      let setup: Awaited<typeof setupPromise>;
      try {
        setup = setupMade ?? (await setupPromise);
      } catch (error) {
        return {
          status: "refused",
          response: jsonResponse(500, {
            error: "Val: could not start the Val MCP server",
            details: error instanceof Error ? error.message : String(error),
          }),
        };
      }

      if (request === undefined) {
        // No HTTP request means no credential and no origin to check, so there
        // is nothing to authorize. This is reachable through an SDK transport
        // that does not carry one (stdio), which is exactly the case where
        // failing open would be worst.
        return {
          status: "refused",
          response: jsonResponse(401, {
            error:
              "Val: this MCP server needs the HTTP request to authorize a call, and none was available.",
          }),
        };
      }

      const refusal = refuseUnsafeRequest(request, setup.mode);
      if (refusal) {
        return { status: "refused", response: refusal };
      }

      // Not the MCP session id, in any branch below. Val's patch `sessionId`
      // names a Val AI session, and putting an unrelated id in it would claim a
      // relationship that does not exist.
      const sessionId = null;

      const oauth = oauthSource?.forRequest(request);
      if (!oauth) {
        if (setup.mode !== "fs") {
          // Reachable only by configuring proxy mode and leaving `oauth` out,
          // which used to serve MCP to whoever presented a bearer token: the
          // app relayed it unread, because without an issuer it has no key to
          // check anything against. It was a supported configuration and should
          // not have been — "I cannot check this" is not a reason to forward a
          // credential, it is the reason to refuse it. So the endpoint now says
          // what is missing instead of answering. `refuseUnsafeRequest` covers
          // the mirror image, fs mode on a deployed host.
          return {
            status: "refused",
            response: jsonResponse(500, {
              error:
                "Val: this MCP endpoint has no `oauth` config, and this project is configured to talk to the Val content backend. Set VAL_OAUTH_ISSUER (the authorization server, https://admin.val.build) and VAL_MCP_RESOURCE (this endpoint's own URL), or pass `oauth` to `initValMcp`, so callers authorize as themselves. On Val's hosting both are supplied for you. To turn MCP off instead, set VAL_MCP=off.",
            }),
          };
        }
        if (readBearerToken(request) !== null) {
          // Refused rather than ignored, which is the same rule
          // `createValTools` applies to the configured-for-oauth case and has
          // to be applied here too: with no `oauth` config there is no verified
          // credential for it to see, so this is the last place the token
          // exists. Dropping it silently would leave a developer whose client
          // is configured with a token believing it was checked by something,
          // when what it reached was a working tree with no permission check
          // anywhere in front of it.
          return {
            status: "refused",
            response: jsonResponse(400, {
              error:
                "Val: this project is running in local filesystem mode, where there is nothing to authenticate against — the tools read and write this working tree directly. Remove the credential from this MCP client's configuration: a token sent here is checked by nothing.",
            }),
          };
        }
        // Local filesystem mode: no credential to hold, and patches are written
        // with no author, exactly as the Studio does locally.
        return {
          status: "ok",
          tools: setup.tools,
          ctx: { auth: null, sessionId, siteUrl: requestOrigin(request) },
        };
      }

      const verified = await verifyValAccessToken(
        request,
        oauth,
        setup.project,
      );
      if (verified.status === "refused") {
        // 401 for a missing or bad token, 403 once the token is good but does
        // not carry the scope: RFC 6750 section 3.1, and the distinction is
        // what tells a client whether to authorize again or to give up.
        const status = verified.error === "insufficient_scope" ? 403 : 401;
        return {
          status: "refused",
          response: new Response(
            JSON.stringify({
              error: verified.error,
              error_description: verified.description,
            }),
            {
              status,
              headers: {
                "Content-Type": "application/json",
                "WWW-Authenticate": wwwAuthenticate(oauth, scopesSupported, {
                  error: verified.error,
                  description: verified.description,
                }),
              },
            },
          ),
        };
      }
      return {
        status: "ok",
        tools: setup.tools,
        ctx: { auth: verified.auth, sessionId },
      };
    },
  };
}

/**
 * The three ways this route is dangerous, all refused here.
 *
 * 1. **Local filesystem mode outside development.** In fs mode there is no
 *    credential and no backend: the tools read and write the running process's
 *    own working tree, and every permission check Val has lives on the other
 *    side of a backend that is not in this path. Exposed on a deployed host,
 *    that is unauthenticated write access to the site's content for anyone who
 *    can reach the port. There is no configuration that makes it safe, so there
 *    is no flag to turn this off — a project that wants MCP in production wants
 *    proxy mode with an `oauth` config, where every call carries an access
 *    token this app verified itself.
 *
 * 2. **A browser driving the local server.** A page on any origin can `fetch`
 *    `http://localhost:3000/api/mcp` while a developer has the app running, and
 *    with DNS rebinding it can do so with a `Host` of its own choosing. Neither
 *    needs a credential in fs mode. So a cross-origin `Origin` is refused, and
 *    in fs mode the request must actually be addressed to a loopback host.
 *
 * 3. **Memory mode, always.** A host that holds its own source has the same
 *    absence fs mode has -- no credential, no backend, and every permission
 *    check on the far side of one -- and unlike fs mode it is *meant* to run
 *    deployed, so "only in development" refuses nothing. Neither does the
 *    loopback check: there is no localhost to require. So this is refused
 *    outright rather than narrowed. A host in this mode owns its own trust
 *    boundary and can offer the tools through it; what it cannot do is let
 *    Val's own endpoint write content for anyone who can reach the port.
 *
 * MCP clients are not browsers and send no `Origin`, so the check costs them
 * nothing.
 */
function refuseUnsafeRequest(
  request: Request,
  mode: "fs" | "http" | "memory",
): Response | null {
  if (mode === "memory") {
    return jsonResponse(403, {
      error:
        "Val: the MCP endpoint is disabled. This project is running in memory mode, where the host holds the source and MCP calls would be unauthenticated writes to it. Serve the tools through the host's own authenticated surface instead.",
    });
  }

  if (mode === "fs" && process.env.NODE_ENV !== "development") {
    return jsonResponse(403, {
      error:
        "Val: the MCP endpoint is disabled. This project is running in local filesystem mode, where MCP calls are unauthenticated and write directly to the working tree, so it is only served in development. Configure Val for proxy mode to use MCP on a deployed host.",
    });
  }

  const host = requestHost(request);
  const origin = request.headers.get("origin");
  if (origin !== null) {
    // `Origin: null` is refused along with the rest. It is the *opaque* origin —
    // a sandboxed iframe, a `file://` page, some redirects — so it cannot be
    // compared to anything, and "cannot be compared" has to mean refuse: a page
    // that would fail the check can otherwise pass it by arranging to have no
    // origin at all. Absent entirely is the case that is allowed, and that is
    // the one MCP clients produce.
    const originHost = origin === "null" ? null : hostOf(origin);
    if (originHost === null || host === null || originHost !== host) {
      return jsonResponse(403, {
        error: `Val: refusing a cross-origin MCP request from ${JSON.stringify(
          origin,
        )}. MCP clients do not send an Origin header; a browser does.`,
      });
    }
  }

  if (mode === "fs") {
    const hostname = host === null ? null : hostnameOf(host);
    if (hostname === null || !LOOPBACK_HOSTNAMES.has(hostname)) {
      return jsonResponse(403, {
        error: `Val: refusing an MCP request addressed to ${JSON.stringify(
          host ?? "an unknown host",
        )}. In local filesystem mode this endpoint only answers on localhost, because a name that resolves to 127.0.0.1 is how a web page reaches a developer's own machine.`,
      });
    }
  }

  return null;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** The origin the request was addressed to: the app's own address. */
function requestOrigin(request: Request): string | null {
  try {
    const url = new URL(request.url);
    const host = requestHost(request);
    return host ? `${url.protocol}//${host}` : url.origin;
  } catch {
    return null;
  }
}

/**
 * Which host the request was addressed to, as `hostname:port`.
 *
 * `Host` only, and deliberately **not** `X-Forwarded-Host`. The forwarded header
 * is what a client asked for behind a proxy, but nothing stops a client sending
 * it directly — so preferring it hands an attacker the value both checks below
 * are decided on. `Host`, by contrast, a browser sets from the URL and page
 * script cannot override, which is exactly the property the loopback check
 * depends on.
 *
 * The cost is that behind a proxy that rewrites `Host`, a *browser* request
 * whose `Origin` is the public name no longer matches. That is acceptable: such
 * a request carries no access token, so proxy mode refuses it anyway, and a
 * non-browser MCP client sends no `Origin` and never reaches the comparison.
 * Trusting the forwarded header would need an explicit trusted-proxy
 * configuration, which is a bigger thing than this needs.
 */
function requestHost(request: Request): string | null {
  const host = request.headers.get("host");
  if (host) {
    return host.trim().toLowerCase();
  }
  // Last resort: the URL the framework saw.
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return null;
  }
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

/** Strips the port, keeping IPv6 brackets — `[::1]:3000` is hostname `[::1]`. */
function hostnameOf(host: string): string {
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    return end === -1 ? host : host.slice(0, end + 1);
  }
  const colon = host.indexOf(":");
  return colon === -1 ? host : host.slice(0, colon);
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
