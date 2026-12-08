import { expect, test, type Page } from "@playwright/test";
import { mock, sessionCookie, signInCookies } from "./httpMode";

/**
 * Signed in, the canvas loads its page once, and that page answers in draft
 * mode.
 *
 * After a browser restart it loaded it two or three times. `/callback` gave
 * `val_session` an `Expires` and `val_enable` and draft mode none, so those
 * went with the browser and the session stayed:
 *
 * - Without `val_enable` the page mounts none of Val's client code and cannot
 *   answer. The canvas waited `ANSWER_TIMEOUT_MS` (8 s), went `no-answer`,
 *   and the notice's automatic enable (`shouldAutoEnable`) took the frame
 *   through `/api/val/enable`: a second load. A `read_page` in those eight
 *   seconds got no answer (bug 7 in `docs/handoff/code-mode-rig-status.md`).
 * - With `val_enable` and no draft mode, the page answered at once with
 *   draft mode off, and the canvas turned it on the same way: a second load,
 *   without the wait.
 *
 * All three now run out together (`signInCookies.test.ts` drives `/callback`;
 * `valDraftMode.test.ts` the TanStack cookie). This is the canvas's half,
 * with the cookies a sign-in leaves -- made here, as the other specs make
 * `val_session`, because the mock has no Val Build to sign in through.
 *
 * Next's draft-mode cookie is Next's, takes no expiry, and still goes with
 * the browser: a Next site keeps the second, quick load after a restart.
 */
test.use({
  storageState: { cookies: signInCookies("ada"), origins: [] },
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

test("signed in, the canvas loads its page once, in draft mode", async ({
  page,
}) => {
  const pageLoads: string[] = [];
  page.on("request", (request) => {
    if (request.frame() === page.mainFrame()) return;
    if (request.resourceType() !== "document") return;
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/val/")) return;
    pageLoads.push(url.pathname + url.search);
  });
  const readies = await watchReadies(page);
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
  // The notice can be absent for a moment before the canvas reports it is
  // connecting, so the page's answer is waited for, not assumed.
  await expect
    .poll(async () => (await readies()).length, {
      message: "the page in the canvas never said ready",
      timeout: 120_000,
    })
    .toBeGreaterThan(0);
  expect((await readies())[0]).toBe(true);
  expect(pageLoads).toEqual(["/?val_canvas=1"]);
});

/**
 * The cookies as the BROWSER keeps them, from a real answer: a context made
 * with `signInCookies()` is handed its expiries, and so cannot show that the
 * server's `Set-Cookie` gets them across. It did not: `Expires` was written
 * with `toISOString()`, which browsers drop (`serializeCookie.test.ts`).
 */
test.describe("turning preview on while signed in", () => {
  test.use({
    storageState: { cookies: [sessionCookie("ada")], origins: [] },
  });

  test("keeps val_enable and draft mode for as long as the session", async ({
    page,
    baseURL,
  }) => {
    await page.goto(
      `/api/val/enable?redirect_to=${encodeURIComponent(`${baseURL}/`)}`,
    );
    const cookies = await page.context().cookies();
    const expiryOf = (name: string) =>
      cookies.find((cookie) => cookie.name === name)?.expires ?? -1;
    const session = expiryOf("val_session");
    expect(session).toBeGreaterThan(Date.now() / 1000);
    // Within the second or two between the JWT's `exp` and the cookie's.
    for (const name of ["val_enable", "val_draft_mode"]) {
      expect(
        Math.abs(expiryOf(name) - session),
        `${name} expires at ${expiryOf(name)}, the session at ${session}`,
      ).toBeLessThanOrEqual(2);
    }
  });
});
