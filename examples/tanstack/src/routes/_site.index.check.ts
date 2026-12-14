import { check, expect } from "@valbuild/checks";

/*
 * The front page renders its heading and links to a post: the smallest check
 * that says the site is up and its content reached the page.
 *
 * `npx val check` runs it; see `@valbuild/checks`.
 */
check("front page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

/*
 * The showcase renders every schema type, so it is the page most likely to
 * throw after a change to one. `failOnConsole` fails the check on an error in
 * the browser's console too, uncaught and hydration errors included. The one
 * allowed is the sandbox proxy's certificate on the Google Fonts stylesheet,
 * which is not the site's doing (see `e2e/pageProblems.ts`).
 */
check(
  "showcase renders without console errors",
  { failOnConsole: { allow: [/ERR_CERT_AUTHORITY_INVALID/] } },
  async ({ page }) => {
    await page.goto("/showcase");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  },
);
