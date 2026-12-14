import { expect, test, type Page } from "@playwright/test";
import {
  HTTP_APP_PORT,
  MOCK_PROPOSAL,
  PROPOSAL_APP_PORT,
} from "../http/config";
import {
  openHttpStudio as openSiteStudio,
  type MockSetupInput,
} from "../http/httpMode";
import { composer, send } from "../http/assistant";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * One conversation, several sessions (`docs/plans/onboarding-one-conversation.md`).
 *
 * The person writes one prompt on val.build, and the setup sends them to
 * `<site>/val?mode=code&setup=<id>`. The Studio opens the proposal the setup
 * opened, in code mode, before its first version is built: the prompt is
 * the person's first message, the setup's choices are progress lines under
 * it, and the Studio sends the prompt for them, once, naming the setup. The
 * main button says "Updating…" until the first version is built, and then
 * Publish. Turning code mode off carries the conversation on in a content
 * session, whose first prompt names the code session. A reload shows the
 * same thread, and sends nothing again.
 *
 * The mock content host answers `ai_get_thread` and links the sessions as
 * content does (`mock.setup`); the chat, the address and code mode are the
 * product's.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles the Studio for this server.
test.setTimeout(300_000);

const BRIEF =
  "A site for my bakery in Bergen: our menu, opening hours and how to find us. Warm colours.";
const FIRST_ANSWER =
  "Your site is up in the preview: Bergen Bakery, with the menu, the opening hours and a map. Ask me for anything you'd like different, or publish it when you're happy.";

function setup(
  proposal: MockSetupInput["proposal"] = {
    name: MOCK_PROPOSAL,
    status: "building",
    removing: ["Blog"],
  },
): MockSetupInput {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: null,
    summary: "A bakery in Bergen: menu, opening hours, warm colours.",
    features: ["Menu", "Opening hours"],
    progress: [
      {
        kind: "preset",
        text: "Starting from Shop",
        change: null,
        preset: { id: "shop", name: "Shop" },
      },
      {
        kind: "name",
        text: "Calling it Bergen Bakery",
        change: { label: "Rename", say: "Call the site " },
        name: "Bergen Bakery",
        address: "https://b4k3ry.valstart.dev",
        applied: true,
      },
      {
        kind: "look",
        text: "Warm colours, light, soft corners",
        change: { label: "Change", say: "Change the colours to " },
        picture: null,
        swatches: ["#fff8f0", "#b5542c", "#e0a458"],
        mode: "light",
        corners: "rounded",
        borders: "thin",
        applied: true,
      },
      {
        kind: "building",
        text: "Building the first version",
        change: null,
        proposal: proposal?.name ?? null,
        status: proposal?.status ?? "building",
        ...(proposal?.reason !== undefined ? { reason: proposal.reason } : {}),
      },
    ],
    proposal,
  };
}

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
});

function studioOf(page: Page) {
  return page.locator("#val-shadow-root");
}

async function chatPrompts() {
  return (await mock.aiState()).prompts.filter((each) => !each.hidden);
}

async function lastChatPrompt() {
  const prompt = (await chatPrompts()).at(-1);
  if (prompt === undefined) throw new Error("no prompt was sent");
  return prompt;
}

/** The Studio at the proposal, as the setup leaves the person there. */
async function arrive(page: Page): Promise<void> {
  await openHttpStudio(page, "/val?mode=code&setup=setup-1&panel=ai");
  await expect(
    studioOf(page).getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 120_000 });
  await composer(page);
}

test("the brief, sent for the person and answered in code mode; Publish once built; the same after a reload; then content", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({ steps: [], response: FIRST_ANSWER });
  await arrive(page);
  const studio = studioOf(page);
  // `?mode=code` is acted on as `</>` would, and taken out of the address.
  expect(new URL(page.url()).searchParams.get("mode")).toBe(null);

  // The Studio sends the brief, naming the setup, and the answer is the
  // assistant's own: no welcome.
  await expect(studio.getByText(FIRST_ANSWER)).toBeVisible({ timeout: 60_000 });
  const first = await lastChatPrompt();
  expect(first).toMatchObject({
    setup: "setup-1",
    continues: null,
    phase: "code",
  });
  expect(first.text).toContain(BRIEF);
  const codeSession = first.sessionId;
  expect(codeSession).not.toBe(null);
  await expect(studio.getByTestId("ai-thread-welcome")).toHaveCount(0);
  // The brief once, the progress under it, still building.
  await expect(studio.getByText(BRIEF, { exact: true })).toHaveCount(1);
  const progress = studio.getByRole("list", { name: "What was set up" });
  await expect(progress.getByText("Calling it Bergen Bakery")).toBeVisible();
  await expect(progress.locator('[data-state="working"]')).toHaveCount(1);
  await expect(studio.getByText("Updating…")).toBeVisible();
  // The session names the conversation from now on; the setup comes out.
  await expect
    .poll(() => new URL(page.url()).searchParams.get("setup"))
    .toBe(null);

  // The first version lands: a tick, and Publish.
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await expect(progress.locator('[data-state="working"]')).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(
    studio.getByRole("button", { name: /^Publish/ }).first(),
  ).toBeVisible();

  // A reload: the same thread, and the brief is not sent again.
  await page.reload();
  if (new URL(page.url()).searchParams.get("panel") !== "ai") {
    await studio.getByRole("button", { name: "AI assistant" }).first().click();
  }
  await composer(page);
  await expect(studio.getByText(FIRST_ANSWER)).toBeVisible({
    timeout: 120_000,
  });
  await expect(studio.getByText(BRIEF, { exact: true })).toHaveCount(1);
  expect(await chatPrompts()).toHaveLength(1);

  // A change puts its words in the composer, for the person to finish.
  await progress.getByRole("button", { name: "Rename" }).click();
  await expect(studio.locator(".val-chat-editor-content")).toHaveText(
    "Call the site ",
  );
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");

  // Code mode off: a phase line at once, and the code session above it.
  await studio.getByRole("button", { name: "Code mode is on" }).click();
  await studio.getByRole("menuitem", { name: /Turn off code mode/ }).click();
  await expect(studio.getByRole("separator", { name: "Content" })).toBeVisible({
    timeout: 60_000,
  });
  const codePart = studio.getByRole("region", {
    name: "Earlier in this conversation",
  });
  await expect(codePart.getByText(FIRST_ANSWER)).toBeVisible({
    timeout: 30_000,
  });

  // The next message starts a content session that carries the code one on.
  await mock.aiScript({ steps: [], response: "Sundays now read 10 to 14." });
  await send(page, "Change Sunday's opening hours to 10 to 14");
  await expect(studio.getByText("Sundays now read 10 to 14.")).toBeVisible({
    timeout: 60_000,
  });
  const second = await lastChatPrompt();
  expect(second).toMatchObject({
    setup: null,
    continues: codeSession,
    phase: "content",
  });
  expect(second.sessionId).not.toBe(codeSession);
  expect((await mock.setups())[0].segments).toEqual([
    { phase: "code", sessionId: codeSession },
    { phase: "content", sessionId: second.sessionId },
  ]);
});

