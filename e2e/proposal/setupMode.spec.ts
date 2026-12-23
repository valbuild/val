import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import type { MockCredits, MockSetupInput } from "../http/httpMode";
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

test("the card over the preview, closed into the assistant, everything editable while it builds, and ready once built", async ({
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
  await expect(studio.getByTestId("ai-composer-hint")).toHaveText(
    "Ask now if you like: I'll make the change once the first version is done.",
  );
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });
  await shot(page, "08-setup-closed");

  // The Studio is an ordinary one meanwhile (`setupJourney.spec.ts` edits in
  // it): Publish says nothing of the first version.
  await studio.getByRole("button", { name: "Open Content" }).click();
  await expect(
    studio.getByText("Publish opens when the first version is done."),
  ).toHaveCount(0);
  // With Content open there is little room over the preview: the pill still
  // holds all it says.
  const pill = studio.getByTestId("setup-pill");
  await expect
    .poll(() => pill.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeLessThanOrEqual(0);
  await shot(page, "12-setup-editing-while-it-builds");

  // The turn ends, and the proposal's build lands: ready.
  await expect(studio.getByText(READY_ANSWER)).toBeVisible({
    timeout: 60_000,
  });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  // Said in the chat, with what the card would have offered, and nothing
  // over the preview.
  await expect(studio.getByTestId("setup-ready")).toBeVisible({
    timeout: 30_000,
  });
  await expect(studio.getByTestId("setup-ready-choices")).toBeVisible();
  await expect(studio.getByTestId("setup-pill")).toHaveCount(0);
  await expect(studio.getByTestId("setup-steps-done")).toHaveText(
    /Built the first version · 3 steps/,
  );
  await expect(studio.getByTestId("ai-composer-hint")).toHaveCount(0);
  await expect
    .poll(async () => (await mock.setups())[0].firstVersion?.status)
    .toBe("ready");
  await shot(page, "13-setup-ready");
});

const SPENT: MockCredits = {
  active: true,
  available: false,
  percentLeft: 0,
  level: "out",
  reason: "spent",
  spentByPhase: { setup: 4, code: 96, content: 0 },
  actions: {
    upgrade: { label: "Upgrade to Pro", url: "https://admin.val.build/pro" },
    ownKey: {
      label: "Use your own OpenAI or Anthropic key",
      url: "https://admin.val.build/key",
    },
  },
};

