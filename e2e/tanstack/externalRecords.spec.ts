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

test("the Studio lists the store's entries, opens one and edits it", async ({
  page,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await expect(page.getByText("Coffee beans")).toBeVisible();
  await page.getByLabel("Search entries").fill("no. 118");
  await expect(page.getByText("Coffee beans")).toHaveCount(0);
  await page.getByText("Print no. 118").click();
  const title = page.getByRole("textbox").first();
  await expect(title).toHaveValue("Print no. 118");
  // Saved: the page is another document, and reads the server's draft.
  const saved = page.waitForResponse(
    async (res) =>
      res.request().method() === "PUT" &&
      res.url().includes("/api/val/patches") &&
      (res.request().postData() ?? "").includes("118, signed"),
  );
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(", signed");
  await saved;

  await page.goto("/api/val/enable?redirect_to=/products");
  await expect(page.getByTestId("products")).toContainText(
    "Print no. 118, signed",
    { timeout: 20_000 },
  );
});

test("saving an edit writes it to the store, for every visitor", async ({
  page,
  browser,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}?p="print-117"`);
  // An entry no other spec reads: the store is the dev server's, and stays.
  const title = page.getByRole("textbox").first();
  await expect(title).toHaveValue("Print no. 117");
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(", sold out");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const visitor = await browser.newContext();
  const theirs = await visitor.newPage();
  await expect(async () => {
    await theirs.goto("/products");
    await expect(theirs.getByTestId("products")).toContainText(
      "Print no. 117, sold out",
    );
  }).toPass({ timeout: 20_000 });
  await visitor.close();
  // The Studio shows it, with nothing left to save.
  await expect(title).toHaveValue("Print no. 117, sold out");
  await expect(
    page.getByRole("button", { name: "Save to disk" }),
  ).toBeDisabled();
});

test("a new entry does not take a key the store already has", async ({
  page,
}) => {
  await openStudio(page, `/val/~${PRODUCTS}`);
  await expect(page.getByText("Coffee beans")).toBeVisible();
  // Past the first page of the list, so the form cannot see that it is taken.
  await page.locator("button:has(svg.lucide-plus)").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("print-118");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(dialog.getByRole("alert")).toContainText("is taken");

  await dialog.getByRole("textbox").fill("a-new-print");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page).toHaveURL(/a-new-print/);
});
