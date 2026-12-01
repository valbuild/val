import { expect, test, type Page } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import { composer, openChatStudio, send, toolCalls } from "./assistant";

/**
 * A reloaded chat reads exactly as it did before the reload.
 *
 * Every message, every tool call with its status, the cards, in the order
 * they happened. The turns are scripted (`mock.aiScript`); no model is
 * present. What is read back after the reload comes from the mock content
 * host's `GET /ai/sessions/:id/messages`, which has to store what home's
 * content service stores, or this proves nothing about production.
 *
 * Whether a turn goes on RUNNING through a reload is not this spec's question
 * (see the "assistant turns that survive a reload" work): this one asks only
 * that what had happened is still on screen.
 */

test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

function transcript(page: Page) {
  return page.locator("#val-shadow-root").getByTestId("ai-transcript");
}

/**
 * The transcript as it reads, top to bottom, whitespace collapsed.
 *
 * But for one number: how long a turn took. Live it is the browser's clock,
 * from the question sent to the answer in; opened again it is the content
 * service's, from the question in to the answer out, which is the same turn
 * a few milliseconds shorter -- and so, now and then, a second less.
 */
async function readTranscript(page: Page): Promise<string> {
  const text = await transcript(page).innerText();
  return text
    .replace(/\s+/g, " ")
    .replace(/\b\d+s ·/g, "Ns ·")
    .trim();
}

/** Reload, and open the assistant again if the reload closed it. */
async function reloadChat(page: Page): Promise<void> {
  await page.reload();
  const studio = page.locator("#val-shadow-root");
  const open = studio.getByRole("button", { name: "AI assistant" });
  await expect(open.or(transcript(page)).first()).toBeVisible({
    timeout: 60_000,
  });
  if (!(await transcript(page).isVisible())) await open.click();
  await composer(page);
}

/** Text, a tool, more text, two tools, and the answer. */
const TURN = {
  steps: [
    { type: "text" as const, text: "Let me look at the schemas." },
    { type: "tool" as const, name: "get_all_schema" },
    { type: "text" as const, text: "Now the content of the tags." },
    {
      type: "tool" as const,
      name: "get_source",
      arguments: { path: "/content/tags.val.ts" },
    },
    { type: "tool" as const, name: "get_all_schema" },
  ],
  response: "There are three tags.",
  outputTokens: 120,
};

test("after a turn: the reloaded chat reads exactly as it did", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript(TURN);
  await send(page, "How many tags are there?");
  await toolCalls(3);
  await expect(transcript(page)).toContainText("There are three tags.");
  // Settled: the line under the reply has counted up to the turn's total.
  await expect(transcript(page)).toContainText("120 output tokens");
  const before = await readTranscript(page);

  await reloadChat(page);

  await expect(transcript(page)).toContainText("There are three tags.");
  expect(await readTranscript(page)).toEqual(before);
});

test("mid-turn: what the service has saved is on screen after the reload, in order", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [
      { type: "text", text: "Let me look at the schemas." },
      { type: "tool", name: "get_all_schema" },
      // Reloaded in here: the round of tools is over, and saved.
      { type: "pause", ms: 20_000 },
      { type: "text", text: "Now the content of the tags." },
    ],
    response: "There are three tags.",
  });
  await send(page, "How many tags are there?");
  await toolCalls(1);
  await expect(transcript(page)).toContainText("Reading schemas");

  await reloadChat(page);

  const after = transcript(page);
  await expect(after).toContainText("How many tags are there?");
  // The text, then the tool it ran: where it ran, not above the text.
  await expect(after).toContainText(
    /Let me look at the schemas\.\s*Reading schemas/,
  );
});