test("out of free AI: the brief waits with the ways to get more, and goes once there is some", async ({
  page,
}) => {
  const credits = SPENT;
  const prompts = async () =>
    (await mock.aiState()).prompts.filter((each) => !each.hidden);
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.credits(credits);
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "pause", ms: 60_000 },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const card = studioOf(page).getByTestId("setup-card-failed");
  await expect(card.getByText("You've used your free AI.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    card.getByRole("link", { name: "Upgrade to Pro" }),
  ).toHaveAttribute("href", "https://admin.val.build/pro");
  await expect(
    card.getByRole("link", { name: "Use your own OpenAI or Anthropic key" }),
  ).toHaveAttribute("href", "https://admin.val.build/key");
  await shot(page, "12-setup-card-credits");
  await card.getByRole("button", { name: "Try again" }).click();
  await expect(
    card.getByText("The free AI is still not available."),
  ).toBeVisible();
  expect(await prompts()).toHaveLength(0);

  // Upgraded, in another tab.
  await mock.credits({
    ...credits,
    available: true,
    percentLeft: 90,
    level: "plenty",
    reason: undefined,
  });
  await card.getByRole("button", { name: "Try again" }).click();
  await expect(
    studioOf(page).getByText("Step 1 of 3", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  expect(await prompts()).toHaveLength(1);
});

test("out of free AI, and content is slow to say so: the brief waits for the answer", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.credits(SPENT, { delayMs: 4_000 });
  await mock.aiScript({
    steps: [{ type: "tool", name: "report_build_steps", arguments: PLAN }],
    response: READY_ANSWER,
  });
  await arrive(page);
  await expect(
    studioOf(page)
      .getByTestId("setup-card-failed")
      .getByText("You've used your free AI."),
  ).toBeVisible({ timeout: 60_000 });
  // Not sent, and refused, before anybody knew.
  expect(
    (await mock.aiState()).prompts.filter((each) => !each.hidden),
  ).toHaveLength(0);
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

test("built while the card is open: it waits with what to go on with, and Continue closes it for good", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "tool", name: "report_build_steps", arguments: { done: "plan" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const studio = studioOf(page);
  await expect(studio.getByText(READY_ANSWER)).toBeAttached({
    timeout: 60_000,
  });
  // Still open: the first version is not ready until its build lands.
  await expect(studio.getByTestId("setup-prompt-card")).toBeVisible();
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });

  // Ready: the card says so, and stays. A coding agent, and back.
  const card = studio.getByTestId("setup-card-ready");
  await expect(card).toBeVisible({ timeout: 30_000 });
  await shot(page, "13a-ready-card");
  await card.getByRole("button", { name: /Use your own coding agent/ }).click();
  await expect(
    card.getByText("https://admin.val.build/mcp", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByText(
      `Use Val Build to work on my site: ${new URL(page.url()).origin}`,
    ),
  ).toBeVisible();
  await shot(page, "13a-ready-card-coding-agent");
  await card.getByRole("tab", { name: "Codex" }).click();
  await card.getByText("Or in a terminal").click();
  await expect(
    card.getByText("codex mcp add val-build --url https://admin.val.build/mcp"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card.getByText("Your site is ready")).toBeVisible();

  // Continue: the card goes, as Close takes it, and the assistant has it.
  await card.getByRole("button", { name: "Continue in the assistant" }).click();
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.getByTestId("setup-prompt-message")).toBeVisible();
  await expect(studio.getByTestId("setup-ready")).toBeVisible();
  await expect(studio.getByTestId("setup-ready-choices")).toHaveCount(0);
  await expect(studio.getByTestId("setup-pill")).toHaveCount(0);
  await expect(
    studio.getByRole("button", { name: "Publish", exact: true }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });
  await expect
    .poll(async () => (await mock.setups())[0].firstVersion?.status)
    .toBe("ready");
  await shot(page, "13b-ready-card-moved");

  // A reload keeps it closed.
  await page.reload();
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.locator('nav[aria-label="Main"]')).toBeVisible({
    timeout: 120_000,
  });
});

test("Take a tour on the ready card: the card goes, and the editing tour starts", async ({
  page,
}) => {
  await mock.tour(null);
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "tool", name: "report_build_steps", arguments: { done: "plan" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const studio = studioOf(page);
  const card = studio.getByTestId("setup-card-ready");
  await expect(card).toBeVisible({ timeout: 60_000 });
  await card.getByRole("button", { name: /Take a tour/ }).click();
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  const tour = studio.getByRole("dialog").filter({ hasText: /\d \/ 6/ });
  await expect(tour).toContainText("Edit right on the page", {
    timeout: 15_000,
  });
  await expect(tour).toContainText("1 / 6");
  // Their own page, once it has said where its content is.
  await expect(tour).toContainText(
    "Click your heading “Content as code” to edit it",
    { timeout: 30_000 },
  );
  await shot(page, "13c-tour-from-ready-card");
  // Said once: the chat, which has taken over, does not offer it as well.
  await expect(studio.getByTestId("setup-ready")).toBeVisible();
  await expect(studio.getByRole("button", { name: /Take a tour/ })).toHaveCount(
    0,
  );
  await expect(studio.getByTestId("offer-tour")).toHaveCount(0);
  // Through to a step with something in the Studio to point at, and out.
  await tour.getByRole("button", { name: "Next" }).click();
  await expect(tour).toContainText("2 / 6");
  await tour.getByRole("button", { name: "End tour" }).click();
  await expect(tour).toHaveCount(0);
  await expect
    .poll(async () => (await mock.tourState()) || null)
    .toMatchObject({ state: "dismissed" });
});

/** The green drawn, in pixels: what a person sees grow or shrink. */
async function barGreenPixels(page: Page): Promise<number> {
  return studioOf(page)
    .getByTestId("setup-progress")
    .evaluate((bar) => {
      let green = 0;
      for (const segment of Array.from(
        bar.querySelectorAll('.val-build-seg[data-state="done"]'),
      )) {
        green += segment.getBoundingClientRect().width;
      }
      return green;
    });
}

/** How much of the card's bar is full: the done segments' share of its width. */
async function barFilled(page: Page): Promise<number> {
  return studioOf(page)
    .getByTestId("setup-progress")
    .evaluate((bar) => {
      const total = bar.getBoundingClientRect().width;
      let filled = 0;
      for (const segment of Array.from(bar.children)) {
        if (segment.getAttribute("data-state") === "done") {
          filled += segment.getBoundingClientRect().width;
        }
      }
      return total === 0 ? 0 : filled / total;
    });
}

test("the bar never goes back when the assistant plans again with more steps", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "tool", name: "report_build_steps", arguments: { done: "plan" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "pause", ms: 4_000 },
      {
        type: "tool",
        name: "report_build_steps",
        arguments: {
          steps: [
            ...PLAN.steps,
            { id: "hours", doing: "Adding the opening hours", done: "Hours" },
            { id: "about", doing: "Writing about the bakery", done: "About" },
            {
              id: "cakes",
              doing: "Writing the wedding cakes page",
              done: "Wedding cakes page",
            },
          ],
        },
      },
      { type: "pause", ms: 60_000 },
    ],
    response: READY_ANSWER,
  });
  await arrive(page);
  const studio = studioOf(page);
  await expect(studio.getByText("Step 3 of 3", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  const before = await barFilled(page);
  expect(before).toBeCloseTo(2 / 3, 2);
  const greenBefore = await barGreenPixels(page);
  await shot(page, "progress-before-replan");

  // Planned again with six steps: 2 of 6 would be a third; the bar keeps
  // its two thirds, and the step count goes on from where it was.
  await expect(studio.getByText("Step 3 of 6", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  const after = await barFilled(page);
  expect(after).toBeGreaterThanOrEqual(before - 0.005);
  // In pixels as well: the gaps between segments are not taken out of the
  // full ones when more segments arrive.
  expect(await barGreenPixels(page)).toBeGreaterThanOrEqual(greenBefore - 0.5);
  await shot(page, "progress-after-replan");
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

/**
 * What the shell shows, frame by frame, from before the Studio's first
 * paint: the setup's top bar, its card (or the card while the setup is
 * read), the rail, and the Studio's own top bar in the site's or the
 * proposal's look. Each change is kept once, in order.
 */
async function recordFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __frames: string[] }).__frames = seen;
    const tick = () => {
      const root = document.getElementById("val-shadow-root")?.shadowRoot;
      let frame = "nothing";
      if (root) {
        const parts = [];
        if (root.querySelector('[data-testid="setup-top-bar"]')) {
          parts.push("setup-bar");
        }
        if (root.querySelector('[data-testid="setup-arriving-card"]')) {
          parts.push("arriving-card");
        }
        if (root.querySelector('[data-testid="setup-prompt-card"]')) {
          parts.push("card");
        }
        if (root.querySelector('nav[aria-label="Main"]')) parts.push("rail");
        if (root.querySelector('[role="dialog"][aria-label="Pages"]')) {
          parts.push("pages");
        }
        const chat = root.querySelector(".val-chat-editor-content");
        if (chat !== null && chat.checkVisibility()) parts.push("chat");
        if (root.querySelector('[data-val-tour="publish"]')) {
          parts.push(
            root.querySelector('header[class*="border-border-proposal"]')
              ? "top-bar-proposal"
              : "top-bar-site",
          );
        }
        frame = parts.length > 0 ? parts.join("+") : "empty";
      }
      if (seen[seen.length - 1] !== frame) seen.push(frame);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function framesOf(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { __frames: string[] }).__frames,
  );
}

/**
 * Every frame the browser paints while the Studio arrives, when asked
 * (`VAL_E2E_SCREENSHOTS`): a screencast, so a frame on screen for a moment
 * is caught too. Returns a stop that writes the frames out.
 */
async function filmArrival(
  page: Page,
  name: string,
): Promise<() => Promise<void>> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (!dir) return async () => {};
  const { writeFileSync } = await import("node:fs");
  const cdp = await page.context().newCDPSession(page);
  const frames: Buffer[] = [];
  cdp.on("Page.screencastFrame", (frame) => {
    frames.push(Buffer.from(frame.data, "base64"));
    void cdp
      .send("Page.screencastFrameAck", { sessionId: frame.sessionId })
      .catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 70 });
  return async () => {
    await cdp.send("Page.stopScreencast").catch(() => {});
    frames.forEach((frame, i) =>
      writeFileSync(`${dir}/${name}-${String(i).padStart(3, "0")}.jpg`, frame),
    );
  };
}

