import { check, expect } from "@valbuild/checks";

// Two names, one slug.
check("Front page", async ({ page }) => {
  await page.goto("/missing");
});
check("front-page", async ({ page }) => {
  await page.goto("/missing");
});

check(
  "the same noise twice",
  { failOnConsole: { allow: [/expected noise/g] } },
  async ({ page }) => {
    await page.goto("/console-twice");
  },
);

check("a service worker that posts", async ({ page }) => {
  await page.goto("/worker");
  await expect(page.getByText("Ready")).toBeVisible();
});
