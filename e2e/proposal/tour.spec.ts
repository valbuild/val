import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import { composer, send } from "../http/assistant";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * The editing tour and the Sketchpad offer (`docs/plans/onboarding-tour.md`).
 *
 * The tour's steps are the Studio's and fixed; the assistant only offers it
 * or starts it (`start_tour`), and the person chooses. Finished or turned
 * down, it is kept on their account (`ai_get_tour` / `ai_tour_update`, here
 * the mock content host) and not offered again. The Sketchpad offer asks
 * Sketch it together / Just build it before a page is written, and is not
 * made again in a chat after Just build it.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1440, height: 900 },
});

// The first test compiles the Studio for this server.
test.setTimeout(300_000);

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.tour(null);
});

function studioOf(page: Page) {
  return page.locator("#val-shadow-root");
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (!dir) return;
  // The card and the ring move into place: a picture taken mid-move shows
  // neither.
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function openChat(page: Page): Promise<void> {
  await openHttpStudio(page, "/val?panel=ai");
  await composer(page);
}

/** The tour's card: its title, and where it is in the tour. */
function tourCard(page: Page) {
  return studioOf(page)
    .getByRole("dialog")
    .filter({ hasText: /\d \/ 6/ });
}

const TITLES = [
  "Edit right on the page",
  "The same content, as a form",
  "Your changes are safe here",
  "Ask for changes in plain words",
  "Publish makes it live",
  "Write a page together",
];

test("offered with Show me / Not now, shown step by step, and not offered again once done", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
    response: "Enjoy the tour.",
  });
  await openChat(page);
  await send(page, "Thanks, what now?");
  const studio = studioOf(page);
  const offer = studio.getByTestId("offer-tour");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await expect(offer).toContainText(
    "Want a 1-minute tour of how editing works?",
  );
  await shot(page, "tour-offer");
  await offer.getByRole("button", { name: "Show me" }).click();

  for (const [index, title] of TITLES.entries()) {
    await expect(tourCard(page)).toContainText(title, { timeout: 15_000 });
    await expect(tourCard(page)).toContainText(`${index + 1} / 6`);
    if (index === 0) {
      // Their own site: the page's heading, once the preview has opened
      // and said where its content is.
      await expect(tourCard(page)).toContainText(
        "Click your heading “Content as code” to edit it",
        { timeout: 30_000 },
      );
    }
    if (index < TITLES.length - 1) {
      await expect(
        tourCard(page).getByRole("button", { name: "End tour" }),
      ).toBeVisible();
    }
    await shot(page, `tour-step-${index + 1}`);
    await tourCard(page)
      .getByRole("button", {
        name: index === TITLES.length - 1 ? "Done" : "Next",
      })
      .click();
  }
  await expect(tourCard(page)).toHaveCount(0);
  await expect
    .poll(async () => (await mock.tourState()) || null)
    .toMatchObject({
      state: "completed",
    });

  // Asked to offer it again: refused, and no card.
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
    response: "Sure.",
  });
  await send(page, "Anything else?");
  await expect(studio.getByText("Sure.")).toBeVisible({ timeout: 60_000 });
  await expect(studio.getByTestId("offer-tour")).toHaveCount(0);
  const calls = (await mock.aiState()).toolCalls.filter(
    (call) => call.name === "start_tour",
  );
  expect(calls.at(-1)?.isError).toBe(true);
});

test("asked how to publish: the tour opens at its Publish step", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [
      { type: "tool", name: "start_tour", arguments: { step: "publish" } },
    ],
    response: "Here is how publishing works.",
  });
  await openChat(page);
  await send(page, "How do I publish?");
  await expect(tourCard(page)).toContainText("Publish makes it live", {
    timeout: 60_000,
  });
  await expect(tourCard(page)).toContainText("5 / 6");
  await tourCard(page).getByRole("button", { name: "Back" }).click();
  await expect(tourCard(page)).toContainText("Ask for changes in plain words");
});

