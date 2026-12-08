import { expect, test } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import { errorMessage, openChatStudio, send, toolCalls } from "./assistant";

/**
 * A call to a tool the turn did not offer.
 *
 * A model can name a tool it was not given: in an eval on a real model, a
 * turn that offered only the code tools was answered with `create_patch`.
 * The Studio runs every tool it knows by name, so before this it ran such a
 * call as if it had been offered. Now the answer is a typed refusal that
 * names what IS offered, so the model can pick again, and nothing runs.
 *
 * The turn is scripted: what is under test is the Studio's dispatch, not
 * whether a model makes the call.
 *
 * On the site (no proposal), `quick_preview` is not offered: there is no
 * proposal's preview to show.
 */

test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

test("a tool the turn did not offer is refused, naming the ones it did, and nothing runs", async ({
  page,
}) => {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [{ type: "tool", name: "quick_preview", arguments: {} }],
    response: "I could not preview it.",
  });

  await send(page, "Show me a preview");

  const [call] = await toolCalls(1);
  const state = await mock.aiState();
  const offered = state.prompts.at(-1)?.tools ?? [];
  expect(offered).not.toContain("quick_preview");
  expect(offered).toContain("create_patch");

  expect(call?.result).toMatchObject({
    success: false,
    code: "unknown-tool",
    retry: "never",
    details: { offered },
  });
  if (call === undefined) throw new Error("no tool call");
  const error = errorMessage(call);
  expect(error).toContain("quick_preview");
  expect(error).toContain("create_patch");

  // Nothing ran: no patch reached the content service, and the turn went on
  // to its closing message.
  expect((await mock.state()).patches).toEqual([]);
  await expect(
    page.locator("#val-shadow-root").getByText("I could not preview it."),
  ).toBeVisible();
});
