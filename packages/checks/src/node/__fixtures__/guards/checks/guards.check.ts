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

check("a post that comes back", async ({ page }) => {
  await page.goto("/elsewhere?to=back");
  await expect(page.getByText("Sent")).toBeVisible();
});
check("a post that stays away", async ({ page }) => {
  await page.goto("/elsewhere?to=away");
  await expect(page.getByText("Answered: thanks")).toBeVisible();
});

check("a service worker that posts", async ({ page }) => {
  await page.goto("/worker");
  await expect(page.getByText("Ready")).toBeVisible();
});
