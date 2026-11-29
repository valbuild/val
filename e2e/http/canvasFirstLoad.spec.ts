import { expect, test } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";

/**
 * Signed in, with no `val_enable` cookie on the site, the canvas loads its
 * page twice before it is live, eight seconds apart.
 *
 * The first load is the plain page: without `val_enable` it mounts none of
 * Val's client code, so it never says `ready`. The canvas waits
 * `ANSWER_TIMEOUT_MS` (8 s) for an answer that cannot come, goes
 * `no-answer`, and the notice's automatic enable (`shouldAutoEnable`) takes
 * the frame through `/api/val/enable`: a second load, which answers. A
 * `read_page` in those eight seconds gets no answer.
 *
 * Who is in that state: every context these specs build from
 * `sessionCookie()`, which is `val_session` alone -- and a real editor after
 * a browser restart, because `/callback` sets `val_session` with an `expires`
 * and `val_enable` without one (`ENABLE_COOKIE_VALUE`), so the first outlives
 * the second. A sign-in through `/authorize` sets both.
 *
 * `test.fail` until that is fixed; see `docs/handoff/code-mode-rig-status.md`,
 * bug 7, which this is the cause of.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

test.fail(
  "signed in without val_enable, the canvas loads its page once before it is live",
  async ({ page }) => {
    const pageLoads: string[] = [];
    page.on("request", (request) => {
      if (request.frame() === page.mainFrame()) return;
      if (request.resourceType() !== "document") return;
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/val/")) return;
      pageLoads.push(url.pathname + url.search);
    });
    await page.goto(
      "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",
    );
    const studio = page.locator("#val-shadow-root");
    // The notice is not there before the canvas is, so the frame first.
    await expect(studio.locator("iframe").first()).toBeAttached({
      timeout: 120_000,
    });
    await expect(
      studio.getByRole("status").filter({ hasText: /preview|no answer/i }),
      "the canvas never went live",
    ).toHaveCount(0, { timeout: 120_000 });
    expect(pageLoads).toEqual(["/?val_canvas=1"]);
  },
);
