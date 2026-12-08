import { Internal } from "@valbuild/core";
import {
  useMatch,
  useRouter,
  type AnyRoute,
  type AnyRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";

/**
 * Load the components of every route below `studioRouteId` -- the route that
 * renders `<ValApp>` -- now, while the build this page was loaded with is the
 * one its address serves.
 *
 * The Studio is a route of the site's own app (`src/routes/val/route.tsx`,
 * with `index.tsx` and `$.tsx` beside it), and TanStack Router owns the
 * page's history: it wraps `history.pushState`, so every navigation inside
 * the Studio is the router's too. A route the page has not shown loads its
 * split component then. In code mode the address starts serving a new build
 * in the middle of a session (code mode builds a settled change by itself),
 * and a chunk asked of it that it no longer has makes TanStack's
 * `lazyRouteComponent` reload the page: the whole Studio, the assistant's
 * turn on screen with it. Loaded here, there is nothing left to ask for.
 *
 * Only the Studio's own routes: the site's are shown in the canvas, a page
 * of their own, and loading them here would load the whole site.
 */
export function loadStudioRoutesAhead(
  router: AnyRouter,
  studioRouteId: string,
): void {
  const routes: AnyRoute[] = Object.values(router.routesById);
  for (const route of routes) {
    if (!isBelow(route, studioRouteId)) continue;
    // Older routers (the peer range starts at 1.130) may not have it.
    if (typeof router.loadRouteChunk !== "function") return;
    void Promise.resolve(router.loadRouteChunk(route)).catch(
      (error: unknown) => {
        // Loaded when it is navigated to instead, as before.
        Internal.log.debug(
          `could not load the Studio's route ${route.id} ahead`,
          error,
        );
      },
    );
  }
}

function isBelow(route: AnyRoute, ancestorId: string): boolean {
  let parent: AnyRoute | undefined = route.parentRoute;
  while (parent !== undefined) {
    if (parent.id === ancestorId) return true;
    parent = parent.parentRoute;
  }
  return false;
}

/**
 * {@link loadStudioRoutesAhead}, for the route this is rendered in. Rendered
 * by `ValApp` only where there is a router: `ValApp` is also rendered on its
 * own (its tests, a host without TanStack's provider).
 */
export function LoadStudioRoutesAhead(): null {
  const router = useRouter();
  const studioRouteId = useMatch({
    strict: false,
    select: (match) => match.routeId,
  });
  useEffect(() => {
    if (studioRouteId === undefined) return;
    loadStudioRoutesAhead(router, studioRouteId);
  }, [router, studioRouteId]);
  return null;
}
