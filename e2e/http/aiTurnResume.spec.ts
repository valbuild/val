import { expect, test } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import {
  okResult,
  openChatStudio,
  reloadChat,
  send,
  toolCalls,
  transcript,
} from "./assistant";

/**
 * A turn that is running when the page reloads goes on, and the reloaded
 * Studio finishes it.
 *
 * Since valbuild/home#449 a closed socket detaches the turn instead of
 * stopping it, and the author's next Studio to watch the chat with `resume`
 * takes it over: it is sent `ai_watching` naming the prompt, a snapshot of
 * the step in flight (`ai_turn_snapshot`, #450), and the tool calls the turn
 * still waits on, again (`redelivered` when a Studio was sent them before).
 * The mock content host does the same (`watchSession`, `detachTurnsOf`).
 *
 * The turns are scripted (`mock.aiScript`); no model is present.
 */

test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

test("reloaded mid-turn: the turn goes on, the reloaded Studio runs its next tool, and it finishes", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [
      { type: "text", text: "Let me look at the schemas." },
      { type: "tool", name: "get_all_schema" },
      // Reloaded in here.
      { type: "pause", ms: 4_000 },
      { type: "text", text: "Now the content of the tags." },
      {
        type: "tool",
        name: "get_source",
        arguments: { path: "/content/tags.val.ts" },
      },
    ],
    response: "There are three tags.",
    outputTokens: 120,
  });
  await send(page, "How many tags are there?");
  await toolCalls(1);
  await expect(transcript(page)).toContainText("Reading schemas");

  await reloadChat(page);

  const after = transcript(page);
  await expect(after).toContainText("There are three tags.", {
    timeout: 30_000,
  });
  // The whole turn, in the order it happened: what was before the reload
  // and what came after it.
  await expect(after).toContainText(
    /Let me look at the schemas\.\s*Reading schemas[\s\S]*Now the content of the tags\.[\s\S]*Reading content[\s\S]*There are three tags\./,
  );
  const calls = await toolCalls(2);
  // Answered by the reloaded Studio, which read the module.
  expect(okResult(calls[1])).toBeTruthy();
});

test("a question waiting on the person is still there after a reload, and answering it finishes the turn", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [
      { type: "text", text: "One question first." },
      {
        type: "tool",
        name: "ask_user_question",
        timeoutMs: null,
        arguments: {
          questions: [
            {
              question: "Which page should I update?",
              header: "Page",
              options: [{ label: "Home" }, { label: "About" }],
            },
          ],
        },
      },
    ],
    response: "Updating the About page.",
  });
  await send(page, "Fix the typo");
  const studio = page.locator("#val-shadow-root");
  await expect(studio.getByText("Which page should I update?")).toBeVisible();

  await reloadChat(page);

  // Sent again to the reloaded Studio: the card is open, and answerable.
  await expect(studio.getByText("Which page should I update?")).toBeVisible({
    timeout: 30_000,
  });
  await studio.getByRole("radio", { name: "About" }).click();
  await studio.getByRole("button", { name: "Submit" }).click();
  await expect(transcript(page)).toContainText("Updating the About page.");
  const [asked] = await toolCalls(1);
  expect(asked.result).toMatchObject({
    answers: [{ question: "Which page should I update?" }],
  });
});
