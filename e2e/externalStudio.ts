import { expect, type Browser, type Page } from "@playwright/test";

/**
 * What an editor does to the entries of the showcase's external records, by the
 * controls they do it with, and what a visitor then sees. Shared by the two
 * modes' specs (`tanstack/` and `tanstack-http/`).
 */
export const PRODUCTS = "/src/content/products.val.ts";
export const SHOP = "/src/content/shop.val.ts";

const studio = (page: Page) => page.locator("#val-shadow-root");

/** The heading's button with this icon: they have no words of their own. */
const tool = (page: Page, icon: string) =>
  studio(page).locator(`button:has(svg.lucide-${icon})`).first();

export async function addProduct(
  page: Page,
  key: string,
  title: string,
): Promise<void> {
  await tool(page, "plus").click();
  const dialog = studio(page).getByRole("dialog");
  await dialog.getByRole("textbox").fill(key);
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page).toHaveURL(new RegExp(key));
  await retitle(page, title);
}

/** The title of the entry that is open, typed over. */
export async function retitle(page: Page, title: string): Promise<void> {
  const field = studio(page).getByRole("textbox").first();
  await field.fill(title);
  await field.press("Tab");
}

export async function removeOpenEntry(page: Page): Promise<void> {
  await tool(page, "trash").click();
  await studio(page)
    .getByRole("dialog")
    .getByRole("button", { name: "Delete" })
    .click();
}

/** From the list: found by searching it, and opened. */
export async function openEntry(page: Page, title: string): Promise<void> {
  await studio(page).getByLabel("Search entries").fill(title);
  await studio(page).getByText(title, { exact: true }).first().click();
  await expect(studio(page).getByRole("textbox").first()).toHaveValue(title);
}

/** On the shop's page: the product it features. */
export async function featureProduct(page: Page, title: string): Promise<void> {
  await studio(page).getByRole("combobox").first().click();
  await studio(page).getByPlaceholder("Search entries...").fill(title);
  await studio(page).getByRole("option", { name: title }).click();
  await expect(studio(page).getByRole("combobox").first()).toContainText(title);
}

/**
 * The products page as someone with no session and no draft reads it, loaded
 * again until it says what it should.
 */
export async function visitorSees(
  browser: Browser,
  baseURL: string | undefined,
  expected: (page: Page) => Promise<void>,
): Promise<void> {
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  try {
    await expect(async () => {
      await page.goto("/products");
      await expected(page);
    }).toPass({ timeout: 30_000 });
  } finally {
    await context.close();
  }
}
