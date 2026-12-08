import { expect, test } from "@playwright/test";
import {
  HTTP_APP_PORT,
  MOCK_PROPOSAL,
  PROPOSAL_APP_PORT,
} from "../http/config";
import { openHttpStudio as openSiteStudio } from "../http/httpMode";
import { send } from "../http/assistant";
import { HERO_FILE, siteCode } from "./codeModeSite";
import { mock, sessionCookie } from "./codeModeStudio";

/**
 * The first turn in code mode knows the site.
 *
 * Code mode tells the model about the project before its first tool call:
 * the project's own instructions (`AGENTS.md`) and the Studio's map of its
 * files (`readProjectContext`, "## The project's map" in the system prompt).
 * Without them the model searches the whole site for what the map would
 * have named -- reported as 5 reads and 4 searches before a one-line style
 * change to the hero.
 *
 * Both are read in the background (`useAI.ts`, `projectContextRef`), and a
 * message is never held for them. The turn that is most likely to go out
 * before they are read is the first one in a proposal: the conversation
 * carried over from the site sends its follow-up by itself the moment code
 * mode is on (`continueHandoff.ts`), and the read starts at that moment.
 *
 * The project's files answer after a delay here, as a real project's do
 * (hundreds of KB read from storage), so the order is the platform's
 * rather than whatever a local mock happens to answer first.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles both Studios.
test.setTimeout(300_000);

/** How long the project's files take to answer: a real project's read. */
const PROJECT_READ_MS = 1_500;

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.proposalAddress(
    MOCK_PROPOSAL,
    `http://localhost:${PROPOSAL_APP_PORT}`,
  );
  await mock.projectSource(siteCode, { delayMs: PROJECT_READ_MS });
  await mock.quickPreviews({ delayMs: 300 });
});

test("the turn carried over from the site is sent with the project's map", async ({
  page,
}) => {
  await openSiteStudio(page, `http://localhost:${HTTP_APP_PORT}/val`);
  const studio = page.locator("#val-shadow-root");
  await studio.getByRole("button", { name: "AI assistant" }).first().click();

  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "request_code_mode",
        arguments: { reason: "The hero's colours are in its component." },
        timeoutMs: null,
      },
    ],
    response: "Open the proposal and I will carry on there.",
  });
  await send(page, "Add a gap and a red button to the hero's buttons");
  await studio.getByRole("button", { name: "Choose a proposal…" }).click();
  const session = new URL(page.url()).searchParams.get("session");
  expect(session).not.toBeNull();

  // The carried-on turn: what the model does with it does not matter here.
  await mock.aiScript({ steps: [], response: "On it." });
  await studio
    .getByRole("menu", { name: "Open a proposal in code mode" })
    .getByRole("menuitem", { name: new RegExp(MOCK_PROPOSAL) })
    .click();
  await page.waitForURL(
    (url) =>
      url.port === String(PROPOSAL_APP_PORT) && url.pathname.startsWith("/val"),
    { timeout: 120_000 },
  );

  await expect
    .poll(
      async () =>
        (await mock.aiState()).prompts.filter(
          (p) => !p.hidden && p.sessionId === session,
        ).length,
      {
        timeout: 120_000,
        message: "the conversation was not carried on in the proposal",
      },
    )
    .toBe(2);
  const carried = (await mock.aiState()).prompts
    .filter((p) => !p.hidden && p.sessionId === session)
    .at(-1);
  expect(carried?.text).toMatch(/^Code mode is on in/);
  const system = carried?.systemPrompt ?? "";
  // In code mode, so the prompt is code mode's...
  expect(system).toContain("search_code");
  // ...and it names the project's files, the hero's among them, rather
  // than sending the model to find them with search_code and list_files.
  expect(
    system,
    "the first turn in the proposal went out without the project's map",
  ).not.toContain("The Studio has not read the project's files yet");
  // The map lists files by folder: `src/components/sections/: HeroSection.tsx`.
  const [heroDir, heroName] = [
    HERO_FILE.slice(0, HERO_FILE.lastIndexOf("/") + 1),
    HERO_FILE.slice(HERO_FILE.lastIndexOf("/") + 1),
  ];
  expect(system).toMatch(
    new RegExp(`^${heroDir}: .*\\b${heroName.replace(".", "\\.")}\\b`, "m"),
  );
});
