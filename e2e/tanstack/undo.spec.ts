import { expect, type Page } from "@playwright/test";
import { openStudio, peekThroughStore, test } from "../studio";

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
