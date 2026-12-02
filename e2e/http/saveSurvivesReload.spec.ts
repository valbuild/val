import { expect, test } from "@playwright/test";
import { mock, openHttpStudio, sessionCookie } from "./httpMode";

/**
 * A reload while an image's patch is still being saved keeps the image.
 *
 * Adding an image is two requests: its bytes, then the patch that names them
 * (`PUT /patches`). A person who reloads, or leaves, between the two used to
 * lose the image they had just added, with the bytes already uploaded: the
 * page took the save with it. `remoteImages.spec.ts` reloads right after the
 * upload too, and failed on a slow CI runner for exactly this reason.
 *
 * The save is made slow at the content service (`patchSaveDelay`), the edge
 * this test owns, so the reload lands while `PUT /patches` is on its way.
 */

const FIELDS = "/content/remoteFields.val.ts";
const IMAGE = "e2e/fixtures/blue-8x8.png";

test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

test.describe.configure({ mode: "serial" });

test.beforeEach(async () => {
  await mock.reset();
});

test("an image whose save is still on its way when the Studio reloads is there after the reload", async ({
  page,
}) => {
  await mock.patchSaveDelay(3_000);
  await openHttpStudio(page, `/val/~${FIELDS}?p=%22image%22`);
  const picker = page
    .locator("#val-shadow-root")
    .locator('input[id^="img_input:"]')
    .first();
  await expect(picker).toBeEnabled({ timeout: 30_000 });

  const saving = page.waitForRequest(
    (request) =>
      request.method() === "PUT" && request.url().includes("/api/val/patches"),
    { timeout: 30_000 },
  );
  await picker.setInputFiles(IMAGE);
  await saving;
  // The bytes are on the service; the patch that names them is not yet.
  const [file] = (await mock.state()).patchFiles;
  expect(file, "the image's bytes did not reach the service").toBeDefined();
  expect((await mock.state()).patches).toEqual([]);
  const filename = file.filePath.slice(file.filePath.lastIndexOf("/") + 1);

  // Leave while the save is on its way.
  await page.goto(`/val/~${FIELDS}`);

  // The save finished without the page that started it...
  await expect
    .poll(async () => (await mock.state()).patches.length, {
      timeout: 20_000,
      message: "the save was lost with the page",
    })
    .toBe(1);
  // ...and the reloaded Studio shows the image.
  await expect(
    page.locator("#val-shadow-root").locator(`img[src*="${filename}"]`).first(),
    "the reloaded Studio does not show the image",
  ).toBeAttached({ timeout: 30_000 });
});
