import type { ValOAuthConfig } from "./valAccessToken";

/**
 * Where an MCP endpoint's OAuth settings come from, and the one switch that
 * turns the endpoint off.
 *
 * Light on purpose -- no server, no tools -- because a framework binding needs
 * the answer synchronously, to decide whether to publish the protected-resource
 * document, before anything heavy has loaded. `@valbuild/mcp/metadata` exports
 * it for that reason.
 *
 * ## In order, the first that answers wins
 *
 * 1. **`oauth` passed to `initValMcp`.** What the app says outright.
 * 2. **`VAL_OAUTH_ISSUER` and `VAL_MCP_RESOURCE`, both set.** What every
 *    template used to read itself and pass as (1); read here now, so an app
 *    does not have to, and so the two cannot be read differently per app.
 * 3. **Val's hosting.** A site that Val Build serves (`VAL_ENV=app`, which the
 *    platform's build sets and nothing else does) is given the settings Val
 *    already knows: the issuer is Val's own authorization server, and the
 *    resource is the address the request came to, plus the endpoint's path.
 *    Either half can still be set by its variable, which then wins.
 * 4. **Nothing.** Local development: no authorization server to talk to, and
 *    the endpoint works without one, in local filesystem mode only.
 *
 * ## Why the platform case derives the resource per request
 *
 * The rejected alternative was for the platform to inject `VAL_MCP_RESOURCE`
 * as a variable when it deploys. A variable holds one address, and one build
 * answers on several: the project's own `<id>.valstart.dev`, each custom
 * domain, and the proposal and preview addresses, which are made after the
 * build is. Whichever one the variable named, the endpoint would be broken on
 * every other -- a token minted for the address the client actually used would
 * be refused for its audience. The request knows which address it came to, so
 * that is where the answer is read.
 *
 * That is safe for the same reason a token is safe at all: the audience is
 * defence in depth, and what binds a token to this site is `val_project`,
 * which `verifyValAccessToken` compares with the project this build is
 * configured for. A request that arrived with somebody else's address could
 * carry only a token minted for somebody else's project, and is refused for
 * it. On Val's hosting, besides, the address IS how a request is routed to
 * this build, so the address in it is the one it came to.
 */

/** Val's authorization server, when nothing says otherwise. */
export const DEFAULT_VAL_OAUTH_ISSUER = "https://admin.val.build";

/** Where the templates mount the endpoint. */
export const DEFAULT_VAL_MCP_PATH = "/api/mcp";

/** The value of `VAL_ENV` that Val's hosting sets (see `serverMode.ts`). */
const VAL_HOSTING_ENV = "app";

/**
 * How an endpoint gets its OAuth settings for one request, and from where.
 *
 * `from` is for messages: a refusal that says where the issuer came from is
 * one a person can fix.
 */
export type ValMcpOAuthSource = {
  from: "options" | "env" | "val-hosting";
  forRequest: (request: Request) => ValOAuthConfig;
};

/**
 * The OAuth settings this endpoint uses, or `null` when it has none.
 *
 * Read once, when the endpoint is made, as every other Val setting is: the
 * environment of a running server does not change under it.
 */
export function valMcpOAuthSource(
  oauth: ValOAuthConfig | undefined,
  opts?: { path?: string },
): ValMcpOAuthSource | null {
  if (oauth) {
    return { from: "options", forRequest: () => oauth };
  }
  const issuer = env("VAL_OAUTH_ISSUER");
  const resource = env("VAL_MCP_RESOURCE");
  if (issuer && resource) {
    const fromEnv: ValOAuthConfig = { issuer, resource };
    return { from: "env", forRequest: () => fromEnv };
  }
  if (env("VAL_ENV") === VAL_HOSTING_ENV) {
    const hostedIssuer =
      issuer || env("VAL_BUILD_URL") || DEFAULT_VAL_OAUTH_ISSUER;
    const path = opts?.path ?? DEFAULT_VAL_MCP_PATH;
    return {
      from: "val-hosting",
      forRequest: (request) => ({
        issuer: hostedIssuer,
        resource: resource || resourceAt(request, path),
      }),
    };
  }
  return null;
}

/**
 * The endpoint's own URL, at the address this request came to.
 *
 * The URL the framework saw, not `X-Forwarded-Host`, which any client can send
 * (see `requestHost` in `initValMcp.ts` for the same choice). On Val's hosting
 * the URL's host is what routed the request here.
 */
function resourceAt(request: Request, path: string): string {
  return new URL(path, new URL(request.url).origin).toString();
}

/**
 * Whether the endpoint is turned off: `VAL_MCP=off` (or `false`, or `0`).
 *
 * One switch, and an environment variable rather than a config flag, so a
 * hosted project can turn MCP off from its settings without a commit, and on
 * again the same way. A project that never wants it removes the routes
 * instead -- `npm create @valbuild` offers that -- and then there is nothing
 * to switch.
 */
export function valMcpIsOff(): boolean {
  const value = env("VAL_MCP")?.trim().toLowerCase();
  return value === "off" || value === "false" || value === "0";
}

/**
 * The header that says the endpoint was turned off on purpose.
 *
 * A 404 alone cannot be told apart from a site that never had the route, and
 * whoever is asking -- Val Build's `get_app_mcp`, a person with curl -- needs
 * to know which, because one is a choice and the other is a bug.
 */
export const VAL_MCP_STATUS_HEADER = "Val-Mcp";

/** What `/api/mcp` and the metadata document answer when MCP is off. */
export function valMcpOffResponse(withBody = true): Response {
  return new Response(
    withBody
      ? JSON.stringify({
          error:
            "Val: MCP is turned off for this project (VAL_MCP=off). Remove the variable, or set it to `on`, to serve Val's content tools here.",
          val_mcp: "off",
        })
      : null,
    {
      status: 404,
      headers: {
        ...(withBody ? { "Content-Type": "application/json" } : {}),
        [VAL_MCP_STATUS_HEADER]: "off",
      },
    },
  );
}

/** An empty value counts as unset, as `VAL_MODE=` does (`serverMode.ts`). */
function env(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}