test("the heading follows the preview: opened late, and gone on a page with no content", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [
      { type: "tool", name: "start_tour", arguments: { step: "fields" } },
    ],
    response: "Here.",
  });
  await openChat(page);
  await send(page, "Where are the fields?");
  const studio = studioOf(page);
  await expect(tourCard(page)).toContainText(TITLES[1], { timeout: 60_000 });
  // No page open, so no heading to show the field of yet.
  const field = studio.locator("[data-val-studio-path]", {
    hasText: "The first thing on the page",
  });
  await expect(field).toHaveCount(0);
  await studio.getByRole("button", { name: "Open the canvas" }).click();
  await expect(field.first()).toBeVisible({ timeout: 60_000 });
  await expect(tourCard(page)).toContainText("2 / 6");

  await tourCard(page).getByRole("button", { name: "Back" }).click();
  await expect(tourCard(page)).toContainText("“Content as code”");
  // The person goes to a page Val has no content on.
  await studio
    .locator('[data-val-tour="canvas"] iframe')
    .first()
    .contentFrame()
    .locator("body")
    .evaluate(() => {
      window.location.assign("/login");
    });
  await expect(tourCard(page)).toContainText(
    "Click any text or image on the page to edit it.",
    { timeout: 30_000 },
  );
});

test("a question mid-tour is answered, and the tour carries on", async ({
  page,
}) => {
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: {} }],
    response: "Take a look around.",
  });
  await openChat(page);
  await send(page, "How does this work?");
  await expect(tourCard(page)).toContainText(TITLES[0], { timeout: 60_000 });
  await tourCard(page).getByRole("button", { name: "Next" }).click();
  await expect(tourCard(page)).toContainText(TITLES[1]);

  await mock.aiScript({
    steps: [],
    response: "A proposal is where your changes wait until you publish them.",
  });
  await send(page, "What is a proposal?");
  await expect(
    studioOf(page).getByText(
      "A proposal is where your changes wait until you publish them.",
    ),
  ).toBeVisible({ timeout: 60_000 });
  // Still there, at the same step.
  await expect(tourCard(page)).toContainText(TITLES[1]);
  await shot(page, "tour-question-mid-tour");
  await tourCard(page).getByRole("button", { name: "Next" }).click();
  await expect(tourCard(page)).toContainText(TITLES[2]);
  await tourCard(page).getByRole("button", { name: "End tour" }).click();
  await expect(tourCard(page)).toHaveCount(0);
});

test("Not now is kept on the account", async ({ page }) => {
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
    response: "Any time.",
  });
  await openChat(page);
  await send(page, "Thanks");
  const offer = studioOf(page).getByTestId("offer-tour");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(studioOf(page).getByTestId("offer-tour-declined")).toBeVisible();
  await expect
    .poll(async () => (await mock.tourState()) || null)
    .toMatchObject({
      state: "dismissed",
    });
});

test("content that does not keep the tour: offered, and Not now kept in this browser", async ({
  page,
}) => {
  // An older content service: its socket refuses the tour's messages with
  // an id-less error.
  await mock.tour(false);
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
    response: "Any time.",
  });
  await openChat(page);
  await send(page, "Thanks");
  const offer = studioOf(page).getByTestId("offer-tour");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(studioOf(page).getByTestId("offer-tour-declined")).toBeVisible();
  expect(
    await page.evaluate(() => localStorage.getItem("val:tour:dismissed")),
  ).toBe("true");

  // After a reload, read from this browser: not offered again.
  await page.reload();
  await composer(page);
  await mock.aiScript({
    steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
    response: "Sure.",
  });
  await send(page, "Anything else?");
  await expect(studioOf(page).getByText("Sure.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(studioOf(page).getByTestId("offer-tour")).toHaveCount(0);
  const calls = (await mock.aiState()).toolCalls.filter(
    (call) => call.name === "start_tour",
  );
  expect(calls.at(-1)?.isError).toBe(true);
});

