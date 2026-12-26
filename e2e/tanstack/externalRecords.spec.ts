import { expect, type Page } from "@playwright/test";
import { openStudio, patchThroughStore, test } from "../studio";

/**
 * `useVal` of an `.external()` record in a real page: the server render reads
 * through the adapter and carries what it read, the browser hydrates from that
 * without asking again, and a client navigation asks and suspends.
 */
const READ = "/api/val/external-content";
const PRODUCTS = "/src/content/products.val.ts";
/** 118 prints and the coffee: every row but the one an editor alone sees. */
const PUBLISHED_ROWS = 119;

/**
 * Follows a link of the site's menu WITHOUT leaving the document: once React
 * has hydrated it (before that a click is a page load, which reads on the
 * server), checked by a mark a page load would lose.
 */
async function navigate(page: Page, name: string) {
  const link = page.getByRole("link", { name, exact: true });
  await expect
    .poll(() =>
      link.evaluate((el) =>
        Object.keys(el).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
  await page.evaluate(() => {
    document.documentElement.dataset.sameDocument = "yes";
  });
  await link.click();
}

async function expectSameDocument(page: Page) {
  await expect(page.locator("html")).toHaveAttribute(
    "data-same-document",
    "yes",
  );
}

test("a page load renders the entries on the server and fetches none in the browser", async ({
  page,
}) => {
  const html = await (await page.request.get("/products")).text();
  expect(html).toContain("Print no. 118");

  const reads: string[] = [];
  const logged: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(READ)) reads.push(req.url());
  });
  page.on("console", (message) => logged.push(message.text()));
  page.on("pageerror", (error) => logged.push(error.message));
  await page.goto("/products");
  await expect(page.getByTestId("products").locator("li")).toHaveCount(
    PUBLISHED_ROWS,
  );
  // Hydrated, and away and back again: still what the server read.
  await navigate(page, "Home");
  await expect(page.getByTestId("products")).toHaveCount(0);
  await navigate(page, "Products");
  await expect(page.getByTestId("featured")).toContainText("Coffee beans");
  await expectSameDocument(page);
  expect(reads).toEqual([]);
  expect(
    logged.filter((line) => /hydrat|did not match|mismatch/i.test(line)),
  ).toEqual([]);
});

test("a client navigation reads them from the endpoint, a page at a time", async ({
  page,
}) => {
  await page.goto("/");
  const reads: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(READ)) reads.push(req.url());
  });
  await navigate(page, "Products");
  await expect(page.getByTestId("products").locator("li")).toHaveCount(
    PUBLISHED_ROWS,
  );
  await expectSameDocument(page);
  await expect(page.getByTestId("featured")).toContainText("Coffee beans");
  await expect(page.locator("main")).not.toContainText("Next season's mug");
  // One entry by key, and the record in two pages of at most 100.
  expect(reads).toHaveLength(3);
});

test("an editor in draft mode sees their edit, and a visitor does not", async ({
  page,
  browser,
}) => {
  await openStudio(page);
  await patchThroughStore(page, PRODUCTS, [
    { op: "replace", path: ["coffee-beans", "title"], value: "Edited beans" },
  ]);
  await page.goto("/api/val/enable?redirect_to=/products");
  await expect(page.getByTestId("featured")).toContainText("Edited beans", {
    timeout: 20_000,
  });
  const visitor = await browser.newContext();
  const theirs = await visitor.newPage();
  await theirs.goto("/products");
  await expect(theirs.getByTestId("featured")).toContainText("Coffee beans");
  await visitor.close();
});

test("a reference picks an entry of the store, found by searching it", async ({
  page,
}) => {
  await openStudio(page, "/val/~/src/content/shop.val.ts");
  const field = page.getByRole("combobox").filter({ hasText: "Coffee beans" });
  // What the entry is called, from its own preview: not its key.
  await expect(field).toContainText("129 kr");
  await field.click();
  const options = page.getByRole("listbox", { name: "Entries" });
  await expect(
    options.getByRole("option", { name: /Print no\. 1 / }),
  ).toBeVisible();
  // Past the first page, so only the store can find it.
  await page.getByPlaceholder("Search entries...").fill("no. 118");
  await expect(options.getByRole("option")).toHaveCount(1);
  await options.getByRole("option", { name: /Print no\. 118/ }).click();
  await expect(
    page.getByRole("combobox").filter({ hasText: "Print no. 118" }),
  ).toBeVisible();

  await page.goto("/api/val/enable?redirect_to=/products");
  await expect(page.getByTestId("featured")).toContainText("Print no. 118", {
    timeout: 20_000,
  });
});
