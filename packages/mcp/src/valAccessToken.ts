import {
  clearValBuildTokenCache,
  readBearerToken as readBearer,
  verifyValBuildToken,
} from "@valbuild/server";
import { authorIdFromVerifiedSubject, type ValToolAuth } from "./tools";

/**
 * Verifying an OAuth access token, which is the whole of what makes this app a
 * resource server rather than a relay.
 *
 * The token is issued by Val's authorization server and presented by an MCP
 * client. This app holds no signing key for it and cannot mint one -- it
 * fetches the issuer's *public* keys and checks a signature. That asymmetry is
 * the point: a verified `sub` is a fact about the token rather than a claim by
 * whoever sent it, which is what lets the tools attribute a patch to that
 * profile at all.
 *
 * The verifier itself is `verifyValBuildToken` in `@valbuild/server`
 * (`valBuildToken.ts`, where the rules that keep it safe are written down):
 * the draft readers check the token admin.val.build reads a page with by the
 * same code, so the two cannot drift. This adds the endpoint's half: its own
 * URL as the audience, the refusal for a request with no token at all, and
 * the verified subject as the profile a patch is attributed to.
 */

export type ValOAuthConfig = {
  /**
   * The authorization server, and therefore the expected `iss`.
   *
   * Also where the JWKS is fetched from, so it is the one value that decides
   * which keys can produce a token this app accepts. Configuration, never
   * request input — a request that could name its own issuer could name its own
   * key.
   */
  issuer: string;
  /**
   * This endpoint's absolute URL, and therefore the expected `aud` (RFC 8707).
   *
   * Audience binding is what stops a token minted for one Val site being
   * replayed against another: without it, any deployment the user has access to
   * would accept a token issued for any other.
   */
  resource: string;
  /**
   * Clock skew allowance, in seconds.
   *
   * Servers disagree about the time by more than you would like, and a token
   * refused for being a second early is indistinguishable, to the person using
   * it, from a broken login.
   */
  clockToleranceSeconds?: number;
  /** Test seam. Defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
};

export type ValAccessTokenResult =
  | { status: "ok"; auth: Extract<ValToolAuth, { type: "verified-profile" }> }
  | {
      status: "refused";
      /** For the `WWW-Authenticate` challenge: RFC 6750 section 3.1. */
      error: "invalid_request" | "invalid_token" | "insufficient_scope";
      description: string;
    };

/** Test seam: a fresh process would have an empty cache anyway. */
export function clearValAccessTokenCache(): void {
  clearValBuildTokenCache();
}

/**
 * Read `Authorization: Bearer …`.
 *
 * Exported because the refusal needs to know whether a token was presented at
 * all: RFC 6750 distinguishes "no credential" -- a bare `401`, which is an
 * invitation to authenticate -- from "a bad credential", and a client that gets
 * the second when it deserved the first will not start the authorization flow.
 */
export function readBearerToken(request: Request): string | null {
  return readBearer(request.headers.get("authorization"));
}

/**
 * `project` is this app's own, `org/name` as `val.config` (or `VAL_PROJECT`)
 * names it, and the token's `val_project` claim has to be the same: see
 * `ValBuildTokenCheck.project` in `@valbuild/server`.
 */
export async function verifyValAccessToken(
  request: Request,
  config: ValOAuthConfig,
  project: string | null,
): Promise<ValAccessTokenResult> {
  const token = readBearerToken(request);
  if (token === null) {
    return {
      status: "refused",
      error: "invalid_request",
      description:
        "This Val MCP endpoint needs an access token. Authorize with the Val authorization server and present it as `Authorization: Bearer`.",
    };
  }
  const verified = await verifyValBuildToken(token, {
    issuer: config.issuer,
    audience: config.resource,
    project,
    clockToleranceSeconds: config.clockToleranceSeconds,
    fetchImpl: config.fetchImpl,
  });
  if (verified.status !== "ok") return verified;
  return {
    status: "ok",
    auth: {
      type: "verified-profile",
      profileId: authorIdFromVerifiedSubject(verified.subject),
      scopes: verified.scopes,
    },
  };
}
