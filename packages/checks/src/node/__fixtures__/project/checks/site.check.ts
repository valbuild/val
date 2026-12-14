import { check, expect, signIn } from "@valbuild/checks";
import { HEADING } from "./shared";

check("front page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADING);
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.getByRole("link", { name: "Blog" })).toBeVisible();
});

check("missing page", async ({ page }) => {
  await page.goto("/missing");
});

check("heading is wrong", { timeout: 3_000 }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Not there" })).toBeVisible({
    timeout: 500,
  });
});

check("console noise", async ({ page }) => {
  await page.goto("/console");
});

check("console strict", { failOnConsole: true }, async ({ page }) => {
  await page.goto("/console");
});

check(
  "console allowed",
  { failOnConsole: { allow: [/expected noise/] } },
  async ({ page }) => {
    await page.goto("/console");
  },
);

check("order without writes", async ({ page }) => {
  await page.goto("/order");
  await page.getByRole("button", { name: "Order" }).click();
  await expect(page.getByText("Ordered")).toBeVisible({ timeout: 2_000 });
});

check("order with writes", { writes: true }, async ({ page }) => {
  await page.goto("/order");
  await page.getByRole("button", { name: "Order" }).click();
  await expect(page.getByText("Ordered")).toBeVisible();
});

check("headers", async ({ page }) => {
  await page.goto("/headers");
  await expect(page.getByText("val-check:", { exact: false })).toBeVisible();
});

check("flaky page", async ({ page }) => {
  await page.goto("/flaky");
});

check("draft mode", async ({ page }) => {
  await page.goto("/draft");
  await expect(page.getByText("draft: on")).toBeVisible();
});

check("too slow", { timeout: 1_000 }, async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Never" }).click({ timeout: 5_000 });
});

check("dashboard", { signIn: "member" }, async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByText("Hi, Test Member")).toBeVisible();
});

check("needs a secret", { signIn: "secretive" }, async ({ page }) => {
  await page.goto("/dashboard");
});

signIn("member", async ({ page, secrets }) => {
  await page.goto("/login");
  await page.getByLabel("Name").fill(secrets.CHECK_MEMBER_NAME);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/dashboard/);
});

signIn("secretive", async ({ page, secrets }) => {
  await page.goto("/login");
  await page.getByLabel("Name").fill(secrets.NOT_SET_ANYWHERE);
});
