import { expect, test, type Page } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import {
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

const TAGS = "/content/tags.val.ts";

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
        arguments: { module_file_path: "/content/tags.val.ts" },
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
  expect(calls[1]).toMatchObject({ name: "get_source", isError: false });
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

test("a write whose answer was lost in the reload is answered again, and applied once", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "create_patch",
        // Run, and its answer lost as the page reloads: the call is still
        // waiting, and is sent to the reloaded Studio again.
        loseAnswer: true,
        arguments: {
          module_file_path: TAGS,
          patch: [
            { op: "replace", path: ["guides", "label"], value: "Guidebooks" },
          ],
        },
      },
    ],
    response: "Renamed it.",
  });
  await send(page, "Rename the guides tag");
  // The write ran here: it is staged before the reload.
  await expect.poll(() => patchesOf(page, TAGS), { timeout: 30_000 }).toBe(1);

  await reloadChat(page);

  await expect(transcript(page)).toContainText("Renamed it.", {
    timeout: 30_000,
  });
  const [call] = await toolCalls(1);
  expect(call.isError).toBe(false);
  // Answered with what it answered before the reload, not run a second time.
  expect(await patchesOf(page, TAGS)).toBe(1);
});

/** How many patches the Studio's store holds for a module. */
function patchesOf(page: Page, moduleFilePath: string): Promise<number> {
  return page.evaluate((path) => {
    const bag = window as unknown as {
      __VAL_STORES__?: {
        system: {
          patchStore: { allRecords(): { moduleFilePath: string }[] };
        };
      };
    };
    const records = bag.__VAL_STORES__?.system.patchStore.allRecords() ?? [];
    return records.filter((record) => record.moduleFilePath === path).length;
  }, moduleFilePath);
}

/**
 * The connection lost mid-turn, with the page still open: the turn ends while
 * nobody hears it, and the Studio reads how it went from the chat's log.
 */
test.describe("the turn ends while the connection is down", () => {
  const LOST = "The connection to the assistant was lost";

  /** Drop the socket, let the turn end, and let the Studio back in. */
  async function endUnheard(page: Page, held: string): Promise<void> {
    await mock.aiOffline(true, { drop: true });
    // The Studio retries every three seconds: it has noticed by then.
    await page.waitForTimeout(500);
    await mock.aiRelease(held);
    await expect
      .poll(async () => (await mock.aiState()).runningTurns.length)
      .toBe(0);
    await mock.aiOffline(false);
  }

  async function expectAnswered(page: Page, answer: string): Promise<void> {
    await expect(transcript(page)).toContainText(answer, { timeout: 30_000 });
    await expect(transcript(page)).not.toContainText(LOST);
    const studio = page.locator("#val-shadow-root");
    await expect(
      studio.getByRole("button", { name: "Stop generating" }),
    ).toHaveCount(0);
  }

  test.beforeEach(async () => {
    // Content says that nothing runs, as valbuild/home does.
    await mock.relayTurns();
  });

  test("and its end reaches the log late: read again until it is there", async ({
    page,
  }) => {
    await openChatStudio(page);
    await mock.aiScript({
      steps: [
        { type: "text", text: "Let me count them." },
        { type: "hold", name: "count" },
      ],
      response: "There are three tags.",
    });
    let late = 0;
    await page.route("**/ai/transcript/**", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const end = body.entries?.findIndex(
        (entry: { kind: string }) => entry.kind === "turn_ended",
      );
      if (late < 2 && end > 0) {
        late += 1;
        // Up to the question: neither the answer nor the end.
        body.entries = body.entries.slice(0, 1);
      }
      await route.fulfill({ response, json: body });
    });
    await send(page, "How many tags are there?");
    await expect(transcript(page)).toContainText("Let me count them.");
    await endUnheard(page, "count");
    await expectAnswered(page, "There are three tags.");
    expect(late).toBe(2);
  });

  test("before its first word came: the answer is shown, not an error", async ({
    page,
  }) => {
    await openChatStudio(page);
    await mock.aiScript({
      steps: [{ type: "hold", name: "think" }],
      response: "There are three tags.",
    });
    await send(page, "How many tags are there?");
    await expect
      .poll(async () => (await mock.aiState()).runningTurns.length)
      .toBe(1);
    await endUnheard(page, "think");
    await expectAnswered(page, "There are three tags.");

    // And the chat goes on.
    await mock.aiScript({ steps: [], response: "Red, green and blue." });
    await send(page, "Which?");
    await expectAnswered(page, "Red, green and blue.");
  });
});
