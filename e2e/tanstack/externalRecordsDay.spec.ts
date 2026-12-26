import { readFileSync, writeFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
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
import { navigateStudio, openStudio, patchThroughStore, test } from "../studio";

/**
 * An ordinary day with content that lives in the app's own store: an editor
 * at the Studio's controls, and a visitor on the site. In local development;
 * the same publish on a deployed site is
 * `tanstack-http/externalRecordsDay.spec.ts`. What can go wrong in between is
 * in `scenarios/src/externalPublish.scenario.test.ts`.
 */
const store = externalStore("fs");

/** Saving writes the showcase's own files, which git tracks: put back after. */
const SITE = "/src/content/site.val.ts";
const files = [SITE, SHOP].map((path) => `examples/tanstack${path}`);
const written = files.map((path) => readFileSync(path, "utf8"));
const putBack = () => {
  store.reset();
  files.forEach((path, i) => {
    if (readFileSync(path, "utf8") !== written[i]) {
      writeFileSync(path, written[i]);
    }
  });
};
test.beforeEach(putBack);
test.afterEach(putBack);

const studio = (page: Page) => page.locator("#val-shadow-root");
const saveButton = (page: Page) =>
  studio(page).getByRole("button", { name: "Save", exact: true });

async function save(page: Page) {
  await saveButton(page).click();
  await expect(
    studio(page).getByRole("button", { name: "Save to disk" }),
  ).toBeDisabled();
}

test("a product is added, changed and removed, and the site follows", async ({
  page,
  browser,
  baseURL,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await addProduct(page, "tea", "Green tea");
  await save(page);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("products")).toContainText("Green tea");
    await expect(site.getByTestId("count")).toHaveText("120 products");
  });

  await retitle(page, "Black tea");
  await save(page);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("products")).toContainText("Black tea");
    await expect(site.getByTestId("products")).not.toContainText("Green tea");
  });

  await removeOpenEntry(page);
  await save(page);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("products")).not.toContainText("tea");
    await expect(site.getByTestId("count")).toHaveText("119 products");
  });
  expect(store.writes().map(({ did, keys }) => [did, keys])).toEqual([
    ["put", ["tea"]],
    ["put", ["tea"]],
    ["delete", ["tea"]],
  ]);
});

test("a new product and the page that features it go out together", async ({
  page,
  browser,
  baseURL,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await addProduct(page, "tea", "Green tea");
  await navigateStudio(page, `/val/~${SHOP}`);
  await featureProduct(page, "Green tea");
  await save(page);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("featured")).toContainText("Green tea");
    await expect(site.getByTestId("products")).toContainText("Green tea");
  });
});

