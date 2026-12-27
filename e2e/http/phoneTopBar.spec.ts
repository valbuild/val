import { expect, test } from "@playwright/test";
import { MOCK_PROPOSAL } from "./config";
import { mock, openHttpStudio, sessionCookie } from "./httpMode";

/**
 * On a phone the top bar holds the menu, the mark, where you are, Undo,
 * Search, Publish and its caret, and the account. The last one is what an
 * extra button pushes off the screen.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
});

for (const width of [375, 390]) {
  test(`everything in the bar fits at ${width}px`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 760 });
    await openHttpStudio(page, "/val/~");
    const bar = page
      .locator("header")
      .filter({ has: page.getByRole("button", { name: "Open navigation" }) });
    // The location chip: what makes this bar fuller than local dev's.
    await expect(
      bar.getByRole("button", { name: /^On the site/ }),
    ).toBeVisible();
    await expect(
      bar.getByRole("button", { name: "Nothing to undo" }),
    ).toBeVisible();
    await expect(bar.getByRole("button", { name: "Publish" })).toBeVisible();
    await testInfo.attach("bar", {
      body: await bar.screenshot(),
      contentType: "image/png",
    });
    await page.screenshot({ path: testInfo.outputPath("bar.png") });

    const barBox = await bar.boundingBox();
    const account = await bar
      .getByRole("button", { name: /^Account/ })
      .boundingBox();
    if (barBox === null || account === null) throw Error("Not drawn");
    expect(account.x + account.width).toBeLessThanOrEqual(
      barBox.x + barBox.width,
    );
  });
}