test("a choice the account never got is not put on the next person's", async ({
  page,
  context,
}) => {
  // Not kept by the service yet, so it waits in this browser.
  await mock.tour(false);
  const offered = {
    steps: [
      { type: "tool" as const, name: "start_tour", arguments: { offer: true } },
    ],
    response: "Any time.",
  };
  await mock.aiScript(offered);
  await openChat(page);
  await send(page, "Thanks");
  const offer = studioOf(page).getByTestId("offer-tour");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(studioOf(page).getByTestId("offer-tour-declined")).toBeVisible();

  // Someone else signs in here, and the service keeps the tour now.
  await mock.tour(null);
  await context.addCookies([sessionCookie("linus")]);
  await openChat(page);
  await mock.aiScript(offered);
  await send(page, "Hello");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  expect(await mock.tourState()).toBeNull();

  // The first one back: theirs is sent.
  await context.addCookies([sessionCookie("ada")]);
  await openChat(page);
  await expect
    .poll(async () => (await mock.tourState()) || null)
    .toMatchObject({ state: "dismissed" });
});

test("Sketch it together: a first draft in the Sketchpad, with the blocks that need input highlighted, then Build", async ({
  page,
}) => {
  await mock.nextSketchpadId("sketch-1");
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "offer_sketchpad",
        arguments: { about: "the About page" },
      },
      {
        type: "tool",
        name: "create_sketchpad",
        arguments: {
          text: "--- /about\n# About Bergen Bakery\nWe bake bread and cakes every morning.\n## Opening hours\nMon–Fri 07–17\n",
        },
      },
      {
        type: "tool",
        name: "highlight_sketchpad_blocks",
        arguments: {
          id: "sketch-1",
          match: ["## Opening hours", "Mon–Fri 07–17"],
          color: "amber",
          note: "Are these your hours?",
        },
      },
    ],
    response: "Here is a first draft. Change what you like, then press Build.",
  });
  await openChat(page);
  await send(page, "Let's write the About page");
  const studio = studioOf(page);
  const offer = studio.getByTestId("offer-sketchpad");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await expect(offer).toContainText(
    "Want to sketch it together first? I'll draft it, you change what you like, then I build it.",
  );
  await shot(page, "sketchpad-offer");
  await offer.getByRole("button", { name: "Sketch it together" }).click();
  // The Sketchpad opens beside the assistant, with the draft, and the
  // blocks the assistant wants input on marked with its question.
  await expect(studio.getByText("Are these your hours?").first()).toBeVisible({
    timeout: 60_000,
  });
  await expect(studio.getByText("About Bergen Bakery").first()).toBeVisible();
  await shot(page, "sketchpad-open-highlights");

  await mock.aiScript({ steps: [], response: "Built the About page." });
  await studio
    .getByRole("button", { name: /^Build\b/ })
    .first()
    .click();
  // Build sends the person's message; the assistant's tab may be behind.
  const assistantTab = studio.getByRole("tab", { name: "Assistant" });
  if (await assistantTab.isVisible()) await assistantTab.click();
  await expect(studio.getByText("Built the About page.")).toBeVisible({
    timeout: 60_000,
  });
  // The offer stays in the conversation as what was chosen.
  await expect(studio.getByTestId("offer-sketchpad-accepted")).toBeVisible();
  await shot(page, "sketchpad-build");
});

