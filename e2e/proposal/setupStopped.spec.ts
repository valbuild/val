import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import { composer, send } from "../http/assistant";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * Setup mode where the first version stopped: the person can always try
 * again, and always go on without it -- the card goes into the assistant,
 * with the conversation and what was built, and Try again stays in the pill
 * over the preview, also after a reload, until it is ready or dismissed.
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
const BRIEF = "A site for my bakery in Bergen";
/** Half built, and then an error. */
const STOPS_HALFWAY = {
  steps: [
    { type: "tool" as const, name: "report_build_steps", arguments: PLAN },
    {
      type: "tool" as const,
      name: "report_build_steps",
      arguments: { done: "hero" },
    },
  ],
  fail: "The model is overloaded right now.",
};

test.beforeEach(async () => {
  await mock.reset();
  await mock.aiOffline(false);
  await mock.proposal(MOCK_PROPOSAL);
  await mock.setup({
    id: "setup-1",
    brief: BRIEF,
    picture: null,
    summary: "A bakery in Bergen.",
    features: ["Menu"],
    progress: [],
    proposal: { name: MOCK_PROPOSAL, status: "building", removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: MOCK_PROPOSAL },
  });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
});
test.afterEach(async () => {
  await mock.aiOffline(false);
});

const studioOf = (page: Page) => page.locator("#val-shadow-root");

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png` });
}

const stoppedCard = (page: Page) =>
  studioOf(page).getByTestId("setup-card-failed");

/** The assistant, with the prompt, and a Studio that holds nothing back. */
async function expectNothingHeldBack(page: Page): Promise<void> {
  const studio = studioOf(page);
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(studio.getByTestId("setup-pill")).toHaveAttribute(
    "data-state",
    "failed",
  );
  // Nothing says that it is still being built.
  await expect(studio.getByTestId("ai-composer-hint")).toHaveCount(0);
  await expect(
    studio.getByRole("button", { name: "Publish", exact: true }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await studio.getByRole("button", { name: "Open Content" }).click();
  await expect(studio.getByRole("textbox").first()).toBeEditable();
  // Beside Content too, the pill holds both its buttons.
  await expect
    .poll(() =>
      studio
        .getByTestId("setup-pill")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    )
    .toBeLessThanOrEqual(0);
  await shot(page, "stopped-beside-content");
}

test("stopped halfway: on in the assistant, where asking for a fix finishes it", async ({
  page,
}) => {
  await mock.aiScript(STOPS_HALFWAY);
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(stoppedCard(page)).toBeVisible({ timeout: 120_000 });
  await expect(stoppedCard(page)).toContainText(STOPS_HALFWAY.fail);
  await expect(
    stoppedCard(page).getByRole("button", { name: "Try again" }),
  ).toBeVisible();
  await shot(page, "stopped-card");
  await stoppedCard(page)
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await expect(studio.getByTestId("setup-prompt-message")).toContainText(BRIEF);
  await expect(studio.getByTestId("setup-steps")).toContainText("Hero");
  await expect(studio.getByTestId("setup-stopped-in-chat")).toBeVisible();
  await shot(page, "stopped-in-the-assistant");
  await expectNothingHeldBack(page);

  // In the person's own words, not with Try again.
  await mock.aiScript({
    steps: [
      { type: "pause", ms: 3_000 },
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: "The menu is there now.",
  });
  await composer(page);
  await send(page, "Skip what went wrong and add the menu");
  await expect(studio.getByTestId("setup-pill")).toContainText(
    "The assistant is working on it",
  );
  await expect(studio.getByText("The menu is there now.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(studio.getByTestId("setup-ready")).toBeVisible({
    timeout: 30_000,
  });
  await expect(studio.getByTestId("setup-pill")).toHaveCount(0);
});

test("stopped, and reloaded: still stopped, and still nothing held back", async ({
  page,
}) => {
  await mock.aiScript(STOPS_HALFWAY);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect(stoppedCard(page)).toBeVisible({ timeout: 120_000 });
  await page.reload();
  await expect(stoppedCard(page)).toBeVisible({ timeout: 120_000 });
  await stoppedCard(page)
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await expectNothingHeldBack(page);

  // Closed as well: a reload does not lock what was open.
  await page.reload();
  await expect(studioOf(page).getByTestId("setup-pill")).toHaveAttribute(
    "data-state",
    "failed",
    { timeout: 120_000 },
  );

  // Try again is there too, and carries on to the end.
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: "All done.",
  });
  await studioOf(page)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(studioOf(page).getByTestId("setup-ready")).toBeVisible({
    timeout: 60_000,
  });
});

test("the assistant is lost halfway and cannot be reached: Try again goes on from there", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "pause", ms: 60_000 },
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "pause", ms: 60_000 },
    ],
  });
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(studio.getByText("Step 1 of 2", { exact: true })).toBeVisible({
    timeout: 120_000,
  });
  await mock.aiOffline(true, { drop: true });
  // First it comes back by itself, and says so.
  await expect(studio.getByTestId("setup-window")).toContainText(
    "Reconnecting to the assistant…",
  );
  // Five attempts, three seconds apart, before the Studio gives up.
  await expect(stoppedCard(page)).toHaveAttribute(
    "data-stop",
    "assistant-unreachable",
    { timeout: 60_000 },
  );
  await expect(
    stoppedCard(page).getByRole("button", {
      name: "Continue in the assistant",
    }),
  ).toBeVisible();
  await shot(page, "stopped-unreachable");
  await mock.aiOffline(false);
  await stoppedCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(studio.getByTestId("setup-card-building")).toBeVisible({
    timeout: 30_000,
  });
  await expect(studio.getByText("Step 1 of 2", { exact: true })).toBeVisible();
});

test("the preview could not be built: the card says why, Try again tells the assistant, and ✕ ends it for good", async ({
  page,
}) => {
  await mock.serverBuilds({ delayMs: 300, fail: "Price is not exported" });
  const write = (content: string) => ({
    type: "tool" as const,
    name: "write_files",
    arguments: {
      files: { "src/components/Hero.tsx": content },
      message: "Write the hero",
    },
  });
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      write('export const hero = "Bakery";\n'),
      { type: "tool", name: "report_build_steps", arguments: { done: "hero" } },
      { type: "tool", name: "report_build_steps", arguments: { done: "menu" } },
    ],
    response: "The bakery is written.",
  });
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(stoppedCard(page)).toHaveAttribute(
    "data-stop",
    "preview-failed",
    { timeout: 120_000 },
  );
  await stoppedCard(page).getByText("Details").click();
  await expect(stoppedCard(page)).toContainText("Price is not exported");
  await shot(page, "stopped-preview-failed");

  // It still cannot be built, so the setup stopped again.
  await mock.aiScript({
    steps: [write('export const hero = "Bergen";\n')],
    response: "I changed the hero.",
  });
  await stoppedCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(
    studio.getByText("The preview could not be built. This is the error:"),
  ).toBeVisible({ timeout: 60_000 });
  await expect(studio.getByText("I changed the hero.")).toBeVisible({
    timeout: 60_000,
  });
  const pill = studio.getByTestId("setup-pill");
  await expect(pill).toHaveAttribute("data-state", "failed", {
    timeout: 60_000,
  });
  await expect(pill.getByRole("button", { name: "Try again" })).toBeVisible();
  await shot(page, "stopped-pill");

  await pill.getByRole("button", { name: "Dismiss" }).click();
  await expect(pill).toHaveCount(0);
  await expect(studio.getByTestId("setup-ready")).toHaveCount(0);
  await expect
    .poll(async () => (await mock.setups())[0].firstVersion?.status)
    .toBe("ready");
  await page.reload();
  await expect(studio.getByText("I changed the hero.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(pill).toHaveCount(0);
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
});

test("on a phone, the stopped pill has a row of its own, with both its buttons on the screen", async ({
  page,
}) => {
  await mock.aiScript(STOPS_HALFWAY);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect(stoppedCard(page)).toBeVisible({ timeout: 120_000 });
  await stoppedCard(page)
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await page.setViewportSize({ width: 360, height: 740 });
  const studio = studioOf(page);
  await studio
    .getByRole("navigation", { name: "Workspace panes" })
    .getByRole("button", { name: "Preview" })
    .click();
  const pill = studio.getByTestId("setup-pill");
  await expect(pill).toBeVisible();
  for (const name of ["Try again", "Dismiss"]) {
    await expect(pill.getByRole("button", { name })).toBeInViewport({
      ratio: 1,
    });
  }
  const label = await pill.boundingBox();
  const route = await studio
    .getByRole("button", { name: "Back" })
    .boundingBox();
  expect(label?.y).toBeGreaterThan((route?.y ?? 0) + (route?.height ?? 0));
  await shot(page, "stopped-on-a-phone");
});

test("stopped, and something else is asked in another chat: still stopped, with Try again", async ({
  page,
}) => {
  await mock.aiScript(STOPS_HALFWAY);
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(stoppedCard(page)).toBeVisible({ timeout: 120_000 });
  await stoppedCard(page)
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await studio
    .getByRole("button", { name: "History", exact: true })
    .last()
    .click();
  await studio.getByRole("button", { name: "New chat" }).last().click();
  await mock.aiScript({
    steps: [{ type: "pause", ms: 8_000 }],
    response: "It has three tags.",
  });
  await composer(page);
  await send(page, "How many tags are there?");
  await expect
    .poll(async () => (await mock.aiState()).prompts.length, {
      timeout: 30_000,
    })
    .toBe(2);
  // While that one is answered.
  const pill = studio.getByTestId("setup-pill");
  await page.waitForTimeout(2_000);
  // Read once: waited for, it would be right again as that turn ends.
  expect(await pill.textContent()).not.toContain("working on it");
  await expect(studio.getByText("It has three tags.")).toHaveCount(0);
  await expect(pill.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(pill.getByRole("button", { name: "Dismiss" })).toBeVisible();
  await expect(studio.getByText("It has three tags.")).toBeVisible({
    timeout: 60_000,
  });
});

test("stopped between a reload's two looks at it, and the chat cannot be read: it is told all the same", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [
      { type: "tool", name: "report_build_steps", arguments: PLAN },
      { type: "pause", ms: 90_000 },
    ],
  });
  await openHttpStudio(page, "/val?setup=setup-1");
  const studio = studioOf(page);
  await expect(studio.getByText("Step 1 of 2", { exact: true })).toBeVisible({
    timeout: 120_000,
  });
  // The chat is read as it is opened and as it is watched, before the turn's
  // snapshot is let through, and once more after: only that last read has the
  // end, and its messages never come.
  let takenOver = false;
  await page.routeWebSocket(
    (url) => url.port !== new URL(page.url()).port,
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (!String(message).includes('"ai_turn_snapshot"')) {
          socket.send(message);
          return;
        }
        setTimeout(() => {
          takenOver = true;
          socket.send(message);
        }, 1_000);
      });
    },
  );
  await page.route("**/ai/messages/**", async (route) => {
    if (!takenOver) await route.continue();
  });
  await page.route("**/ai/transcript/**", async (route) => {
    const ended = takenOver;
    const response = await route.fetch();
    const body = await response.json();
    if (ended) {
      const { turnId, seq } = body.entries.at(-1);
      body.entries.push({
        kind: "turn_ended",
        turnId,
        seq: seq + 1,
        reason: "cancelled",
        outputTokens: null,
        elapsedMs: null,
      });
    }
    await route.fulfill({ response, json: body });
  });
  await page.reload();
  await expect(stoppedCard(page)).toContainText("The build was stopped.", {
    timeout: 60_000,
  });
  expect(takenOver).toBe(true);
});
