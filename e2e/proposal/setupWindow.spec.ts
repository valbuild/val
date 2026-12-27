import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * The window in setup mode's prompt card (`hooks/setupLog.ts`,
 * `components/setup/SetupWindow.tsx`): one line per thing the assistant
 * does, so a person who waits sees that something goes on, and the same
 * lines after a reload, read from the chat's transcript.
 *
 * `setupMode.spec.ts` is about the card itself, and what closes it.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles the Studio for this server.
test.setTimeout(300_000);

const PLAN = {
  steps: [
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
  ],
};

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.setup({
    id: "setup-1",
    brief: "A site for my bakery in Bergen",
    picture: null,
    summary: "A bakery in Bergen.",
    features: ["Menu"],
    progress: [],
    proposal: { name: MOCK_PROPOSAL, status: "building", removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: MOCK_PROPOSAL },
  });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
});

const studioOf = (page: Page) => page.locator("#val-shadow-root");

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

/** The window's lines, without the seconds on the one that runs. */
async function lines(page: Page): Promise<string[]> {
  const all = await studioOf(page).getByTestId("setup-line").allInnerTexts();
  return all.map((line) => line.split("\n")[0].trim());
}

async function bar(page: Page): Promise<number> {
  const value = await studioOf(page)
    .getByRole("progressbar", { name: "The first version" })
    .getAttribute("aria-valuenow");
  return Number(value);
}

test("each thing the assistant does is a line, and the same lines after a reload", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [
      { type: "tool", name: "get_all_schema", arguments: {} },
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "text", text: "I'll start with the front page. It needs work." },
      { type: "tool", name: "get_all_schema", arguments: {} },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "pause", ms: 90_000 },
    ],
    response: "Your site is ready.",
  });
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(studio.getByTestId("setup-window")).toBeVisible({
    timeout: 120_000,
  });
  // The assistant thinks: the last line says so, and for how long.
  await expect
    .poll(() => lines(page), { timeout: 60_000 })
    .toContain("Working out what to do next…");
  await expect(studio.getByTestId("setup-seconds")).toBeVisible();
  await studio.getByRole("button", { name: /^Show all/ }).click();
  const expected = [
    "Read your prompt",
    "Looked through the site",
    "Planned 2 steps",
    "“I'll start with the front page.”",
    "Looked through the site",
    "Finished: Hero",
    "Working out what to do next…",
  ];
  expect(await lines(page)).toEqual(expected);
  await shot(page, "setup-window-open");
  const before = await bar(page);
  expect(before).toBeGreaterThan(40);
  expect(before).toBeLessThan(90);

  await page.reload();
  await expect(studio.getByTestId("setup-window")).toBeVisible({
    timeout: 120_000,
  });
  await studio
    .getByRole("button", { name: /^Show all/ })
    .click({ timeout: 60_000 });
  await expect.poll(() => lines(page), { timeout: 60_000 }).toEqual(expected);
  expect(await bar(page)).toBeGreaterThanOrEqual(before);
});

test("the page says that the site is being opened, before the Studio can be seen", async ({
  page,
}) => {
  await mock.aiScript({ steps: [], response: "Your site is ready." });
  // The Studio's own files do not come yet: what is seen is the site's page.
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/val\/static\//, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/val?setup=setup-1", { waitUntil: "commit" });
  await expect(page.getByText("Opening your site…")).toBeVisible({
    timeout: 120_000,
  });
  await shot(page, "opening-your-site");
  release();
  await expect(studioOf(page).getByTestId("setup-prompt-card")).toBeVisible({
    timeout: 120_000,
  });
  await expect(page.getByText("Opening your site…")).toHaveCount(0);
});
