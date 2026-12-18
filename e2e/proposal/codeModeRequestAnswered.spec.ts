import { expect, test, type Page } from "@playwright/test";
import {
  HTTP_APP_PORT,
  MOCK_PROPOSAL,
  PROPOSAL_APP_PORT,
} from "../http/config";
import { openHttpStudio as openSiteStudio } from "../http/httpMode";
import { composer, send, toolCalls } from "../http/assistant";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * The assistant's request for code mode ends as DONE, however the person
 * answers it.
 *
 * What a person reported: the request showed as a failed tool every time
 * they pressed its button. `request_code_mode` is a choice put in front of
 * the person; once it has been put there and answered, it has done its job.
 * Whatever they chose -- code mode, a proposal to open, or "Not now" --
 * is the ANSWER, and the model reads
 * what it was from the result. None of it is the tool failing, and a
 * failure there painted the chat red and counted in the turn's trace as a
 * fault (`aiTurnTrace.ts`).
 *
 * The mock content host plays the turn and records what the Studio
 * answered; the chat, the card and its buttons are the product's.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles the Studio.
test.setTimeout(300_000);

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.proposalAddress(
    MOCK_PROPOSAL,
    `http://localhost:${PROPOSAL_APP_PORT}`,
  );
});

const REASON = "The hero's colours are in its component.";

function studioOf(page: Page) {
  return page.locator("#val-shadow-root");
}

function card(page: Page) {
  return studioOf(page).getByRole("group", {
    name: "The assistant asks for code mode",
  });
}

/** Open the assistant and ask; the turn asks for code mode. */
/**
 * Open the assistant, unless it is open already (a reload keeps it open):
 * its pane toggle says which with `aria-pressed`.
 */
async function openAssistant(page: Page): Promise<void> {
  const panes = studioOf(page).getByRole("group", { name: "Workspace panes" });
  await expect(panes).toBeVisible({ timeout: 120_000 });
  const toggle = panes.getByRole("button", { name: "AI assistant" });
  if ((await toggle.getAttribute("aria-pressed")) !== "true") {
    await toggle.click();
  }
  await composer(page);
}

async function ask(page: Page): Promise<void> {
  await openAssistant(page);
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "request_code_mode",
        arguments: { reason: REASON },
        timeoutMs: null,
      },
    ],
    response: "Understood.",
  });
  await send(page, "Make the hero section dark");
  await expect(card(page)).toBeVisible({ timeout: 30_000 });
}

/** The one call the turn made, answered as done rather than failed. */
async function expectAnsweredAsDone(): Promise<Record<string, unknown>> {
  const [call] = await toolCalls(1);
  expect(call.name).toBe("request_code_mode");
  expect(
    call.isError,
    `answered as failed: ${JSON.stringify(call.result)}`,
  ).toBe(false);
  const result = Object(call.result);
  expect(Reflect.get(result, "success")).toBe(true);
  return result;
}

/** Nothing in the chat calls the request a failure. */
async function expectNothingFailed(page: Page): Promise<void> {
  await expect(
    studioOf(page)
      .getByTestId("ai-transcript")
      .getByText(/failed/i),
  ).toHaveCount(0);
}

test.describe("on the site", () => {
  async function openSite(page: Page): Promise<void> {
    await openSiteStudio(page, `http://localhost:${HTTP_APP_PORT}/val`);
  }

  test("“Choose a proposal…”: done once the proposals are shown, and stays done after a reload", async ({
    page,
  }) => {
    await openSite(page);
    await ask(page);
    await card(page)
      .getByRole("button", { name: "Choose a proposal…" })
      .click();
    await expect(
      studioOf(page).getByRole("menu", {
        name: "Open a proposal in code mode",
      }),
    ).toBeVisible();
    await expectAnsweredAsDone();
    // Settled: no button left that would do nothing.
    await expect(card(page)).toHaveCount(0);
    await expectNothingFailed(page);

    // The same chat read back from the service: settled the same way.
    await page.keyboard.press("Escape");
    await page.reload();
    await openAssistant(page);
    await expect(
      studioOf(page).getByText("Make the hero section dark"),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      studioOf(page).getByText("Shown the proposals to open in code mode"),
    ).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await expectNothingFailed(page);
  });

  test("“Not now”: done, and says code mode was not turned on", async ({
    page,
  }) => {
    await openSite(page);
    await ask(page);
    await card(page).getByRole("button", { name: "Not now" }).click();
    const result = await expectAnsweredAsDone();
    expect(String(Reflect.get(result, "note"))).toContain("chose not to");
    await expect(
      studioOf(page).getByText("Code mode not turned on"),
    ).toBeVisible();
    await expectNothingFailed(page);
  });
});

test.describe("in a proposal", () => {
  test("“Not now”: done, and says code mode was not turned on", async ({
    page,
  }) => {
    await openHttpStudio(page);
    await ask(page);
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expectAnsweredAsDone();
    await expect(
      studioOf(page).getByText("Code mode not turned on"),
    ).toBeVisible();
    await expectNothingFailed(page);
  });

  test("“Turn on code mode”: done", async ({ page }) => {
    await openHttpStudio(page);
    await ask(page);
    await card(page).getByRole("button", { name: "Turn on code mode" }).click();
    await expectAnsweredAsDone();
    await expect(studioOf(page).getByText("Code mode turned on")).toBeVisible({
      timeout: 30_000,
    });
    await expectNothingFailed(page);
  });
});
