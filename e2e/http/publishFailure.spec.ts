import { expect, test } from "@playwright/test";
import { mock, openHttpStudio, sessionCookie, writePatch } from "./httpMode";

/**
 * A publish that failed on our side, as the person sees it.
 *
 * Content fails a job whose step kept failing on the platform -- the loader
 * answering 503 to the canary, say -- with "verify failed 3 times: The canary
 * could not be published (503).". That sentence is for the log. The person
 * is told what happened in their terms, that their changes are kept, and
 * offered Try again; the raw text is under Details, for support.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

const RAW = "verify failed 3 times: The canary could not be published (503).";

test.beforeEach(async () => {
  await mock.reset();
});

test("a publish that failed on our side says so in the person's terms, with Details and Try again", async ({
  page,
}) => {
  await mock.enablePublishJobs();
  await mock.failNextSeal(RAW);
  await openHttpStudio(page);
  await writePatch(page, "/content/authors.val.ts", [
    { op: "replace", path: ["teddy", "name"], value: "Not out yet" },
  ]);

  const studio = page.locator("#val-shadow-root");
  const publish = studio
    .locator('[data-val-tour="publish"]')
    .getByRole("button");
  await expect(publish).toBeEnabled({ timeout: 30_000 });
  await publish.click();
  const confirm = studio.getByRole("dialog").getByRole("button", {
    name: /^Publish/,
  });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();

  const toast = studio
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Could not publish" });
  await expect(toast).toBeVisible({ timeout: 60_000 });
  await expect(toast).toContainText("Your changes were not published");
  await expect(toast).toContainText("your changes are kept");
  // The raw text is there for support, folded away.
  await expect(toast.getByText(RAW)).toBeHidden();
  await toast.getByText("Details", { exact: true }).click();
  await expect(toast.getByText(RAW)).toBeVisible();
  // And the action that can help: a retry, which publishes this time.
  await toast.getByRole("button", { name: "Try again" }).click();
  await expect
    .poll(
      async () =>
        (await mock.state()).publishRequests.map((r) => r.status.kind),
      { timeout: 60_000, message: "the retry did not go live" },
    )
    .toContain("live");
});
