import { expect, type Locator, type Page } from "@playwright/test";
import { chooseSelectMode, contentSelectOn, openStudio, test } from "./studio";

/**
 * The phone's workspace.
 *
 * A phone shows one pane at a time, and the bar along the bottom moves between
 * them: Content, Preview, Sketch, Assistant (`PhonePaneBar`). With the page
 * open, Content is On this page -- the fields the page reported having on it
 * -- under a strip that names it. There is no switch: the preview decides.
 *
 * What is worth testing here is the part a screenshot review passes: that the
 * panes are the same states every time, that moving between them does not
 * throw the page away and load it again, and that leaving really does stop it.
 * The layout measurements are here for the same reason — "how much space"
 * questions look fine in a picture and are wrong by 80px in the DOM.
 */
const HOME = "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22";
/**
 * A field on the home page, named in full.
 *
 * In full because the page has more than one rich text, and the blocks below
 * the hero have fields named `text` too: the hero's lead is the one rendered
 * near the top, where a tap on a phone lands.
 */
const TEXT_FIELD = '/src/routes/_site.index.val.ts?p="/"."hero"."lead"';

test.use({ viewport: { width: 390, height: 844 } });

/** The strip's heading above Content, while the page is open. */
function onThisPage(page: Page): Locator {
  return page.getByRole("heading", { name: /On this page/ });
}

/** The bar along the bottom: one button per pane. */
function paneBar(page: Page): Locator {
  return page.getByRole("navigation", { name: "Workspace panes" });
}

function paneButton(page: Page, name: "Content" | "Preview"): Locator {
  return paneBar(page).getByRole("button", { name, exact: true });
}

/** The running site, by the title `CanvasFrame` gives its frame. */
function canvasFrame(page: Page): Locator {
  return page.locator('iframe[title^="Preview of"]');
}

/**
 * Open the studio on the home page with the canvas already up.
 *
 * `canvas=1` rather than pressing Preview, because what these tests are about
 * is what happens once the page is open. A link that says the preview is open
 * opens on the Preview pane.
 */