test("Just build it: not offered again in that chat", async ({ page }) => {
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "offer_sketchpad",
        arguments: { about: "the menu" },
      },
    ],
    response: "Building the menu.",
  });
  await openChat(page);
  await send(page, "Help me with the menu");
  const offer = studioOf(page).getByTestId("offer-sketchpad");
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await offer.getByRole("button", { name: "Just build it" }).click();
  await expect(studioOf(page).getByText("Building the menu.")).toBeVisible({
    timeout: 60_000,
  });

  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "offer_sketchpad",
        arguments: { about: "the about page" },
      },
    ],
    response: "Writing it.",
  });
  await send(page, "Now the About page");
  await expect(studioOf(page).getByText("Writing it.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(studioOf(page).getByTestId("offer-sketchpad")).toHaveCount(0);

  // Nor after a reload, where the chat says what was chosen.
  await page.reload();
  await composer(page);
  await expect(
    studioOf(page).getByTestId("offer-sketchpad-declined"),
  ).toBeVisible({ timeout: 60_000 });
  await mock.aiScript({
    steps: [
      {
        type: "tool",
        name: "offer_sketchpad",
        arguments: { about: "the contact page" },
      },
    ],
    response: "On it.",
  });
  await send(page, "And the contact page");
  await expect(studioOf(page).getByText("On it.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(studioOf(page).getByTestId("offer-sketchpad")).toHaveCount(0);
});

for (const offline of [false, true]) {
  test(`a turn stopped ${offline ? "with no connection" : "by the service"} closes the offer it left waiting`, async ({
    page,
  }) => {
    await mock.aiScript({
      steps: [{ type: "tool", name: "start_tour", arguments: { offer: true } }],
      response: "Never said.",
    });
    // The assistant's socket, to cut: closed, and every new one closed too.
    const open: { close: () => Promise<void> }[] = [];
    let cut = false;
    await page.routeWebSocket(/\/ai\//, (ws) => {
      if (cut) {
        void ws.close();
        return;
      }
      ws.connectToServer();
      open.push(ws);
    });
    await openChat(page);
    await send(page, "Thanks");
    const studio = studioOf(page);
    await expect(studio.getByTestId("offer-tour")).toBeVisible({
      timeout: 60_000,
    });
    expect(open.length).toBeGreaterThan(0);
    if (offline) {
      cut = true;
      await Promise.all(open.map((ws) => ws.close()));
    }
    await studio.getByRole("button", { name: "Stop generating" }).click();
    await expect(studio.getByText(/Stopped after/)).toBeVisible();
    // At once, so counted rather than waited for: a proposal's chat is read
    // again a few seconds later, which would take the buttons away by itself.
    expect(await studio.getByTestId("offer-tour").count()).toBe(0);
    // Not turned down either: that is the person's to say.
    expect(await studio.getByTestId("offer-tour-declined").count()).toBe(0);
    expect(await mock.tourState()).toBeNull();
  });
}

test.describe("on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("every step, as a card", async ({ page }) => {
    await mock.aiScript({
      steps: [{ type: "tool", name: "start_tour", arguments: {} }],
      response: "Have a look.",
    });
    await openHttpStudio(page, "/val?panel=ai");
    await composer(page);
    await send(page, "How does this work?");
    for (const [index, title] of TITLES.entries()) {
      await expect(tourCard(page)).toContainText(title, { timeout: 30_000 });
      if (index === 0) {
        await expect(tourCard(page)).toContainText(
          "Click your heading “Content as code”",
          { timeout: 30_000 },
        );
      }
      if (index === 2) {
        // Where you are, which on a phone is the chip.
        await expect(
          studioOf(page).locator('[data-val-tour="proposal"]'),
        ).toBeVisible();
      }
      await shot(page, `tour-phone-step-${index + 1}`);
      await tourCard(page)
        .getByRole("button", {
          name: index === TITLES.length - 1 ? "Done" : "Next",
        })
        .click();
    }
    await expect(tourCard(page)).toHaveCount(0);
  });

  test("a field that was open before the tour is shown at its step", async ({
    page,
  }) => {
    const tour = {
      steps: [{ type: "tool" as const, name: "start_tour", arguments: {} }],
      response: "Have a look.",
    };
    const field = studioOf(page)
      .locator("[data-val-studio-path]", {
        hasText: "The first thing on the page",
      })
      .first();
    const toFields = async () => {
      await expect(tourCard(page)).toContainText("“Content as code”", {
        timeout: 60_000,
      });
      // The Preview is in front, and the field, where open, is behind it.
      await expect(field).not.toBeInViewport();
      await tourCard(page).getByRole("button", { name: "Next" }).click();
      await expect(tourCard(page)).toContainText("2 / 6");
      await expect(field).toBeInViewport({ timeout: 15_000 });
    };
    await mock.aiScript(tour);
    await openHttpStudio(page, "/val?panel=ai");
    await composer(page);
    await send(page, "How does this work?");
    await toFields();
    await tourCard(page).getByRole("button", { name: "End tour" }).click();

    // Again, with the field still open from the first time.
    await mock.aiScript(tour);
    await studioOf(page)
      .getByRole("button", { name: "Assistant", exact: true })
      .click();
    await send(page, "Show me again");
    await toFields();
  });
});
