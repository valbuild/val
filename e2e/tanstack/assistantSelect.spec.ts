import { expect } from "@playwright/test";
import { contentSelect, contentSelectOn, openStudio, test } from "../studio";

/**
 * The two Selects, one each side of the preview (`SelectButton`).
 *
 * Content's is in Content's header and opens what it picks. The assistant's
 * is in the assistant's header and puts what it picks above the composer, to
 * go with the next message. They cross the frame both ways -- the Studio asks
 * the page to pick (`pickElements`, fields only outside code mode), and the
 * page answers with what was picked (`elementPicked`) -- so only a real page
 * in a real frame says they work.
 */
/*
 * A laptop where Content, the preview and the Assistant are side by side
 * (`workspaceLayout`): narrower, using the Assistant folds Content to a strip.
 */
test.use({ viewport: { width: 1512, height: 900 } });

test.describe("pointing at the page", () => {
  test("the assistant's Select picks a field for the next message, once", async ({
    page,
  }) => {
    await openStudio(page);
    await page.getByRole("button", { name: "Open the canvas" }).click();
    // The canvas turns preview mode on by itself; the page reporting its
    // fields is when there is something to pick.
    await expect(
      page.getByRole("tab", { name: /On this page \d/ }),
    ).toBeVisible({
      timeout: 60_000,
    });

    const select = contentSelect(page);
    await expect(select, "Content's Select is in its header").toBeVisible();
    await select.click();
    await expect(contentSelectOn(page)).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "AI assistant" }).first().click();
    const assistantSelect = page.getByRole("button", {
      name: "Point the assistant at something on the page",
    });
    await assistantSelect.click();
    await expect(
      page.getByRole("button", { name: "Stop pointing the assistant" }),
    ).toHaveAttribute("aria-pressed", "true");
    // A click on the page has one owner: Content's Select is not pressed,
    // whether Content is a column or folded to a strip.
    await expect(
      contentSelectOn(page),
      "Content's Select stayed on while the assistant's picked",
    ).toHaveCount(0);

    const field = page
      .frameLocator('iframe[title^="Preview of"]')
      .locator("[data-val-path]")
      .first();
    await field.click();

    const chip = page.locator("[data-val-pointed-at]");
    await expect(chip, "the pick did not reach the composer").toBeVisible();
    // Named by its tag, as the page described it (`describeElement`).
    await expect(chip).toContainText(/<[a-z0-9]+>/);
    // Once, then off -- and the assistant's panel is still open: the click on
    // the page was a pick, not a click outside the panel.
    await expect(assistantSelect).toHaveAttribute("aria-pressed", "false");

    await page
      .getByRole("button", { name: "Do not send what you pointed at" })
      .click();
    await expect(chip).toHaveCount(0);
  });
});

/**
 * A phone: the Select picks on a TAP, and the tap's click must not follow.
 *
 * A tap is picked from its pointer events (iOS sends no click for a tap on
 * something nothing listens to), and the Select is once, so the pick turns it
 * off. The click the browser sends after the tap arrives after that -- and it
 * used to be the page's: picking the hero's link followed it, and the preview
 * went somewhere else.
 */
test.describe("pointing at the page on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("tapping a link picks it, and the preview stays where it was", async ({
    page,
  }) => {
    await openStudio(
      page,
      "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",
    );
    const frame = page.locator('iframe[title^="Preview of"]');
    await expect(frame).toBeVisible({ timeout: 60_000 });
    const preview = page.frameLocator('iframe[title^="Preview of"]');
    const cta = preview.getByRole("link", { name: "Read the docs" });
    await expect(cta).toBeVisible({ timeout: 60_000 });
    const frameUrl = () =>
      frame.evaluate((el: HTMLIFrameElement) =>
        el.contentWindow === null ? null : el.contentWindow.location.pathname,
      );
    const before = await frameUrl();

    await page
      .getByRole("navigation", { name: "Workspace panes" })
      .getByRole("button", { name: "Assistant", exact: true })
      .tap();
    await page
      .getByRole("button", {
        name: "Point the assistant at something on the page",
      })
      .tap();
    await expect(cta).toBeVisible();
    /*
     * The tap, in the order iOS sends it: the pointer events, which pick,
     * and then -- once the pick has turned the Select off -- the click.
     * Chromium's own tap clicks straight after `touchend`, before the
     * Studio has had its say, so it never showed this.
     */
    const dispatch = (type: string) =>
      cta.evaluate((el, type) => {
        const at = el.getBoundingClientRect();
        const init = {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: at.left + 4,
          clientY: at.top + 4,
        };
        el.dispatchEvent(
          type === "click"
            ? new MouseEvent(type, init)
            : new PointerEvent(type, { ...init, pointerType: "touch" }),
        );
      }, type);
    await dispatch("pointerdown");
    await dispatch("pointerup");

    const chip = page.locator("[data-val-pointed-at]");
    await expect(chip, "the pick did not reach the composer").toBeAttached();
    await expect(
      page.getByRole("button", {
        name: "Stop pointing the assistant",
      }),
      "the pick turns the Select off",
    ).toHaveCount(0);
    await dispatch("click");
    // Long enough for a followed link to have started loading.
    await page.waitForTimeout(1000);
    expect(await frameUrl(), "the tap that picked also followed the link").toBe(
      before,
    );
  });
});
