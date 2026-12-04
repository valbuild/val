import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import {
  mock,
  openCodeMode,
  openHttpStudio,
  sessionCookie,
  turn,
} from "./codeModeStudio";

/**
 * A merged or closed proposal is finished: nothing more is made in it. Its
 * builds are given back to the platform (valbuild/home, `release`), so
 * whatever is still made there would be lost, or serve something broken.
 *
 * So the Studio at a finished proposal's address is read-only and says so,
 * with the way on -- the site, a new proposal, or Reopen for a closed one --
 * however it got there: opened at the address, or open in a tab when the
 * proposal was finished somewhere else. And the assistant does not stage
 * code in it.
 *
 * At a proposal's address, against the mock content host standing in for
 * home, with its proposals merged or closed as home has them. Scripted
 * turns, no model.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

// The first test compiles the Studio and the page for this server.
test.setTimeout(240_000);

const CLOSED_AT = "2026-12-01T10:00:00.000Z";
const MERGED_AT = "2026-12-02T10:00:00.000Z";

test.beforeEach(async () => {
  await mock.reset();
});

const studio = (page: Page) => page.locator("#val-shadow-root");

/** The finished state, as a person sees it: what happened, and the way on. */
async function expectFinished(
  page: Page,
  happened: RegExp,
  ways: string[],
): Promise<void> {
  const notice = studio(page).getByRole("dialog");
  await expect(notice).toContainText(happened, { timeout: 60_000 });
  for (const way of ways) {
    await expect(notice.getByRole("button", { name: way })).toBeVisible();
  }
  // Nothing to make here: no code mode, no Build, no Save.
  await expect(
    studio(page).getByRole("button", { name: /Code mode/ }),
  ).toHaveCount(0);
  await expect(
    studio(page).getByRole("button", { name: /^Build/ }),
  ).toHaveCount(0);
  await expect(studio(page).getByRole("button", { name: /^Save/ })).toHaveCount(
    0,
  );
}

test("a closed proposal's address says it was closed, and offers Reopen and a new proposal", async ({
  page,
}) => {
  await mock.proposal(MOCK_PROPOSAL, { status: "closed", at: CLOSED_AT });
  await openHttpStudio(page);
  await expectFinished(page, /closed on 1 December 2026/, [
    "Reopen",
    "New proposal",
  ]);
});

test("a merged proposal's address says it was merged and its changes are on the site", async ({
  page,
}) => {
  await mock.proposal(MOCK_PROPOSAL, { status: "merged", at: MERGED_AT });
  await mock.siteUrl("https://site.example");
  await openHttpStudio(page);
  await expectFinished(
    page,
    /merged on 2 December 2026.*its changes are on the site/s,
    ["Go to the site", "New proposal"],
  );
});

test("a tab open when the proposal is closed elsewhere turns read-only, and does not fail on its next action", async ({
  page,
}) => {
  await mock.proposal(MOCK_PROPOSAL);
  await openHttpStudio(page);
  await expect(studio(page).getByRole("dialog")).toHaveCount(0);

  // Closed by someone else: through content, not this tab.
  const closed = await page.request.post(
    `/api/val/proposals-api/${MOCK_PROPOSAL}/close`,
  );
  expect(closed.ok(), await closed.text()).toBe(true);
  // A person coming back to the tab.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await expectFinished(page, /closed on/, ["Reopen", "New proposal"]);
  // And its next write never left: nothing was refused, nothing retried.
  expect((await mock.state()).patches).toEqual([]);
});

test("an edit made after the proposal was closed elsewhere is refused once, said, and kept rather than retried", async ({
  page,
}) => {
  await mock.proposal(MOCK_PROPOSAL);
  await openHttpStudio(page, "/val/~/src/content/site.val.ts");
  const editor = studio(page).getByRole("textbox").first();
  await expect(editor).toBeVisible({ timeout: 60_000 });

  // Closed by someone else; this tab has not re-read the proposal yet.
  const closed = await page.request.post(
    `/api/val/proposals-api/${MOCK_PROPOSAL}/close`,
  );
  expect(closed.ok(), await closed.text()).toBe(true);
  const saves: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PUT" &&
      request.url().includes("/api/val/patches")
    ) {
      saves.push(request.url());
    }
  });
  await editor.fill("Typed after it was closed");

  // Content's refusal is what tells this tab: it says so at once.
  await expectFinished(page, /closed on/, ["Reopen", "New proposal"]);
  await page.waitForTimeout(3_000);
  // One save, refused; never re-synced and sent again as after a conflict.
  expect(saves.length).toBe(1);
  expect((await mock.state()).patches).toEqual([]);
});

test("a chat carried into a proposal that was finished does not stage code there", async ({
  page,
}) => {
  await mock.proposal(MOCK_PROPOSAL);
  await mock.quickPreviews({ delayMs: 300 });
  await openCodeMode(page);
  const closed = await page.request.post(
    `/api/val/proposals-api/${MOCK_PROPOSAL}/close`,
  );
  expect(closed.ok(), await closed.text()).toBe(true);

  const [write] = await turn(page, "Make the heading red", [
    {
      name: "write_files",
      arguments: { files: { "src/Heading.tsx": "export const red = 1\n" } },
    },
  ]);
  expect(write.isError).toBe(true);
  expect(Object(write.result).code).toBe("proposal-finished");
  const read = await page.request.get(
    `/api/val/proposals-api/${MOCK_PROPOSAL}`,
  );
  const files: unknown = Reflect.get(
    Object(
      Reflect.get(
        Object(Reflect.get(Object(await read.json()), "proposal")),
        "staged",
      ),
    ),
    "files",
  );
  expect(files ?? []).toEqual([]);
  expect(await mock.quickPreviewsMade()).toEqual([]);
});
