import { expect, test, type Page } from "@playwright/test";
import { mock, openHttpStudio, sessionCookie } from "./httpMode";
import { send } from "./assistant";

/**
 * Every target the assistant can point a guide at shows itself, at every
 * size the Studio has.
 *
 * A target is a marker in the DOM, and one inside a closed menu, panel or
 * folder, or on a page nobody has opened, used to give a step with nothing
 * outlined: Review on a phone is in the sheet behind the arrow, + New in the
 * Pages panel, a page in a collapsed folder, a field on a page that is not
 * open. Each step now opens what its target is inside (`tourReveal.ts`).
 *
 * Driven the way the person meets it: the assistant's `show_guide` call,
 * scripted on the mock, "Show me how" in the chat, then Next through one step
 * per target. The ring is drawn only round a target that can be seen and is
 * not covered (`seenBox`), so a ring on each step is the assertion.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

test.beforeEach(async () => {
  await mock.reset();
});

const BLOG = "/src/routes/_site.blogs.$blog.val.ts";

/**
 * One step per thing a step can point at. The field comes before the
 * language picker: on a phone the picker is in the heading of an open page,
 * and opening a field is what opens one.
 */
const STEPS: { id: string; point_at: Record<string, string> }[] = [
  { id: "pages", point_at: { control: "pages" } },
  { id: "media", point_at: { control: "media" } },
  { id: "data", point_at: { control: "data" } },
  { id: "settings", point_at: { control: "settings" } },
  { id: "new-page", point_at: { control: "new-page" } },
  // In a folder in a folder: `/` and then `/blogs`, both collapsed on a site
  // this size.
  { id: "page row", point_at: { page_row: "/blogs/blog1" } },
  { id: "data row", point_at: { module_row: "/content/authors.val.ts" } },
  { id: "field", point_at: { field: `${BLOG}?p="/blogs/blog1"."title"` } },
  { id: "locale", point_at: { control: "locale" } },
  { id: "review", point_at: { control: "review" } },
  { id: "preview", point_at: { control: "preview" } },
  { id: "publish", point_at: { control: "publish" } },
  { id: "canvas", point_at: { control: "canvas" } },
];

const SIZES = [
  { name: "phone", viewport: { width: 390, height: 844 } },
  { name: "tablet", viewport: { width: 900, height: 1100 } },
  { name: "desktop", viewport: { width: 1440, height: 900 } },
];

/** The selector of the element a step points at, as the tour finds it. */
function targetSelector(pointAt: Record<string, string>): string {
  if ("field" in pointAt) {
    const value = JSON.stringify(pointAt.field);
    return `[data-canvas-field=${value}], [data-val-studio-path=${value}]`;
  }
  const name =
    "control" in pointAt
      ? pointAt.control
      : "page_row" in pointAt
        ? `page:${pointAt.page_row}`
        : `module:${pointAt.module_row}`;
  return `[data-val-tour~="${name}"]`;
}

/**
 * Whether the ring has stopped moving with its middle inside one of the
 * target's boxes. Two looks a frame apart, so a ring still gliding from the
 * last step's target is not taken for one on this step's.
 */
async function ringOnTarget(
  page: Page,
  pointAt: Record<string, string>,
): Promise<boolean> {
  return page.evaluate(async (selector) => {
    const root = document.querySelector("#val-shadow-root")?.shadowRoot;
    const ringOf = () =>
      root?.querySelector("[data-val-tour-ring]")?.getBoundingClientRect();
    const first = ringOf();
    await new Promise((done) => setTimeout(done, 400));
    const ring = ringOf();
    if (!root || !first || !ring) return false;
    if (first.top !== ring.top || first.left !== ring.left) return false;
    const x = ring.left + ring.width / 2;
    const y = ring.top + ring.height / 2;
    return [...root.querySelectorAll(selector)].some((node) => {
      const box = node.getBoundingClientRect();
      return (
        box.width > 0 &&
        x >= box.left &&
        x <= box.right &&
        y >= box.top &&
        y <= box.bottom
      );
    });
  }, targetSelector(pointAt));
}

/** The assistant, from wherever this size keeps it. */
async function openAssistant(page: Page): Promise<void> {
  const studio = page.locator("#val-shadow-root");
  // A panel the last guide opened is still open, as the person left it; on a
  // phone it covers the bar the assistant is on. Closed, as they would.
  const panel = studio.locator("[data-val-tour-surface]").filter({
    visible: true,
  });
  if ((await panel.count()) > 0) {
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
  // Already in front: its button would close it again.
  if (
    await studio
      .getByRole("button", { name: "Send message" })
      .filter({ visible: true })
      .count()
  ) {
    return;
  }
  const button = studio
    .getByRole("button", { name: /^(AI assistant|Assistant)$/ })
    .filter({ visible: true })
    .first();
  await button.click();
}

for (const size of SIZES) {
  test(`every target shows itself, on a ${size.name}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(size.viewport);
    await openHttpStudio(page, "/val/~");
    const studio = page.locator("#val-shadow-root");
    const card = studio.locator("[data-val-tour-card]");
    const ring = studio.locator("[data-val-tour-ring]");
    // A guide has at most eight steps (`ShowGuideArgs`): two of them, in a
    // row, as an assistant would.
    const guides = [STEPS.slice(0, 7), STEPS.slice(7)];
    for (const [round, steps] of guides.entries()) {
      await mock.aiScript({
        steps: [
          {
            type: "tool",
            name: "show_guide",
            arguments: {
              title: `Where everything is, part ${round + 1}`,
              steps: steps.map((step) => ({
                point_at: step.point_at,
                title: step.id,
                text: `This is ${step.id}.`,
              })),
            },
          },
        ],
        response: "There you go.",
      });
      // On a phone the guide left the conversation for the page.
      await openAssistant(page);
      await send(page, `Show me where everything is (${round + 1})`);
      await studio
        .getByRole("button", { name: "Show me how" })
        .filter({ visible: true })
        .click();
      for (const [index, step] of steps.entries()) {
        await expect(card).toHaveAttribute(
          "data-val-tour-step",
          `guide-${index}`,
        );
        await expect(
          ring,
          `nothing outlined for "${step.id}" on a ${size.name}`,
        ).toBeVisible({ timeout: 15_000 });
        // Where it settles, which is ON the target: the ring glides there.
        await expect
          .poll(() => ringOnTarget(page, step.point_at), {
            message: `the ring for "${step.id}" on a ${size.name} is not on it`,
            timeout: 10_000,
          })
          .toBe(true);
        if (process.env.TOUR_SHOTS) {
          await page.screenshot({
            path: `${process.env.TOUR_SHOTS}/${size.name}-${round}-${String(index).padStart(2, "0")}-${step.id.replace(/ /g, "-")}.png`,
          });
        }
        await card
          .getByRole("button", { name: /^(Next|Done|Got it)$/ })
          .click();
      }
      await expect(card).toHaveCount(0);
    }
  });
}
