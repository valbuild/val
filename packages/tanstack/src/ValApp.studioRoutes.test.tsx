/**
 * @jest-environment jsdom
 */
import { initVal } from "@valbuild/core";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render } from "@testing-library/react";
import { ValApp } from "./ValApp";

// Injecting the Studio's script is not what this is about, and jsdom has no
// `CSS.escape` for `ValScript` to build its selector with.
jest.mock("./ValScript", () => ({ ValScript: () => null }));

/**
 * The Studio is a route of the site's own app -- `src/routes/val/route.tsx`
 * renders `<ValApp>`, with `index.tsx` and `$.tsx` beside it so `/val/~/…`
 * resolves -- and TanStack Router owns that page's history. Each Studio
 * navigation is the router's too, and a route the page has not shown loads
 * its split component then (`?tsr-split=component`).
 *
 * Code mode builds a change by itself (#1150), so the Studio's address
 * starts serving a new build in the middle of a session. A chunk the page
 * asks for after that is the new build's to answer; where the old one is
 * gone, TanStack's `lazyRouteComponent` RELOADS THE PAGE -- the whole
 * Studio, the assistant's turn on screen with it. Reported as "the whole
 * Studio reloaded" after a small style change.
 *
 * So `ValApp` loads the components of the Studio's own routes as soon as it
 * is up, while the build it was loaded with is the one being served.
 *
 * TanStack marks the reload it is about to make in `sessionStorage`
 * (`tanstack_router_reload:<message>`), once per message: that mark is what
 * is read here, since jsdom's `location.reload` cannot be watched.
 */
describe("ValApp and the Studio's routes", () => {
  const { config } = initVal({ project: "acme/site" });

  const reloadsAsked = () =>
    Object.keys(sessionStorage).filter((key) =>
      key.startsWith("tanstack_router_reload:"),
    );

  beforeEach(() => {
    sessionStorage.clear();
  });

  /**
   * The template's Studio routes. `served` says what the address serves:
   * the build the page was loaded with, or a newer one, where the chunks
   * this page would ask for are gone.
   */
  const studioApp = () => {
    let served: "page's build" | "newer build" = "page's build";
    const loads: string[] = [];
    const chunk = (name: string) => async () => {
      loads.push(name);
      if (served === "newer build") {
        throw new TypeError(
          `Failed to fetch dynamically imported module: /_app/assets/${name}.js`,
        );
      }
      return { component: () => null };
    };
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const studio = createRoute({
      getParentRoute: () => rootRoute,
      path: "/val",
      component: () => (
        <ValApp config={config}>
          <Outlet />
        </ValApp>
      ),
    });
    const index = createRoute({
      getParentRoute: () => studio,
      path: "/",
      component: lazyRouteComponent(chunk("val-index"), "component"),
    });
    const splat = createRoute({
      getParentRoute: () => studio,
      path: "$",
      component: lazyRouteComponent(chunk("val-splat"), "component"),
    });
    const site = createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: lazyRouteComponent(chunk("site-index"), "component"),
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([
        studio.addChildren([index, splat]),
        site,
      ]),
      history: createMemoryHistory({ initialEntries: ["/val"] }),
    });
    return {
      router,
      loads,
      newBuildServed: () => {
        served = "newer build";
      },
    };
  };

  test("a Studio navigation after the address serves a newer build does not reload the Studio", async () => {
    const { router, newBuildServed } = studioApp();
    await act(async () => {
      render(<RouterProvider router={router} />);
      await router.load();
    });
    // Code mode's automatic Build lands: the address serves the new build.
    newBuildServed();
    // The Studio moves from `/val` to `/val/~/…`, as navigate_to does.
    await act(async () => {
      await router.navigate({ to: "/val/$", params: { _splat: "~/content" } });
    });
    expect(router.state.location.pathname).toBe("/val/~/content");
    expect(reloadsAsked()).toEqual([]);
  });

  test("only the Studio's own routes are loaded ahead, not the site's", async () => {
    const { router, loads } = studioApp();
    await act(async () => {
      render(<RouterProvider router={router} />);
      await router.load();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect([...new Set(loads)].sort()).toEqual(["val-index", "val-splat"]);
  });
});
