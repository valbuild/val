import { expect } from "@playwright/test";
import { test } from "./studio";
import { NEXT_APP_URL } from "./apps";

/*
 * Against `examples/next`: `useVal` of an `.external()` record in a client
 * component. The TanStack half, with the draft, is
 * `tanstack/externalRecords.spec.ts`; what differs here is that the server
 * renders client components in a bundle of their own.
 */
test.use({ baseURL: NEXT_APP_URL });

const READ = "/api/val/external-content";

test("Next renders the entries on the server, hydrates from them, and fetches on navigation", async ({
  page,
}) => {
  const html = await (await page.request.get("/products")).text();
  expect(html).toContain("Print no. 120</li>");

  const reads: string[] = [];
  const logged: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(READ)) reads.push(req.url());
  });
  page.on("console", (message) => logged.push(message.text()));
  page.on("pageerror", (error) => logged.push(error.message));

  await page.goto("/products");
  const items = page.getByTestId("products").locator("li");
  await expect(items).toHaveCount(120);
  const link = page.getByRole("link", { name: "About products" });
  await expect
    .poll(() =>
      link.evaluate((el) =>
        Object.keys(el).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
  expect(reads).toEqual([]);
  expect(
    logged.filter((line) => /hydrat|did not match|mismatch/i.test(line)),
  ).toEqual([]);

  // A page that read nothing, then a client navigation to one that does.
  await page.goto("/products/about");
  const back = page.getByRole("link", { name: "Products" });
  await expect
    .poll(() =>
      back.evaluate((el) =>
        Object.keys(el).some((key) => key.startsWith("__reactProps")),
      ),
    )
    .toBe(true);
  await page.evaluate(() => {
    document.documentElement.dataset.sameDocument = "yes";
  });
  await back.click();
  await expect(items).toHaveCount(120);
  await expect(page.locator("html")).toHaveAttribute(
    "data-same-document",
    "yes",
  );
  // One entry by key, and the record in two pages.
  expect(reads.length).toBe(3);
});
