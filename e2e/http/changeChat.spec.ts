import { expect, test, type Locator, type Page } from "@playwright/test";
import { mock, sessionCookie } from "./httpMode";
import { openChatStudio, send, toolCalls, transcript } from "./assistant";

/**
 * "With the assistant, in <chat>": a change the assistant made says which
 * conversation made it, and opens it.
 *
 * Three hand-offs, and a gap in any of them reads as a change made by hand:
 * the Studio sends the chat's id with the patch (`PUT /patches`), the content
 * service keeps it and lists it again (`GET /applicable/patches`), and the
 * review names the chat from the list of chats this person can open. The
 * reload test is the one that needs the middle hand-off: before it, the tab
 * reads the record it made itself.
 */

const TAGS = "/content/tags.val.ts";
const CHAT_NAME = "Rename the guides tag";

test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  // A desktop shell, as in `aiChat.spec.ts`: the assistant is a top-bar button.
  viewport: { width: 1600, height: 1000 },
});

test.beforeEach(async () => {
  await mock.reset();
});

/** The assistant names its chat and renames a tag, as one turn. */
async function assistantRenamesATag(page: Page): Promise<void> {
  await openChatStudio(page);
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "set_session_name",
        arguments: { name: CHAT_NAME },
      },
      {
        type: "tool",
        name: "create_patch",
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
  await send(page, CHAT_NAME);
  await toolCalls(2);
  await expect
    .poll(
      async () =>
        (await mock.state()).patches.filter((patch) => patch.path === TAGS)
          .length,
      {
        timeout: 30_000,
        message: "the patch never reached the content service",
      },
    )
    .toBe(1);
}

/** Review, then the change history of the first change: who, when, and with what. */
async function openChangeHistory(studio: Locator): Promise<void> {
  const review = studio.getByRole("button", { name: /Review \d+ change/ });
  await expect(review).toBeVisible({ timeout: 30_000 });
  await review.click();
  await studio.getByRole("button", { name: "Changes and revert" }).click();
  const history = studio
    .getByRole("button", { name: "Change history" })
    .first();
  await expect(history).toBeVisible({ timeout: 30_000 });
  await history.click();
}

test.describe("the chat a change was made in", () => {
  test("is named on the change, and opens", async ({ page }) => {
    await assistantRenamesATag(page);
    const studio = page.locator("#val-shadow-root");

    // Away from that chat, so opening it has something to do.
    await studio.getByRole("button", { name: "New chat" }).click();
    await expect(transcript(page)).not.toContainText("Renamed it.");

    await openChangeHistory(studio);
    await expect(studio.getByText("With the assistant")).toBeVisible({
      timeout: 30_000,
    });
    await expect(studio.getByText(`“${CHAT_NAME}”`)).toBeVisible();

    await studio.getByRole("button", { name: "Open the chat" }).click();
    await expect(transcript(page)).toContainText("Renamed it.", {
      timeout: 30_000,
    });
  });

  test("is still named after a reload, from the content service", async ({
    page,
  }) => {
    await assistantRenamesATag(page);
    await page.reload();
    const studio = page.locator("#val-shadow-root");

    await openChangeHistory(studio);
    await expect(studio.getByText(`“${CHAT_NAME}”`)).toBeVisible({
      timeout: 30_000,
    });
    // And what the service was told, so a pass cannot come from somewhere else.
    const [patch] = (await mock.state()).patches.filter(
      (candidate) => candidate.path === TAGS,
    );
    expect(patch.sessionId).toEqual(expect.any(String));
  });
});
