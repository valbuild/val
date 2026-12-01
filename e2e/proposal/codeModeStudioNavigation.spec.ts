import { expect, test } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import { send, toolCalls } from "../http/assistant";
import {
  arriveInCodeMode,
  mock,
  sessionCookie,
  watchForReload,
} from "./codeModeStudio";

/**
 * After code mode builds a change, moving around the Studio does not reload
 * it.
 *
 * Reported: a small style change in code mode ("a gap and a red button on
 * the hero buttons") and "the whole Studio reloaded" -- the assistant, the
 * menus, everything.
 *
 * `BuildCode` is not the only thing that can reload the Studio's page. The
 * Studio is a route of the site's own app (`src/routes/val/route.tsx`,
 * with `index.tsx` and `$.tsx` beside it so `/val/~/…` resolves), and
 * TanStack Router owns that page's history: it wraps `history.pushState`,
 * so every navigation inside the Studio is a navigation of the router too.
 * A route the page has not shown yet has its component split into a chunk
 * of its own (`?tsr-split=component`), loaded at that moment; and when the
 * chunk cannot be loaded, TanStack reloads the whole page
 * (`lazyRouteComponent`, "reload-on-module-missing"), once per message.
 *
 * Since 0.159.2 code mode builds a settled change by itself (#1150), so the
 * address starts serving a new build of the app in the middle of the
 * person's session, without them pressing anything. A chunk the page did
 * not load before that is then the NEW build's to answer. Where the build
 * renamed it -- any chunk that imports the app's entry does, since the
 * entry's hash moves with every change -- the old name is a 404 and the
 * next Studio navigation into that route reloads the Studio.
 *
 * The mock serves the same app before and after the build, so here the
 * address's new build is a route that answers 404 for every chunk of the
 * app the page did not load before the build landed: what an old page asks
 * a new build for.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

test.setTimeout(240_000);

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.quickPreviews({ delayMs: 300 });
  await mock.serverBuilds({ delayMs: 1_500 });
});

/*
 * Known bug, pinned: TanStack reloads the Studio. Take the marker off with
 * the fix.
 */
test.fail(
  "a Studio navigation after code mode built a class change does not reload the Studio",
  async ({ page }) => {
    const loaded = new Set<string>();
    page.on("request", (request) => {
      if (request.frame() === page.mainFrame()) loaded.add(request.url());
    });
    // At `/val`, as `</>` on the site leaves the Studio.
    await arriveInCodeMode(page);
    expect(new URL(page.url()).pathname).toBe("/val");

    await mock.aiScript({
      steps: [
        {
          type: "tool",
          name: "write_files",
          arguments: {
            files: {
              "src/components/sections/HeroSection.tsx": `export default function HeroSection() {\n  return <section className="bg-black text-white"><div className="flex gap-6"><a className="bg-red-600">Kontakt</a></div></section>;\n}\n`,
            },
            message: "A gap and a red button in the hero",
          },
        },
      ],
      response: "Done.",
    });
    const reloads = await watchForReload(page);
    await send(page, "A gap and a red button on the hero buttons");
    const [write] = await toolCalls(1);
    expect(write.isError, JSON.stringify(write.result)).toBe(false);
    await expect
      .poll(async () => (await mock.serverBuildsMade()).length, {
        timeout: 60_000,
        message: "code mode did not build the change by itself",
      })
      .toBe(1);

    // The address serves the new build: what the page did not load before
    // it is the new build's, and the old names are gone.
    const servedBefore = new Set(loaded);
    await page.route(/[?&]tsr-split=/, (route) =>
      servedBefore.has(route.request().url())
        ? route.continue()
        : route.fulfill({ status: 404, body: "Not found" }),
    );

    // The assistant shows the person the content it is about: a Studio
    // navigation, from `/val` to `/val/~/…`.
    await mock.aiScript({
      steps: [
        {
          type: "tool",
          name: "navigate_to",
          arguments: { source_path: "/src/routes/_site.index.val.ts" },
        },
      ],
      response: "Here it is.",
    });
    await send(page, "Show me the page's content");
    await expect
      .poll(() => new URL(page.url()).pathname, {
        timeout: 30_000,
        message: "the Studio did not navigate",
      })
      .toMatch(/^\/val\/~/);
    await page.waitForTimeout(5_000);

    expect(await reloads()).toEqual([]);
  },
);
