import type { ValServerGenericResult } from "@valbuild/shared/internal";
import type { SessionAuth } from "./sessionAuth";

/**
 * A READ-ONLY SESSION: `ro: true` in `val_session`.
 *
 * Val's platform signs one for each run of a project's checks
 * (valbuild/home `platform/packages/loader/src/checks/session.ts`, and
 * docs/plans/checks.md decision 6 there): `sub: "checks"`, short-lived, for
 * the site's origin only. It lets a check's browser see what an editor's
 * preview shows -- draft content, a proposal's address -- and nothing more.
 *
 * So the server answers such a session only what a draft PAGE reads, and
 * refuses everything else: every write (patches, saves, publishing,
 * uploads, the assistant, Val Build through the admin proxy) and the Studio
 * itself (its files under `/static`, and every route only the Studio
 * calls). An allowlist rather than a list of writes: a route added later is
 * refused to such a session until someone decides a page needs it.
 *
 * Nothing here needs Node: `ValRouterCore` runs in a browser tab too.
 */

/** What a page in draft mode reads, by route and method. */
const PAGE_READS: Record<string, readonly string[]> = {
  "/draft/enable": ["GET"],
  "/draft/disable": ["GET"],
  "/draft/stat": ["GET"],
  "/enable": ["GET"],
  "/disable": ["GET"],
  "/logout": ["GET"],
  "/remote/settings": ["GET"],
  "/versions": ["GET"],
  "/manifest": ["GET"],
  "/schema": ["GET"],
  "/modules/~": ["GET"],
  "/files": ["GET"],
  "/json": ["GET"],
  "/checks/pages": ["GET"],
  // A page's own analytics beacon: checked and counted, never written as content.
  "/analytics": ["POST"],
};

/** Which routes a path belongs to: `/modules/~/x.val.ts` is `/modules/~`. */
function routeOf(apiPath: string): string | null {
  if (apiPath in PAGE_READS) return apiPath;
  for (const route of Object.keys(PAGE_READS)) {
    if (route.endsWith("/~") && apiPath.startsWith(route)) return route;
    if (route === "/files" && apiPath.startsWith("/files/")) return route;
  }
  return null;
}

/** Whether a session is read-only. Anonymous and failed sessions are not: they are refused or answered elsewhere. */
export function isReadOnlySession(auth: SessionAuth): boolean {
  return "id" in auth && auth.id !== null && auth.readOnly === true;
}

/**
 * The refusal for a read-only session's request, or `null` when a draft page
 * may make it. `apiPath` is the path under Val's route: `/patches`,
 * `/static/...`.
 */
export function readOnlyRefusal(
  apiPath: string,
  method: string,
): ValServerGenericResult | null {
  if (apiPath.startsWith("/static")) {
    return {
      status: 403,
      json: {
        message:
          "This session belongs to a run of the site's checks: it reads draft pages and cannot open the Studio.",
      },
    };
  }
  const route = routeOf(apiPath);
  const upper = method.toUpperCase();
  if (
    route !== null &&
    (PAGE_READS[route]!.includes(upper) ||
      (upper === "HEAD" && PAGE_READS[route]!.includes("GET")))
  ) {
    return null;
  }
  return {
    status: 403,
    json: {
      message:
        "This session belongs to a run of the site's checks: it is read-only, so it cannot change content or use the Studio.",
    },
  };
}

/**
 * How the router reads a request's session: registered by `ValServer` for
 * the server it made, so the router asks without a JWT of its own.
 */
const readers = new WeakMap<
  object,
  (cookie: string | undefined) => SessionAuth
>();

export function setSessionReader(
  server: object,
  read: (cookie: string | undefined) => SessionAuth,
): void {
  readers.set(server, read);
}

export function readSession(
  server: object,
  cookie: string | undefined,
): SessionAuth | null {
  const read = readers.get(server);
  return read ? read(cookie) : null;
}
