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
 * One conversation, three sessions (`docs/plans/onboarding-one-conversation.md`).
 *
 * The setup on val.build sends a new site's owner to
 * `<site>/val?mode=code&setup=<id>`. The Studio opens the proposal the setup
 * built, in code mode, with the setup's conversation in the assistant,
 * read-only. The assistant carries it on: a session for code mode, whose
 * first prompt names the setup, and another once code mode is off, whose
 * first prompt names the code session. A reload shows the same thread.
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

function setup(
  proposal: MockSetupInput["proposal"] = {
    name: MOCK_PROPOSAL,
    status: "building",
    removing: ["Blog"],
  },
): MockSetupInput {
  return {
    id: "setup-1",
    summary: "A bakery in Bergen: menu, opening hours, warm colours.",
    features: ["Menu", "Opening hours"],
    messages: [
      { role: "user", text: "A site for my bakery in Bergen" },
      {
        role: "assistant",
        text: "I'll start from the Shop site, in warm colours, without the blog.",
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

async function lastChatPrompt() {
  const prompt = (await mock.aiState()).prompts
    .filter((each) => !each.hidden)
    .at(-1);
  if (prompt === undefined) throw new Error("no prompt was sent");
  return prompt;
}

test("the setup's conversation, carried on in code mode, then in content, and the same after a reload", async ({
  page,
}) => {
  await mock.setup(setup());
  await openHttpStudio(page, "/val?mode=code&setup=setup-1&panel=ai");
  const studio = studioOf(page);

  // `?mode=code` is acted on as `</>` would, and taken out of the address.
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 120_000 });
  expect(new URL(page.url()).searchParams.get("mode")).toBe(null);

  // The setup above its phase line, and a welcome rather than suggestions.
  await composer(page);
  const setupPart = studio.getByRole("region", {
    name: "Earlier: Set up on val.build",
  });
  await expect(
    setupPart.getByText("A site for my bakery in Bergen"),
  ).toBeVisible({ timeout: 60_000 });
  await expect(studio.getByTestId("ai-thread-welcome")).toContainText(
    "building the changes",
  );
  await expect(
    studio.getByRole("separator", { name: "Code mode" }),
  ).toBeVisible();

  // The first message names the setup; content seeds the session from it.
  await mock.aiScript({ steps: [], response: "The header is taller now." });
  await send(page, "Make the header taller");
  await expect(studio.getByText("The header is taller now.")).toBeVisible({
    timeout: 60_000,
  });
  const first = await lastChatPrompt();
  expect(first).toMatchObject({
    setup: "setup-1",
    continues: null,
    phase: "code",
  });
  const codeSession = first.sessionId;
  expect(codeSession).not.toBe(null);
  // The session names the conversation from now on; the setup comes out.
  await expect
    .poll(() => new URL(page.url()).searchParams.get("setup"))
    .toBe(null);

  // Code mode off: a phase line at once, and the code session above it.
  await studio.getByRole("button", { name: "Code mode is on" }).click();
  await studio.getByRole("menuitem", { name: /Turn off code mode/ }).click();
  await expect(studio.getByRole("separator", { name: "Content" })).toBeVisible({
    timeout: 60_000,
  });
  const codePart = studio.getByRole("region", { name: "Earlier: Code mode" });
  await expect(codePart.getByText("Make the header taller")).toBeVisible({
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

  // A reload: the same thread, found by its session.
  await page.reload();
  // The address keeps the assistant open (`?panel=ai`); without it, open it.
  if (new URL(page.url()).searchParams.get("panel") !== "ai") {
    await studio.getByRole("button", { name: "AI assistant" }).first().click();
  }
  await composer(page);
  await expect(
    studio
      .getByRole("region", { name: "Earlier: Code mode" })
      .getByText("Make the header taller"),
  ).toBeVisible({ timeout: 120_000 });
  await expect(
    studio
      .getByRole("region", { name: "Earlier: Set up on val.build" })
      .getByText("A site for my bakery in Bergen"),
  ).toBeVisible();
  await expect(studio.getByText("Sundays now read 10 to 14.")).toBeVisible();
});

test("on the site, ?mode=code with a setup opens the proposal it built", async ({
  page,
}) => {
  await mock.setup(setup());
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
      url.port === String(PROPOSAL_APP_PORT) &&
      url.pathname.startsWith("/val") &&
      url.searchParams.get("setup") === "setup-1",
    { timeout: 120_000 },
  );
  await expect(
    studioOf(page).getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 120_000 });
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
