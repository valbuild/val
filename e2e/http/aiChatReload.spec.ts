import { expect, test } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import {
  openChatStudio,
  readTranscript,
  reloadChat,
  send,
  toolCalls,
  transcript,
} from "./assistant";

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
