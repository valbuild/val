import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import type { MockSetupInput } from "../http/httpMode";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * Setup mode (`packages/ui/spa/hooks/setupMode.ts`): the Studio, opened at
 * the proposal a setup on val.build opened (`/val?setup=<id>`), while the
 * assistant builds the first version from the person's prompt.
 *
 * Only the preview at first, under a minimal top bar, with the prompt card
 * over it showing the build's steps as the assistant reports them
 * (`report_build_steps`). Closing the card (Esc here) opens the assistant,
 * where the prompt is the first message, and content is told, so a reload
 * keeps it closed. Nothing can be edited and Publish is locked until the
 * first turn has ended and the proposal's build has landed; then the
 * Studio tells content the first version is ready, and the top bar is the
 * proposal's.
 *
 * The mock content host keeps the setup's card and first version
 * (`ai_setup_update`); the rest is the product's.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles the Studio for this server.
test.setTimeout(300_000);

const BRIEF =
  "A site for my bakery in Bergen: the menu, opening hours, and a page for wedding cakes.";
const READY_ANSWER =
  "Bergen Bakery is ready: a front page with your menu and opening hours, a Menu page, and a page for wedding cakes. Click any text in the preview to change it, or ask me.";

const PLAN = {
  steps: [
    {
      id: "plan",
      doing: "Planning the pages",
      done: "Planned 3 pages",
      detail: "Home, Menu, Wedding cakes",
    },
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
  ],
};

function setup(over: Partial<MockSetupInput> = {}): MockSetupInput {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: null,
    summary: "A bakery in Bergen.",
    features: ["Menu", "Opening hours"],
    progress: [],
    proposal: { name: MOCK_PROPOSAL, status: "building", removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: MOCK_PROPOSAL },
    ...over,
  };
}

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
});

function studioOf(page: Page) {
  return page.locator("#val-shadow-root");
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function arrive(page: Page): Promise<void> {
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect(studioOf(page).getByTestId("setup-prompt-card")).toBeVisible({
    timeout: 120_000,
  });
}

test("the card over the preview, closed into the assistant, nothing editable while it builds, and ready once built", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [
      { type: "pause", ms: 1_500 },
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "pause", ms: 1_500 },
      {
        type: "tool",
        name: "report_build_steps",
        arguments: { done: "plan", detail: "Home, Menu, Wedding cakes" },
      },
      // Long enough to look around while it builds.
      { type: "pause", ms: 20_000 },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const studio = studioOf(page);

  // Only the preview: a minimal top bar, no rail, no proposal, no code mode.
  await expect(studio.getByTestId("setup-top-bar")).toBeVisible();
  await expect(studio.getByRole("button", { name: /Code mode/ })).toHaveCount(
    0,
  );
  await expect(studio.getByText("Building your site")).toBeVisible();
  await shot(page, "06-setup-card");

  // The Studio sends the brief itself, in code mode, offering the steps tool.
  await expect
    .poll(async () => (await mock.aiState()).prompts.length, {
      timeout: 60_000,
    })
    .toBeGreaterThan(0);
  const first = (await mock.aiState()).prompts[0];
  expect(first).toMatchObject({ setup: "setup-1", phase: "code" });
  expect(first.tools).toContain("report_build_steps");
  expect(first.systemPrompt).toContain("## Building the first version");

  // The steps, as the assistant reports them.
  await expect(studio.getByText("Step 2 of 3", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    studio.getByTestId("setup-card-building").getByText("Writing the hero…"),
  ).toBeVisible();
  await shot(page, "07-setup-card-step");

  // Esc closes the card: the assistant opens, with the prompt as its first
  // message, and content keeps it closed.
  await page.keyboard.press("Escape");
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.getByTestId("setup-prompt-message")).toBeVisible();
  await expect(studio.getByTestId("setup-steps")).toBeVisible();
  await expect(studio.getByTestId("setup-pill")).toContainText(
    "Writing the hero",
  );
  await expect(studio.getByTestId("setup-status")).toContainText(
    "Read-only while it builds",
  );
  await expect(studio.getByTestId("ai-composer-hint")).toHaveText(
    "Ask now if you like: I'll make the change once the first version is done.",
  );
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });
  await shot(page, "08-setup-closed");

  // Publish is there, locked, saying when it opens; the top bar is neutral.
  const publish = studio.getByRole("button", { name: "Publish" });
  await expect(publish).toHaveAttribute("aria-disabled", "true");
  await publish.hover();
  await expect(
    studio.getByText("Publish opens when the first version is done."),
  ).toBeVisible();

  // Content, opened: what is on the page, read-only, saying why.
  await studio.getByRole("button", { name: "Open Content" }).click();
  await expect(studio.getByTestId("setup-being-built")).toBeVisible();
  await shot(page, "12-setup-editing-locked");

  // The turn ends, and the proposal's build lands: ready.
  await expect(studio.getByText(READY_ANSWER)).toBeVisible({
    timeout: 60_000,
  });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await expect(studio.getByTestId("setup-pill")).toHaveAttribute(
    "data-state",
    "ready",
    { timeout: 30_000 },
  );
  await expect(studio.getByTestId("setup-steps-done")).toHaveText(
    /Built the first version · 3 steps/,
  );
  await expect(studio.getByTestId("setup-being-built")).toHaveCount(0);
  await expect(studio.getByTestId("ai-composer-hint")).toHaveCount(0);
  await expect
    .poll(async () => (await mock.setups())[0].firstVersion?.status)
    .toBe("ready");
  await shot(page, "13-setup-ready");
});

test("a reload keeps the card closed and the steps where they were", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "tool", name: "report_build_steps", arguments: { done: "plan" } },
      { type: "pause", ms: 60_000 },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const studio = studioOf(page);
  await expect(studio.getByText("Step 2 of 3", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await studio.getByRole("button", { name: "Close" }).first().click();
  await expect(studio.getByTestId("setup-prompt-message")).toBeVisible();
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });

  await page.reload();
  await expect(studio.getByTestId("setup-prompt-message")).toBeVisible({
    timeout: 120_000,
  });
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.getByTestId("setup-steps")).toContainText(
    "Planned 3 pages",
  );
  await expect(studio.getByTestId("setup-pill")).toContainText(
    "Writing the hero",
  );
  // The brief went once.
  expect(
    (await mock.aiState()).prompts.filter((each) => !each.hidden),
  ).toHaveLength(1);
});

test("content that does not know first versions opens the Studio as before", async ({
  page,
}) => {
  const { card: _card, firstVersion: _firstVersion, ...before } = setup();
  await mock.setup(before);
  await mock.aiScript({ steps: [], response: READY_ANSWER });
  await openHttpStudio(page, "/val?mode=code&setup=setup-1&panel=ai");
  const studio = studioOf(page);
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 120_000 });
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.getByTestId("setup-top-bar")).toHaveCount(0);
});
