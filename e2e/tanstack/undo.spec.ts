import { expect, type Page } from "@playwright/test";
import { navigateStudio, openStudio, peekThroughStore, test } from "../studio";

/**
 * Undo as a person uses it: real keys in a real browser, on a page with a
 * string, a rich text and a list. What only a browser can show is that its OWN
 * undo stays out of the way -- jsdom has none. The rules themselves are in
 * `undoStack.test.ts` and `undoAcrossFields.test.tsx`.
 */
const SECTIONS = '/content/handbook.val.ts?p=0."sections"';
const SECTION = `${SECTIONS}.0`;

const heading = (page: Page) => peekThroughStore(page, `${SECTION}."heading"`);
const body = async (page: Page) =>
  JSON.stringify(await peekThroughStore(page, `${SECTION}."body"`));

test("Ctrl+Z goes back through a string and a rich text in order", async ({
  page,
}) => {
  await openStudio(page, `/val/~${SECTION}`);
  const title = page.locator("[data-val-undoable] input").first();
  const text = page.locator("[data-val-undoable] .ProseMirror").first();
  await expect(title).toHaveValue("What this covers");
  await expect(text).toBeVisible();
  const startText = await text.innerText();
  const startBody = await body(page);

  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" one");
  await expect.poll(() => heading(page)).toBe("What this covers one");

  await text.click();
  await page.keyboard.type("TWO");
  await expect.poll(() => body(page)).toContain("TWO");

  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" three");
  await expect.poll(() => heading(page)).toBe("What this covers one three");

  // From inside the rich text, whose own typing is NOT the last edit.
  await text.click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).toHaveValue("What this covers one");
  await expect(text).toContainText("TWO");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).not.toContainText("TWO");
  expect(await text.innerText()).toBe(startText);
  expect(await body(page)).toBe(startBody);
  await expect(title).toHaveValue("What this covers one");

  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).toHaveValue("What this covers");

  // Nothing left: the browser must not find something of its own to undo.
  await page.keyboard.press("ControlOrMeta+z");
  expect(await text.innerText()).toBe(startText);

  for (let step = 0; step < 3; step++) {
    await page.keyboard.press("ControlOrMeta+Shift+z");
  }
  await expect(title).toHaveValue("What this covers one three");
  await expect(text).toContainText("TWO");
});

test("an undo is saved, so a reload shows it", async ({ page }) => {
  await openStudio(page, `/val/~${SECTION}`);
  const title = page.locator("[data-val-undoable] input").first();
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" one");
  await expect.poll(() => heading(page)).toBe("What this covers one");

  const saved = page.waitForResponse(
    (res) =>
      res.request().method() === "PUT" &&
      new URL(res.url()).pathname === "/api/val/patches" &&
      (res.request().postData() ?? "").includes('"What this covers"'),
  );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).toHaveValue("What this covers");
  expect((await saved).ok()).toBe(true);

  await openStudio(page, `/val/~${SECTION}`);
  await expect(page.locator("[data-val-undoable] input").first()).toHaveValue(
    "What this covers",
  );
});

const HEADING = "Heading";
const toast = (page: Page) => page.locator("[data-sonner-toast]");

/** Type in the heading, and wait until it is a step. */
async function editHeading(page: Page): Promise<void> {
  await page.locator("[data-val-undoable] input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" one");
  await expect.poll(() => heading(page)).toBe("What this covers one");
}

test("an edit on screen is undone without a toast", async ({ page }) => {
  await openStudio(page, `/val/~${SECTION}`);
  await editHeading(page);
  await page.getByRole("button", { name: `Undo: ${HEADING}` }).click();
  await expect.poll(() => heading(page)).toBe("What this covers");
  await expect(
    page.getByRole("button", { name: "Nothing to undo" }),
  ).toBeVisible();
  // Long enough for one to have come.
  await page.waitForTimeout(500);
  await expect(toast(page)).toHaveCount(0);
});

test("an edit somewhere else says so, stays here, and offers to show it", async ({
  page,
}) => {
  await openStudio(page, `/val/~${SECTION}`);
  await editHeading(page);
  await navigateStudio(page, "/val/~/content/authors.val.ts");
  await expect(page.locator("[data-val-undoable] input")).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+z");
  await expect(toast(page)).toContainText(`Undid change: ${HEADING}`);
  await expect.poll(() => heading(page)).toBe("What this covers");
  expect(page.url()).toContain("authors.val.ts");

  await toast(page).getByRole("button", { name: "Show" }).click();
  await expect(page.locator("[data-val-undoable] input").first()).toHaveValue(
    "What this covers",
  );
});

test.describe("on a phone", () => {
  for (const width of [320, 390]) {
    test(`Undo is in the bar and Redo behind the caret, at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 760 });
      await openStudio(page, `/val/~${SECTION}`);
      await editHeading(page);
      await page.getByRole("button", { name: `Undo: ${HEADING}` }).click();
      await expect.poll(() => heading(page)).toBe("What this covers");

      const account = page.getByRole("button", { name: /^Account/ });
      const box = await account.boundingBox();
      expect(box === null ? Infinity : box.x + box.width).toBeLessThan(width);

      await page
        .getByRole("button", { name: "More for these changes" })
        .click();
      await page.getByRole("button", { name: `Redo ${HEADING}` }).click();
      await expect.poll(() => heading(page)).toBe("What this covers one");
    });
  }
});