test("arriving with ?setup=, nothing but the setup frame is drawn until it is known", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({ steps: [{ type: "pause", ms: 60_000 }] });
  await recordFrames(page);
  const stopFilming = await filmArrival(page, "arrival");
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect(studioOf(page).getByTestId("setup-prompt-card")).toBeVisible({
    timeout: 120_000,
  });
  await page.waitForTimeout(500);
  await stopFilming();
  const frames = await framesOf(page);
  const firstCard = frames.findIndex((frame) => frame.includes("card"));
  expect(firstCard).toBeGreaterThan(-1);
  // Before the card: the setup frame only, never the Studio's own chrome.
  for (const frame of frames.slice(0, firstCard + 1)) {
    expect(frame, `frames: ${frames.join(" → ")}`).not.toMatch(
      /rail|top-bar-site|top-bar-proposal/,
    );
  }
  // Nothing after it either, while the card is open.
  for (const frame of frames.slice(firstCard)) {
    expect(frame, `frames: ${frames.join(" → ")}`).not.toMatch(/rail|top-bar/);
  }
});

test("arriving with ?setup= for a setup with no first version goes straight to the Studio", async ({
  page,
}) => {
  const { card: _card, firstVersion: _firstVersion, ...before } = setup();
  await mock.setup(before);
  await mock.aiScript({ steps: [{ type: "pause", ms: 60_000 }] });
  await recordFrames(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(studio.locator('nav[aria-label="Main"]')).toBeVisible({
    timeout: 120_000,
  });
  const frames = await framesOf(page);
  // Never the setup's card: content said there is no setup mode.
  expect(frames.join(" → ")).not.toMatch(/(^|\+)card/);
});

test("a panel the link asks for waits behind the card", async ({ page }) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({ steps: [{ type: "pause", ms: 60_000 }] });
  await recordFrames(page);
  await openHttpStudio(page, "/val?setup=setup-1&panel=pages");
  await expect(studioOf(page).getByTestId("setup-prompt-card")).toBeVisible({
    timeout: 120_000,
  });
  await page.waitForTimeout(500);
  const frames = await framesOf(page);
  for (const frame of frames) {
    expect(frame, `frames: ${frames.join(" → ")}`).not.toMatch(/pages|chat/);
  }
});

test("with no setup mode after all, the Studio opens as the link asked", async ({
  page,
}) => {
  const { card: _card, firstVersion: _firstVersion, ...before } = setup();
  await mock.setup(before);
  await mock.aiScript({ steps: [{ type: "pause", ms: 60_000 }] });
  await recordFrames(page);
  await openHttpStudio(page, "/val?setup=setup-1&panel=pages");
  const studio = studioOf(page);
  await expect(studio.locator('nav[aria-label="Main"]')).toBeVisible({
    timeout: 120_000,
  });
  // The panel it asked for, which the arrival held back.
  await expect(
    studio.locator('[role="dialog"][aria-label="Pages"]'),
  ).toBeVisible();
  // And the preview as it opens without `canvas=1`: closed. The arrival
  // showed it whatever the link said.
  await expect(studio.locator('[data-val-tour="canvas"] iframe')).toHaveCount(
    0,
  );
  const frames = await framesOf(page);
  const firstRail = frames.findIndex((frame) => frame.includes("rail"));
  for (const frame of frames.slice(0, Math.max(0, firstRail))) {
    expect(frame, `frames: ${frames.join(" → ")}`).not.toMatch(/pages|chat/);
  }
});
