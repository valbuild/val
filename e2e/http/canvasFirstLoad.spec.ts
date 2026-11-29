import { expect, test, type Page } from "@playwright/test";
import { enableCookie, mock, sessionCookie } from "./httpMode";

/**
 * Signed in, the page in the canvas answers the first time it is loaded.
 *
 * It did not after a browser restart: `/callback` gave `val_session` an
 * `Expires` and `val_enable` none, so the second went with the browser and
 * the first stayed. Without `val_enable` the page mounts none of Val's client
 * code and cannot answer; the canvas waited `ANSWER_TIMEOUT_MS` (8 s) for it,
 * went `no-answer`, and the notice's automatic enable (`shouldAutoEnable`)
 * took the frame through `/api/val/enable`, a second load. A `read_page` in
 * those eight seconds got no answer (bug 7 in
 * `docs/handoff/code-mode-rig-status.md`).
 *
 * Both now last as long as each other (`signInCookies.test.ts` drives
 * `/callback`). This is the canvas's half, with what a sign-in leaves. The
 * cookies are made here, as the other specs make `val_session`, because the
 * mock has no Val Build to sign in through.
 *
 * Draft mode is a session cookie too (`val_draft_mode` here, Next's own in
 * Next), so after a restart the first page still answers with draft mode
 * off, and the canvas turns it on at once: a second load, without the wait.
 * That is the `test.fail` below.
 */
test.use({
  storageState: {
    cookies: [sessionCookie("ada"), enableCookie()],
    origins: [],
  },
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

/** What the pages in the canvas said `ready` with, in order. */
async function watchReadies(page: Page): Promise<() => Promise<unknown[]>> {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const readies: unknown[] = [];
    Reflect.set(window, "__canvasReadies", readies);
    window.addEventListener("message", (event) => {
      const data: unknown = event.data;
      if (Reflect.get(Object(data), "val") !== "val-canvas") return;
      if (Reflect.get(Object(data), "type") !== "ready") return;
      readies.push(Reflect.get(Object(data), "draftMode"));
    });
  });
  return () =>
    page.evaluate(() => {
      const readies: unknown = Reflect.get(window, "__canvasReadies");
      return Array.isArray(readies) ? readies : [];
    });
}

/** Opens the Studio with the canvas, and waits for it to be live. */
async function openCanvas(page: Page): Promise<void> {
  await page.goto("/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1");
  const studio = page.locator("#val-shadow-root");
  // The notice is not there before the canvas is, so the frame first.
  await expect(studio.locator("iframe").first()).toBeAttached({
    timeout: 120_000,
  });
  await expect(
    studio.getByRole("status").filter({ hasText: /preview|no answer/i }),
    "the canvas never went live",
  ).toHaveCount(0, { timeout: 120_000 });
}

test("signed in, the first page in the canvas answers", async ({ page }) => {
  const readies = await watchReadies(page);
  await openCanvas(page);
  // The first document is the one without draft mode; that it said `ready`
  // at all is what it could not do without `val_enable`.
  expect((await readies())[0]).toBe(false);
});

test.fail(
  "signed in, the canvas loads its page once before it is live",
  async ({ page }) => {
    const pageLoads: string[] = [];
    page.on("request", (request) => {
      if (request.frame() === page.mainFrame()) return;
      if (request.resourceType() !== "document") return;
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/val/")) return;
      pageLoads.push(url.pathname + url.search);
    });
    await openCanvas(page);
    expect(pageLoads).toEqual(["/?val_canvas=1"]);
  },
);
