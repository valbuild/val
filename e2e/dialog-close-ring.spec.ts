import { devices, expect, type Locator } from "@playwright/test";
import { openStudio, test } from "./studio";

/**
 * Focus rings in a dialog are for the controls, and for the keyboard.
 *
 * Opening one focuses the dialog box itself (see "Radix focuses the dialog
 * box" in architecture/quirks.md), and the browser drew its ring around the
 * whole box. And the close button's ring was on `focus:`, so pressing it lit it
 * up in blue. On `focus-visible:` it is there when Tab has reached the button,
 * and not under a finger or a mouse.
 *
 * The install guide, because its close button is the only control in it.
 */

// `defaultBrowserType` names WebKit, and the project picks the browser.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType, ...iPhone } = devices["iPhone 13"];
test.use(iPhone);

/** Whether a Tailwind `ring-2` is painted: a 2px `box-shadow` spread. */
function hasRing(button: Locator): Promise<boolean> {
  return button.evaluate((el) =>
    getComputedStyle(el).boxShadow.includes("0px 0px 0px 2px"),
  );
}

test("a dialog has no ring around it, and its close button only from the keyboard", async ({
  page,
}) => {
  await openStudio(page, "/val?panel=account");
  const studio = page.locator("#val-shadow-root");
  const open = studio.getByRole("button", { name: /^Add to home/ });
  const dialog = studio.getByRole("dialog", { name: "Add to Home Screen" });
  const close = dialog.getByRole("button", { name: "Close" });

  // From the keyboard, which is when a browser draws a ring on what a script
  // focuses.
  await open.focus();
  await page.keyboard.press("Enter");
  // Focused, or the ring would be absent for a reason that proves nothing.
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveCSS("outline-style", "solid");
  await expect(dialog).toHaveCSS("outline-color", "rgba(0, 0, 0, 0)");

  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await expect.poll(() => hasRing(close)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);

  // Pressed and held, because letting go closes the dialog.
  await open.tap();
  await expect(dialog).toBeFocused();
  await close.hover();
  await page.mouse.down();
  await expect(close).toBeFocused();
  expect(await hasRing(close)).toBe(false);
  await page.mouse.up();
  await expect(dialog).toHaveCount(0);
});