test("a product a page features cannot be removed", async ({
  page,
  browser,
  baseURL,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await openEntry(page, "Coffee beans");
  // Not offered, with the way to what uses it.
  await studio(page).locator("button:has(svg.lucide-trash)").first().click();
  await expect(studio(page).getByRole("dialog")).toContainText(
    "This record has 1 reference that must be updated first",
  );

  // Nor published when the removal came from somewhere else.
  await patchThroughStore(page, PRODUCTS, [
    { op: "remove", path: ["coffee-beans"] },
  ]);
  await page.keyboard.press("Escape");
  await saveButton(page).click();
  const notice = studio(page).getByText(/'coffee-beans' cannot be removed/);
  await expect(notice.first()).toBeVisible();
  await expect(notice.first()).toContainText('shop.val.ts?p="featured"');
  expect(store.writes()).toEqual([]);
  await visitorSees(browser, baseURL, (site) =>
    expect(site.getByTestId("featured")).toContainText("Coffee beans"),
  );
});

test("a product is found in a long list, by paging and by searching", async ({
  page,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  const more = studio(page).getByRole("button", { name: "Load more" });
  await expect(studio(page).getByText("Coffee beans")).toBeVisible();
  await expect(studio(page).getByText("Print no. 118")).toHaveCount(0);
  await more.click();
  await more.click();
  await expect(more).toHaveCount(0);
  // Only the rows in view are drawn, so this is the end of the list.
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 100_000);
  await expect(studio(page).getByText("Print no. 118")).toBeVisible();

  await studio(page).getByLabel("Search entries").fill("no. 11");
  await expect(studio(page).getByText("Coffee beans")).toHaveCount(0);
  await expect(
    studio(page).getByText("Print no. 11", { exact: true }),
  ).toBeVisible();
  await studio(page).getByLabel("Search entries").fill("no such thing");
  await expect(studio(page).getByText("No entries found.")).toBeVisible();
});

test("while the store is down it is said, and the rest of the site is still edited", async ({
  page,
  browser,
  baseURL,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await openEntry(page, "Print no. 117");
  await retitle(page, "Print no. 117, sold out");

  store.goDown();
  await navigateStudio(page, `/val/~${SITE}`);
  const tagline = studio(page).getByRole("textbox").nth(1);
  await tagline.fill("Still open while the shop is down");
  await tagline.press("Tab");
  await saveButton(page).click();
  // In words, and what to do: the ordinary edit is on the site, the other kept.
  await expect(
    studio(page).getByText("Some changes are not published yet.").first(),
  ).toBeVisible();
  await expect(
    studio(page)
      .getByText(/Your changes are kept: publish again/)
      .first(),
  ).toBeVisible();
  expect(readFileSync(files[0], "utf8")).toContain(
    "Still open while the shop is down",
  );

  await openStudio(page, `/val/~${PRODUCTS}`);
  const alert = studio(page).getByRole("alert").filter({ hasText: "entries" });
  const again = studio(page).getByRole("button", { name: "Try again" });
  await expect(alert).toContainText("The entries could not be loaded.");
  await expect(alert).toContainText("did not answer");
  await expect(again).toBeVisible();
  store.comeBack();
  await again.click();
  await expect(studio(page).getByText("Coffee beans")).toBeVisible();

  await save(page);
  await visitorSees(browser, baseURL, (site) =>
    expect(site.getByTestId("products")).toContainText(
      "Print no. 117, sold out",
    ),
  );
});

test("Try again is not offered when it cannot help", async ({ page }) => {
  store.goDown("broken");
  await openStudio(page, `/val/~${PRODUCTS}`);
  await expect(
    studio(page).getByText("The entries could not be loaded."),
  ).toBeVisible();
  await expect(
    studio(page).getByRole("button", { name: "Try again" }),
  ).toHaveCount(0);
});

test("a read-only record is shown, and nothing in it can be changed", async ({
  page,
}) => {
  /** Add, duplicate, rename and delete, by the icons they have for a name. */
  const tools = studio(page)
    .locator(
      ["plus", "copy", "square-pen", "trash"]
        .map((icon) => `button:has(svg.lucide-${icon})`)
        .join(", "),
    )
    .filter({ visible: true });
  await openStudio(page, `/val/~${PRODUCTS}?p="print-001"`);
  await expect(studio(page).getByRole("textbox").first()).toBeEditable();
  // The same question of a record that can be changed: it finds them.
  await expect(tools).toHaveCount(3);

  await navigateStudio(page, "/val/~/src/content/suppliers.val.ts");
  await expect(studio(page).getByText("Nordic Roast")).toBeVisible();
  await expect(tools).toHaveCount(0);
  await studio(page).getByText("Nordic Roast").click();
  const fields = studio(page).getByRole("textbox");
  await expect(fields.first()).toHaveValue("Nordic Roast");
  await expect(tools).toHaveCount(0);
  await expect(fields).toHaveCount(2);
  for (const field of await fields.all()) {
    await expect(field).not.toBeEditable();
  }
});

test("a server-only record is edited in the Studio, and only the server reads it", async ({
  page,
  browser,
  baseURL,
}) => {
  const NOTES = "/src/content/stockNotes.val.ts";
  await openStudio(page, `/val/~${NOTES}`);
  await studio(page).getByText("Back in stock on Monday").click();
  await retitle(page, "Back in stock today");
  await save(page);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("note")).toHaveText("Back in stock today");
    // What the page does not show is nowhere in it.
    expect(await site.content()).not.toContain("Late supplier");
    const asked = await site.request.get(
      `/api/val/external-content?path=${NOTES}`,
    );
    expect(asked.status()).toBe(404);
  });
});

test("a visitor never learns of a product only editors may see", async ({
  page,
  browser,
  baseURL,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await visitorSees(browser, baseURL, async (site) => {
    await expect(site.getByTestId("count")).toHaveText("119 products");
    await expect(site.getByTestId("products").locator("li")).toHaveCount(119);
    const byKey = await site.request.get(
      `/api/val/external-content?path=${PRODUCTS}&key=next-seasons-mug`,
    );
    expect(await byKey.json()).toMatchObject({ entries: [] });
  });
});
