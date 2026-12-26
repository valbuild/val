import { expect, test } from "@playwright/test";
import { contextAs, mock } from "./httpMode";
import { HTTP_APP_PORT } from "./config";

/**
 * Who an editor component's server functions are talking to.
 *
 * A server function is a public address, so `requireValEditor()` is all that
 * stands between a visitor and the key it uses. Only a server that requires a
 * session can show that: local development lets everyone through.
 */
const MODULE = "/src/routes/_site.integrations.val.ts";
const FORM = `/val/~${MODULE}?p=${encodeURIComponent('"/integrations"."sections".5')}`;
const APP = `http://localhost:${HTTP_APP_PORT}`;

test.beforeEach(() => mock.reset());

test("the component is told who is editing, and the server knows it too", async ({
  browser,
}) => {
  const context = await contextAs(browser, "ada");
  const page = await context.newPage();
  const asked = page.waitForRequest((request) =>
    request.url().includes("/_serverFn/"),
  );
  await page.goto(`${APP}${FORM}`);
  const frame = page.frameLocator('iframe[src="/val-editor"]');
  await expect(frame.getByText("Signed in as Ada Lovelace")).toBeVisible({
    timeout: 60_000,
  });
  // The project has no access settings, so they may do what needs a role
  await expect(frame.getByText("Wholesale enquiry")).toBeVisible();

  // The same request, from someone who is not signed in to Val
  const request = await asked;
  const headers = await request.allHeaders();
  delete headers.cookie;
  const visitor = await browser.newContext();
  const refused = await visitor.request.fetch(request.url(), {
    method: request.method(),
    headers: Object.fromEntries(
      Object.entries(headers).filter(([name]) => !name.startsWith(":")),
    ),
  });
  const body = await refused.text();
  expect(body).toContain("You are not signed in to Val");
  expect(body).not.toContain("Wholesale enquiry");
  await visitor.close();
  await context.close();
});