/*
 * Pictures of the thread, for a review: while the first version builds and
 * the assistant works on the brief, and after its first answer. Only when
 * asked for (`VAL_E2E_SCREENSHOTS=<dir>`).
 */
test.describe("pictures of the thread", () => {
  test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  test.skip(
    !process.env.VAL_E2E_SCREENSHOTS,
    "Only when VAL_E2E_SCREENSHOTS names where to put them",
  );

  test("while building, and after the first answer", async ({ page }) => {
    const dir = process.env.VAL_E2E_SCREENSHOTS ?? ".";
    await mock.setup(setup());
    await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
    await mock.aiScript({
      steps: [
        { type: "text", text: "Looking at the site first. " },
        { type: "pause", ms: 6_000 },
      ],
      response: FIRST_ANSWER,
    });
    await arrive(page);
    const studio = studioOf(page);
    await expect(studio.getByText("Looking at the site first.")).toBeVisible({
      timeout: 60_000,
    });
    await page.screenshot({ path: `${dir}/thread-while-building.png` });
    await expect(studio.getByText(FIRST_ANSWER)).toBeVisible({
      timeout: 60_000,
    });
    await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
    await expect(
      studio
        .getByRole("list", { name: "What was set up" })
        .locator('[data-state="working"]'),
    ).toHaveCount(0, { timeout: 30_000 });
    await page.screenshot({ path: `${dir}/thread-after-first-answer.png` });
  });
});

test("on the site, ?mode=code with a setup opens the proposal it built", async ({
  page,
}) => {
  await mock.setup(setup());
  // The brief the Studio sends there.
  await mock.aiScript({ steps: [], response: FIRST_ANSWER });
  await mock.proposalAddress(
    MOCK_PROPOSAL,
    `http://localhost:${PROPOSAL_APP_PORT}`,
  );
  await openSiteStudio(
    page,
    `http://localhost:${HTTP_APP_PORT}/val?mode=code&setup=setup-1`,
  );
  await page.waitForURL(
    (url) =>
      url.port === String(PROPOSAL_APP_PORT) && url.pathname.startsWith("/val"),
    { timeout: 120_000 },
  );
  await expect(
    studioOf(page).getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 120_000 });
  // The setup came along in the address: the brief went out naming it (and
  // the address then names the session instead).
  await expect
    .poll(async () => (await chatPrompts()).map((prompt) => prompt.setup), {
      timeout: 60_000,
    })
    .toEqual(["setup-1"]);
});

test("on the site, a setup that could not open its proposal keeps the site, and says who can change that", async ({
  page,
}) => {
  await mock.setup(
    setup({
      name: null,
      status: "failed",
      reason: "Code mode is off for this site.",
      removing: ["Blog"],
    }),
  );
  await openSiteStudio(
    page,
    `http://localhost:${HTTP_APP_PORT}/val?mode=code&setup=setup-1`,
  );
  const studio = studioOf(page);
  const notice = studio.getByRole("alert", {
    name: "Your site is ready, without the changes",
  });
  await expect(notice).toBeVisible({ timeout: 120_000 });
  await expect(
    notice.getByText("Code mode is off for this site."),
  ).toBeVisible();
  await expect(notice.getByText("Still on the site: Blog.")).toBeVisible();
  await expect(
    notice.getByText(/owners can change that|owns this project/),
  ).toBeVisible();
  expect(new URL(page.url()).port).toBe(String(HTTP_APP_PORT));
  expect(new URL(page.url()).searchParams.get("mode")).toBe(null);
});