async function openPreview(page: Page): Promise<void> {
  await openStudio(page, `${HOME}&canvas=1`);
  await expect(paneButton(page, "Preview")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(canvasFrame(page)).toBeVisible();
}

/** Where a phone can be with the page open: On this page, or Preview. */
type Stop = "On this page" | "Preview";

async function goTo(page: Page, stop: Stop): Promise<void> {
  if (stop === "Preview") {
    await paneButton(page, "Preview").click();
    await expect(paneButton(page, "Preview")).toHaveAttribute(
      "aria-current",
      "page",
    );
    return;
  }
  await paneButton(page, "Content").click();
  await expect(paneButton(page, "Content")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(onThisPage(page)).toBeVisible();
}

test.describe("the panes on a phone", () => {
  test("leaves the same air under the top bar in every pane", async ({
    page,
  }) => {
    await openPreview(page);
    await goTo(page, "On this page");

    const stripBox = await onThisPage(page).boundingBox();
    if (stripBox === null) {
      throw new Error("expected the strip to be laid out");
    }
    const stripBottom = stripBox.y + stripBox.height;
    const top = async (locator: Locator): Promise<number> => {
      const box = await locator.boundingBox();
      if (box === null) {
        throw new Error("expected the pane to be laid out");
      }
      return box.y;
    };

    /**
     * One gap under the strip.
     *
     * Both ends of this have shipped. Too much and the heading sits in the
     * middle of an empty band — 80px of duplicated clearance, which is what
     * the pane used to add on top of the strip's own. Too little and it is
     * stuck to the top of the content, which is what replacing that
     * duplication with nothing produced: a 2px gap.
     */
    const fieldsGap =
      (await top(page.locator('[data-val-pane="fields"]'))) - stripBottom;
    expect(fieldsGap).toBeGreaterThan(8);
    expect(fieldsGap).toBeLessThan(24);

    /**
     * The preview has no strip, so its address bar takes the strip's line:
     * the same distance under the top bar, not the strip's clearance on top
     * of a strip that is not there.
     */
    await goTo(page, "Preview");
    const previewTop = await top(page.locator('[data-val-pane="canvas"]'));
    expect(Math.abs(previewTop - stripBox.y)).toBeLessThan(2);
  });

  test("puts the way out at the far right of the preview", async ({ page }) => {
    await openPreview(page);
    await goTo(page, "Preview");

    const exit = page.getByRole("button", { name: "Exit Preview" });
    await expect(exit).toBeVisible();
    const exitBox = await exit.boundingBox();
    const viewport = page.viewportSize();
    if (exitBox === null || viewport === null) {
      throw new Error("expected the preview's header to be laid out");
    }

    /**
     * Where you can GO is the bar along the bottom, how to LEAVE is the X at
     * the end of the preview's own header -- on the screen, not pushed off
     * the end of a row that has outgrown it.
     */
    expect(exitBox.x + exitBox.width).toBeGreaterThan(viewport.width - 32);
    expect(exitBox.x + exitBox.width).toBeLessThanOrEqual(viewport.width);
  });

  /**
   * The whole point of the panes.
   *
   * Edit, look, edit again — and every hop between them has to be free. The
   * canvas is the running site in a frame, so a remount is a full page load:
   * the scroll position, the client state and any route you had navigated to
   * inside it all go. The frame is therefore tagged and the tag is looked for
   * again, because "the canvas is still on screen" is true of a reloaded one.
   */
  test("moves between the panes without reloading the page", async ({
    page,
  }) => {
    await openPreview(page);
    const frame = canvasFrame(page);
    await expect(frame).toHaveCount(1);
    await frame.evaluate((node) => {
      node.setAttribute("data-e2e-probe", "same-frame");
    });

    // Every hop there is, both ways, twice.
    const hops: ReadonlyArray<Stop> = [
      "On this page",
      "Preview",
      "On this page",
      "Preview",
    ];
    for (const stop of hops) {
      // Gone to without asking whether it is there. Skipping a missing view
      // would let this pass on the very regression it is here to catch.
      await goTo(page, stop);
      await expect(
        frame,
        `the canvas was thrown away and rebuilt on the way to ${stop}`,
      ).toHaveAttribute("data-e2e-probe", "same-frame");
    }
  });

  /**
   * Preview, on a phone, is "take me there", and Content "take me back".
   *
   * Not a toggle that closes: edit, look, edit again is the loop this screen is
   * for, and a button that tore the page down every other press made the middle
   * step cost a page load. Leaving is the X, and only the X.
   */
  test("goes to the page and back on the pane bar", async ({ page }) => {
    await openStudio(page, HOME);
    await expect(canvasFrame(page)).toHaveCount(0);

    await paneButton(page, "Preview").click();
    await expect(paneButton(page, "Preview")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(canvasFrame(page)).toBeVisible();

    await paneButton(page, "Content").click();
    await expect(paneButton(page, "Content")).toHaveAttribute(
      "aria-current",
      "page",
    );
    // The page is still there, off screen, rather than gone: that is the
    // difference between coming back and closing.
    await expect(canvasFrame(page)).toHaveCount(1);
    await expect(onThisPage(page)).toBeVisible();

    await paneButton(page, "Preview").click();
    await expect(paneButton(page, "Preview")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  /**
   * Picking on the page is a request to edit the thing picked.
   *
   * So it has to end at the field, every time: On this page, in Content,
   * scrolled to the field that was picked. On a phone the field is on the
   * pane the page is NOT on, so a pick that only changed the view left you
   * looking at the page you had just selected on.
   */
  test("picking on the page lands on the fields", async ({ page }) => {
    await openPreview(page);

    // A fresh browser has no preview cookie, so the page mounts none of Val's
    // client code and reports nothing to pick -- until the canvas turns
    // preview mode on by itself (`CanvasPreviewNotice`).
    await paneButton(page, "Content").click();
    await expect(
      page.getByRole("heading", { name: /On this page \d/ }),
    ).toBeVisible({ timeout: 60_000 });

    // With the page open Select starts armed; Preview puts the page in
    // front of you, with Select in its header, which is where a pick happens.
    await goTo(page, "Preview");
    await expect(contentSelectOn(page)).toBeVisible();
    // Plain Select, which opens every field in Content. What Select starts
    // in types in a text where it is: the test below.
    await chooseSelectMode(page, "select");

    const target = page
      .frameLocator('iframe[title^="Preview of"]')
      .locator(`[data-val-path='${TEXT_FIELD}']`);
    await expect(target).toBeVisible();
    await target.click({ force: true });

    // The field is open in the editor...
    await expect
      .poll(() => decodeURIComponent(page.url()), {
        message: "picking on the page did not open the field it belongs to",
      })
      .toContain('."hero"."lead"');
    // ...and the phone is looking at the fields, not still at the page.
    await expect(paneButton(page, "Content")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(onThisPage(page)).toBeVisible();
    // Scrolled to it, rather than listing it somewhere below the fold.
    const row = page.locator(`[data-canvas-field='${TEXT_FIELD}']`);
    await expect(row).toBeInViewport();
  });

  /**
   * In the mode Select starts in, a pick of a text is typed in where it is.
   *
   * So on a phone it stays on the page: the caret is there, and sliding to
   * Content would take the text being typed in off the screen.
   */
  test("picking a text on the page, as Select starts, types in it there", async ({
    page,
  }) => {
    await openPreview(page);
    await paneButton(page, "Content").click();
    await expect(
      page.getByRole("heading", { name: /On this page \d/ }),
    ).toBeVisible({ timeout: 60_000 });
    await goTo(page, "Preview");
    await expect(
      page.getByRole("button", {
        name: "Stop selecting and editing on the page",
      }),
    ).toBeVisible();

    const preview = page.frameLocator('iframe[title^="Preview of"]');
    const target = preview.locator(`[data-val-path='${TEXT_FIELD}']`);
    await expect(target).toBeVisible();
    await target.click();

    await expect(preview.locator("[data-val-inline-editor]")).toBeFocused();
    await expect(paneButton(page, "Preview")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  test("stops the page when you exit", async ({ page }) => {
    await openPreview(page);

    await page.getByRole("button", { name: "Exit Preview" }).click();

    // Not merely hidden: a closed canvas that is still mounted is a second copy
    // of the site running in this tab.
    await expect(canvasFrame(page)).toHaveCount(0);
    await expect(onThisPage(page)).toHaveCount(0);
    // And the editor is back, at the page it was on.
    await expect(page.locator("#val-content-area")).toBeVisible();
    await expect(paneButton(page, "Content")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
  /**
   * The state the phone kept getting stuck in, forced rather than raced.
   *
   * The reported failure was that tapping a field showed neither pane properly:
   * the workspace came to rest between the editor and the page — half of each on
   * screen — and stayed there. Selecting a different page did not recover it;
   * only closing the canvas did.
   *
   * It got there because a pane was a scroll position, and the canvas pane holds
   * a same-origin frame. `scrollIntoView` inside such a frame walks out of it and
   * scrolls the embedder's containers, and it reveals an ELEMENT rather than a
   * pane, so it leaves the scroller anywhere. A pick made it happen for real,
   * but only on a phone busy enough to lose the race — desktop Chromium driving a
   * 390px viewport is not, so asserting on a pick alone proves little either way.
   *
   * So this does the thing the page used to do, at a moment of its choosing. What
   * is asserted is that it changes nothing: there is no scroll offset to write
   * to any more — see `overflow-clip` in `PageWorkspace` — so nothing has to be
   * quicker than the browser, or know which browser behaviour did it.
   */
  /**
   * QUARANTINED - see https://github.com/valbuild/val/issues/569.
   *
   * The intent is right - assert the column STAYS on screen rather than passing
   * on a transient frame - but the `waitForTimeout(2000)` at the end is a guess
   * at how long `behavior: "smooth"` takes. Under load the scroll is still in
   * flight when the final check runs and it fails on a mid-flight position. The
   * fix is to poll `window.scrollY` until it stops changing, which is the real
   * precondition, so the assertion means "settled and on screen".
   */
  test.skip("cannot be left between modes by a scroll inside the page", async ({
    page,
  }) => {
    await openPreview(page);
    await paneButton(page, "Content").click();
    // The canvas turns preview mode on by itself (`CanvasPreviewNotice`).
    const fields = page.getByRole("heading", { name: /On this page \d/ });
    await expect(fields).toBeVisible({ timeout: 60_000 });

    const frame = page
      .frames()
      .find((candidate) => candidate.url().includes("val_canvas"));
    expect(frame, "the canvas never loaded the page").toBeTruthy();

    /*
     * On the page's LAST tagged element, so the scroll has real work to do.
     * `scrollIntoView` on something already in view moves nothing, and a test
     * that reveals what is already revealed asserts nothing.
     */
    const before = await frame!.evaluate(() => {
      const tagged = document.querySelectorAll("[data-val-path]");
      const target = tagged[tagged.length - 1];
      if (target === undefined) return null;
      const scrollY = window.scrollY;
      target.scrollIntoView({ block: "center", behavior: "smooth" });
      return scrollY;
    });
    expect(before, "the page reported nothing to scroll to").not.toBeNull();
    await expect
      .poll(() => frame!.evaluate(() => window.scrollY), {
        message: "the page's own scroll never moved, so nothing was tested",
      })
      .not.toBe(before);

    /**
     * The fields column, whole.
     *
     * The width check is the point. "Is the fields column visible" passes with
     * the two modes split down the middle, which is exactly the state being
     * ruled out — so what is measured is that it occupies the viewport rather
     * than half of it.
     */
    const viewport = page.viewportSize();
    const wholeOnScreen = async () => {
      const box = await fields.boundingBox();
      if (box === null || viewport === null) return null;
      return box.x >= -1 && box.x + box.width <= viewport.width + 1;
    };
    await expect
      .poll(wholeOnScreen, {
        message: "the page's scroll left the workspace between two modes",
      })
      .toBe(true);
    // And it stays: the smooth scroll above is still arriving.
    await page.waitForTimeout(2000);
    expect(await wholeOnScreen()).toBe(true);
  });
});

/**
 * Dragging a list row with the preview open, on a phone.
 *
 * dnd-kit's `DragOverlay` — the card that follows the finger — is
 * `position: fixed`, placed at the dragged row's client rect. Fixed positioning
 * resolves against the viewport only while no ancestor is transformed, and the
 * phone's two panes ride on a track that was transformed even when it was
 * standing still (`translateX(0%)` moves nothing and still creates a containing
 * block). So with the preview open the overlay's `top` was measured against a
 * box already pushed down by `PHONE_STRIP_CLEARANCE`: the card floated 132px
 * below the finger.
 *
 * That number is not only cosmetic. dnd-kit collides the OVERLAY's rect against
 * the rows to decide where the drop lands, so the same 132px moved the drop
 * about three rows past where the row was being aimed — which is how this was
 * reported. Measuring the gap between the finger and the overlay therefore pins
 * both halves at once, and it is the half a screenshot cannot show.
 */
test.describe("dragging a list row on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });

  /** How far the finger moves between samples, in px. */
  const STEP = 12;

  /** The drag overlay: the only `position: fixed` box holding a grip. */
  async function overlayCenterY(page: Page): Promise<number | null> {
    return page.evaluate(() => {
      const root = document.getElementById("val-shadow-root")?.shadowRoot;
      if (!root) return null;
      const overlay = Array.from(root.querySelectorAll("div")).find(
        (el) =>
          getComputedStyle(el).position === "fixed" &&
          el.querySelector("svg.lucide-grip-vertical") !== null,
      );
      if (!overlay) return null;
      const rect = overlay.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
  }

  test("keeps the dragged row under the finger", async ({ page }) => {
    // Content, the page's own structure, is where its lists are: the column
    // is that with the preview closed.
    await openStudio(page, HOME);
    await expect(onThisPage(page)).toHaveCount(0);

    const grip = page
      .locator("#val-shadow-root")
      .locator("button:has(svg.lucide-grip-vertical)")
      .first();
    await expect(grip).toBeEnabled();
    // The first list on this page is below the fold on a phone, and a drag has
    // to start from somewhere the finger can reach.
    await grip.scrollIntoViewIfNeeded();
    await expect
      .poll(async () => (await grip.boundingBox())?.y ?? -1)
      .toBeGreaterThan(0);
    const box = (await grip.boundingBox())!;

    /*
     * Real touch events, over CDP.
     *
     * Playwright's `touchscreen` taps and does not drag, and `mouse` never
     * reaches dnd-kit's touch sensor — which is the one that matters here,
     * since the mouse sensor is not what a phone uses.
     */
    const cdp = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2;
    const startY = box.y + box.height / 2;
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", y: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y }],
      });

    await touch("touchStart", startY);
    try {
      /*
       * The first move STARTS the drag rather than being part of it.
       *
       * dnd-kit's touch sensor activates on the first `touchmove`, and that is
       * the event that mounts the overlay — at the row's own position, with
       * nothing translated yet. So it is one step behind by construction and
       * for that one event only: from the next move on the overlay is exactly
       * where the finger is, and holding still does not change either number.
       */
      await touch("touchMove", startY + STEP);
      for (let step = 2; step <= 8; step++) {
        const y = startY + step * STEP;
        await touch("touchMove", y);
        /*
         * Polled rather than read straight back: the overlay's position is a
         * render, and the event was dispatched, not awaited to paint. A gap
         * that is there because the overlay is anchored to the wrong box never
         * closes, so the poll runs out and says so.
         *
         * One pixel of rounding, and nothing more. The bug was 132 of them, so
         * a loose bound would catch it too — but any drift at all means the
         * overlay is positioned against something other than the viewport,
         * which is the mistake rather than its size.
         */
        await expect
          .poll(
            async () => {
              const center = await overlayCenterY(page);
              return center === null ? null : Math.abs(center - y);
            },
            {
              message:
                "the dragged row did not follow the finger — a transformed ancestor is the usual reason",
            },
          )
          .toBeLessThanOrEqual(1);
      }
    } finally {
      await touch("touchEnd", startY);
    }
  });
});
