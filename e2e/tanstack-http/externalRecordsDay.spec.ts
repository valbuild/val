import { expect, type Page, test } from "@playwright/test";
import { externalStore } from "../externalStore";
import {
  addProduct,
  featureProduct,
  openEntry,
  PRODUCTS,
  removeOpenEntry,
  retitle,
  SHOP,
  visitorSees,
} from "../externalStudio";
import { navigateStudio } from "../studio";
import { mock, openHttpStudio, sessionCookie } from "./httpMode";

/**
 * An ordinary day with content that lives in the app's own store, on a
 * deployed site: a publish is a commit in the project's repository, and what
 * is in the store is put there before it and removed after. The rest of the
 * day is `tanstack/externalRecordsDay.spec.ts`.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});
test.describe.configure({ mode: "serial", timeout: 3 * 60_000 });

const store = externalStore("http");
test.beforeEach(async () => {
  await mock.reset();
  store.reset();
});
test.afterAll(async () => {
  await mock.enablePublishJobs(false);
  store.reset();
});

const studio = (page: Page) => page.locator("#val-shadow-root");
const publishButton = (page: Page) =>
  studio(page).locator('[data-val-tour="publish"]').getByRole("button");

async function publish(page: Page) {
  await expect(publishButton(page)).toBeEnabled({ timeout: 30_000 });
  await publishButton(page).click();
  const confirm = studio(page)
    .getByRole("dialog")
    .getByRole("button", { name: /^Publish/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
}

/** One of each: added and featured, changed, removed. */
async function editTheShop(page: Page) {
  await openHttpStudio(page, `/val/~${PRODUCTS}`);
  await addProduct(page, "tea", "Green tea");
  await navigateStudio(page, `/val/~${PRODUCTS}`);
  await openEntry(page, "Print no. 117");
  await retitle(page, "Print no. 117, sold out");
  await navigateStudio(page, `/val/~${PRODUCTS}`);
  await openEntry(page, "Print no. 118");
  await removeOpenEntry(page);
  await navigateStudio(page, `/val/~${SHOP}`);
  await featureProduct(page, "Green tea");
}

const writes = () =>
  store.writes().map(({ did, keys }) => [did, [...keys].sort()]);

async function siteFollows(
  browser: Parameters<typeof visitorSees>[0],
  baseURL: string | undefined,
) {
  await visitorSees(browser, baseURL, async (site) => {
    const products = site.getByTestId("products");
    await expect(products).toContainText("Green tea");
    await expect(products).toContainText("Print no. 117, sold out");
    await expect(products).not.toContainText("Print no. 118");
  });
}

test("a product is added, changed and removed: put, commit, delete", async ({
  page,
  browser,
  baseURL,
}) => {
  await editTheShop(page);
  await publish(page);
  await siteFollows(browser, baseURL);
  await expect(publishButton(page)).toBeDisabled();

  expect(writes()).toEqual([
    ["put", ["print-117", "tea"]],
    ["delete", ["print-118"]],
  ]);
  const { commits } = await mock.state();
  expect(commits).toHaveLength(1);
  const committedAt = Date.parse(commits[0].createdAt);
  const [put, removed] = store.writes();
  expect(put.at).toBeLessThanOrEqual(committedAt);
  expect(committedAt).toBeLessThanOrEqual(removed.at);
  // The page is in the repository, and the products are not.
  expect(await mock.committedSource(SHOP)).toContain('"tea"');
  expect(await mock.committedSource(PRODUCTS)).toBeNull();
});

test("a commit that fails is published again, and nothing is stored twice", async ({
  page,
  browser,
  baseURL,
}) => {
  await editTheShop(page);
  await mock.failNextCommit("The repository could not be written to");
  await publish(page);
  await expect(
    studio(page).getByText("Could not publish").first(),
  ).toBeVisible();
  await expect(
    studio(page)
      .getByText(/were saved before that, and are live/)
      .first(),
  ).toBeVisible();
  // Nothing removed: the page that would no longer need it is not out.
  expect(writes()).toEqual([["put", ["print-117", "tea"]]]);
  expect((await mock.state()).commits).toHaveLength(0);

  await publish(page);
  await siteFollows(browser, baseURL);
  expect(writes()).toEqual([
    ["put", ["print-117", "tea"]],
    ["delete", ["print-118"]],
  ]);
  expect((await mock.state()).commits).toHaveLength(1);
});

test("where a publish is a job, the job runs to live without the products", async ({
  page,
  browser,
  baseURL,
}) => {
  await mock.enablePublishJobs();
  await editTheShop(page);
  // A Studio that cannot build here does it in a tab of its own.
  await publish(page);
  await expect
    .poll(
      async () =>
        (await mock.state()).publishRequests.map(({ status }) => status.kind),
      { timeout: 90_000, message: "the job never went live" },
    )
    .toEqual(["live"]);
  await siteFollows(browser, baseURL);
  expect(writes()).toEqual([
    ["put", ["print-117", "tea"]],
    ["delete", ["print-118"]],
  ]);
  const [job] = (await mock.state()).publishJobs;
  expect(job.done).toBe("sealed");
  expect(job.patches).toHaveLength(1);
  expect(await mock.committedSource(PRODUCTS)).toBeNull();
});
