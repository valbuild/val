import { check, expect, signIn } from "@valbuild/checks";

/*
 * The site's own login, as a named sign-in: it runs once per run of the
 * checks, and every check that names it starts signed in.
 *
 * The example's sign-in takes any name (`src/auth/session.ts`), so the
 * "credential" is a name, from the check secrets: `.env.checks` here, passed
 * with `npx val check --env-file .env.checks`. A real site's test user would
 * have an email and a password there, never a real person's.
 *
 * The button waits for hydration (`_site.login.tsx`), so waiting for it to be
 * enabled is waiting for the handler that signs in. Signing in posts to a
 * server function: a sign-in may, without `writes`, since that is what it is
 * for.
 */
signIn("member", async ({ page, secrets }) => {
  await page.goto("/login?redirect=%2Fdashboard");
  const button = page.getByRole("button", { name: "Sign in" });
  await expect(button).toBeEnabled();
  await page.getByLabel("Name").fill(secrets.CHECK_MEMBER_NAME);
  await button.click();
  await expect(page).toHaveURL(/\/dashboard/);
});

check("dashboard greets the member", { signIn: "member" }, async ({ page }) => {
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
  await expect(page.getByText("Signed in as Check Member")).toBeVisible();
});
