import { expect, test, type Page } from "@playwright/test";
import {
  HTTP_APP_PORT,
  MOCK_PROPOSAL,
  PROPOSAL_APP_PORT,
} from "../http/config";
import {
  openHttpStudio as openSiteStudio,
  type MockSetupInput,
} from "../http/httpMode";
import { send } from "../http/assistant";
import { mock, openHttpStudio, sessionCookie } from "./codeModeStudio";

/**
 * The whole way through setup mode (`packages/ui/spa/hooks/setupMode.ts`),
 * from the person landing in the proposal a setup on val.build opened to an
 * ordinary proposal, and what a reload shows at each point of it.
 *
 *     arriving → card → building → ready → studio
 *                              ↘ failed ↗
 *
 * `setupMode.spec.ts` looks at each of these closely. This one is about the
 * order, which is only ever forward, and about the end: "Your site is ready"
 * is said when it becomes so, in the visit it does, and never again. What
 * decides that is content's (`firstVersion.status`, by `ai_setup_update`),
 * so a reload, another tab and another day all open an ordinary proposal.
 *
 * What a person sees is recorded frame by frame (`recordStages`), because
 * what went wrong here was on screen for a moment: a card that came back, an
 * announcement repeated on every open.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
  viewport: { width: 1600, height: 1000 },
});

// The first test compiles the Studio for this server.
test.setTimeout(300_000);

const BRIEF = "A site for my bakery in Bergen: the menu and opening hours.";
const ANSWER = "Bergen Bakery is up: a front page and a Menu page.";
const PLAN = {
  steps: [
    { id: "hero", doing: "Writing the hero", done: "Hero" },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
    { id: "hours", doing: "Adding the opening hours", done: "Opening hours" },
  ],
};
const report = (args: unknown) => ({
  type: "tool" as const,
  name: "report_build_steps",
  arguments: args,
});
const writeFile = (content: string) => ({
  type: "tool" as const,
  name: "write_files",
  arguments: {
    files: { "src/components/Hero.tsx": content },
    message: "Write the hero",
  },
});
const hold = (name: string) => ({ type: "hold" as const, name });

function setup(over: Partial<MockSetupInput> = {}): MockSetupInput {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: null,
    summary: "A bakery in Bergen.",
    features: [],
    progress: [],
    proposal: { name: MOCK_PROPOSAL, status: "building", removing: [] },
    card: { closed: false },
    firstVersion: { status: "building", proposal: MOCK_PROPOSAL },
    ...over,
  };
}

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
});

/**
 * Where the person is, by what is on screen. `studio` is the Studio's own
 * top bar with nothing of the setup's: an ordinary proposal.
 */
type Stage =
  | "arriving"
  | "card"
  | "building"
  | "failed"
  | "ready"
  | "studio"
  | "nothing";

const ORDER: Stage[] = ["arriving", "card", "building", "ready", "studio"];

/** Every stage drawn since the document loaded, each change once, in order. */
async function recordStages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Reflect.set(window, "__stages", seen);
    const tick = () => {
      const root = document.getElementById("val-shadow-root")?.shadowRoot;
      const has = (selector: string) => root?.querySelector(selector) != null;
      const pill = root
        ?.querySelector('[data-testid="setup-pill"]')
        ?.getAttribute("data-state");
      const stage = has(
        '[data-testid="setup-ready"], [data-testid="setup-card-ready"]',
      )
        ? "ready"
        : has('[data-testid="setup-arriving-card"]')
          ? "arriving"
          : has('[data-testid="setup-prompt-card"]')
            ? "card"
            : (pill ??
              (has('[data-val-tour="publish"]') ? "studio" : "nothing"));
      if (seen[seen.length - 1] !== stage) seen.push(stage);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stagesOf(page: Page): Promise<Stage[]> {
  const seen = await page.evaluate<Stage[]>(() =>
    Reflect.get(window, "__stages"),
  );
  // Before the Studio's first paint, and between two of its commits.
  return seen.filter((stage) => stage !== "nothing");
}

/** Only forward: no stage is drawn after one that comes later. */
function expectForward(stages: Stage[]): void {
  const places = stages.map((stage) => ORDER.indexOf(stage));
  expect(places, stages.join(" → ")).toEqual([...places].sort((a, b) => a - b));
}

function studioOf(page: Page) {
  return page.locator("#val-shadow-root");
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.VAL_E2E_SCREENSHOTS;
  if (dir) await page.screenshot({ path: `${dir}/journey-${name}.png` });
}

/** Wait for `stage` to be what is on screen now. */
async function expectStage(page: Page, stage: Stage): Promise<void> {
  await expect
    .poll(async () => (await stagesOf(page)).at(-1), { timeout: 120_000 })
    .toBe(stage);
}

/**
 * An ordinary proposal, and nothing of the setup's but the conversation: the
 * chat still begins with the prompt, and says nothing is ready.
 */
async function expectOrdinaryProposal(page: Page): Promise<void> {
  const studio = studioOf(page);
  await expectStage(page, "studio");
  await expect(
    studio.getByRole("button", { name: "Publish", exact: true }),
  ).not.toHaveAttribute("aria-disabled", "true");
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 30_000 });
  for (const id of [
    "setup-top-bar",
    "setup-prompt-card",
    "setup-arriving-card",
    "setup-pill",
    "setup-ready",
  ]) {
    await expect(studio.getByTestId(id), id).toHaveCount(0);
  }
  await expect(studio.getByText(/site is ready/i)).toHaveCount(0);
  // Editable: an assistant that waits for nothing.
  await expect(studio.getByTestId("ai-composer-hint")).toHaveCount(0);
}

/** Reload, wait for `stage`, and answer every stage drawn on the way. */
async function reloadTo(page: Page, stage: Stage): Promise<Stage[]> {
  if (stage === "studio") {
    // The address follows the panes a moment later (`useWriteShellUrlState`),
    // and a reload before that has the assistant closed.
    await expect
      .poll(() => new URL(page.url()).searchParams.get("panel"))
      .toBe("ai");
  }
  await page.reload();
  await expectStage(page, stage);
  // Long enough for the thread and the proposal's own read to be in, and for
  // anything that would come back late to have done so.
  await expect(
    studioOf(page).getByText(BRIEF).filter({ visible: true }).first(),
  ).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1_500);
  await expectStage(page, stage);
  return stagesOf(page);
}

/** The setup, from landing with `?setup=` to the card over the preview. */
async function land(page: Page): Promise<void> {
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "card");
}

async function firstVersion() {
  return (await mock.setups())[0].firstVersion?.status;
}

test("from landing to an ordinary proposal, only forward, with a reload at every stage", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [
      report(PLAN),
      report({ done: "hero" }),
      hold("card"),
      report({ done: "menu" }),
      hold("closed"),
      report({ done: "hours" }),
    ],
    response: ANSWER,
  });
  await land(page);
  const studio = studioOf(page);

  // The card, and the same card after a reload, as far along as it was.
  await expect(studio.getByText("Step 2 of 3", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  expect(await stagesOf(page)).toEqual(["arriving", "card"]);
  expect(await reloadTo(page, "card")).toEqual(["arriving", "card"]);
  await expect(studio.getByText("Step 2 of 3", { exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await shot(page, "1-card-reloaded");
  await mock.aiRelease("card");
  await expect(studio.getByText("Step 3 of 3", { exact: true })).toBeVisible({
    timeout: 30_000,
  });

  // Closed: building, in the assistant. A reload does not open the card.
  await page.keyboard.press("Escape");
  await expectStage(page, "building");
  await expect(studio.getByTestId("setup-pill")).toContainText("3/3");
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });
  const reloaded = await reloadTo(page, "building");
  expectForward(reloaded);
  expect(reloaded).not.toContain("card");
  await expect(studio.getByTestId("setup-pill")).toContainText("3/3", {
    timeout: 30_000,
  });
  await shot(page, "2-building-reloaded");

  // The turn is over and the preview is not there yet: still building, and
  // after a reload too, with nobody having seen the turn end.
  await mock.aiRelease("closed");
  await expect(studio.getByText(ANSWER)).toBeVisible({ timeout: 60_000 });
  await expectStage(page, "building");
  const waiting = await reloadTo(page, "building");
  expectForward(waiting);
  expect(await firstVersion()).toBe("building");

  // The build lands: ready, said here, and told to content.
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await expectStage(page, "ready");
  await expect(studio.getByTestId("setup-ready")).toBeVisible();
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expectForward(await stagesOf(page));
  await shot(page, "3-ready");

  // And from then on an ordinary proposal: not a frame of the setup, on the
  // first reload or the next.
  for (const time of ["first", "second"]) {
    expect(await reloadTo(page, "studio"), `the ${time} reload`).toEqual([
      "studio",
    ]);
    await expectOrdinaryProposal(page);
  }
  await expect(studio.getByText(ANSWER)).toBeVisible();
  await shot(page, "4-ready-reloaded");
  // The brief went once in all of it.
  expect(
    (await mock.aiState()).prompts.filter((each) => !each.hidden),
  ).toHaveLength(1);
});

test("ready while the card is open, and reloaded: an ordinary proposal, not the card again", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [report(PLAN), ...PLAN.steps.map(({ id }) => report({ done: id }))],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "ready");
  expect(await stagesOf(page)).toContain("card");
  // It waits for the person, and goes into the assistant.
  await studioOf(page)
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await expect(studioOf(page).getByTestId("setup-ready")).toBeVisible();
  await expect(studioOf(page).getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
  await expectOrdinaryProposal(page);
});

test("ready, with content not hearing it at first: told again until it is kept, and a reload is ordinary", async ({
  page,
}) => {
  // The card is closed before the site is ready, so the lost one is ready's.
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.loseSetupUpdates(1);
  await mock.aiScript({ steps: [report(PLAN)], response: ANSWER });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 40_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
  await expectOrdinaryProposal(page);
});

test("the turn ended while nobody was looking, with a step never reported: ready on the next open, not building for ever", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    // Two of three: models leave the last one out.
    steps: [report(PLAN), report({ done: "hero" }), hold("away")],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "building");
  await expect(studioOf(page).getByTestId("setup-pill")).toContainText("2/3", {
    timeout: 60_000,
  });
  // The address follows the panes a moment later (`useWriteShellUrlState`).
  await expect
    .poll(() => new URL(page.url()).searchParams.get("panel"))
    .toBe("ai");
  const address = page.url();
  await page.goto("about:blank");
  await mock.aiRelease("away");
  await expect
    .poll(async () => (await mock.aiState()).runningTurns.length)
    .toBe(0);
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await page.goto(address);
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expectForward(await stagesOf(page));
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("stopped, and reloaded: still stopped, with Try again, which finishes it", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [report(PLAN), report({ done: "hero" }), hold("never")],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "building");
  const studio = studioOf(page);
  await expect(studio.getByTestId("setup-pill")).toContainText("2/3", {
    timeout: 60_000,
  });
  await studio.getByRole("button", { name: "Stop generating" }).click();
  await expectStage(page, "failed");

  await page.reload();
  await expectStage(page, "failed");
  await page.waitForTimeout(1_500);
  await expectStage(page, "failed");
  await shot(page, "5-stopped-reloaded");

  await mock.aiScript({
    steps: [report({ done: "menu" }), report({ done: "hours" })],
    response: ANSWER,
  });
  await studio
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("every step reported and then a failure: asked to fix it in the person's own words, with nothing left to report, it is ready", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.serverBuilds({ delayMs: 300 });
  await mock.aiScript({
    steps: [report(PLAN), ...PLAN.steps.map(({ id }) => report({ done: id }))],
    fail: "The model is overloaded",
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");

  await mock.aiScript({
    steps: [writeFile('export const hero = "Bakery";\n'), hold("fix")],
    response: ANSWER,
  });
  await send(page, "Fix it");
  await expectStage(page, "building");
  await mock.aiRelease("fix");
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("what the assistant made could not be built: stopped, with Try again, not building for ever", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.serverBuilds({ delayMs: 300, fail: "Unexpected token" });
  await mock.aiScript({
    steps: [
      report(PLAN),
      writeFile('export const hero = "Bakery";\n'),
      ...PLAN.steps.map(({ id }) => report({ done: id })),
    ],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");
  expect(await stagesOf(page)).not.toContain("ready");
  await page.reload();
  await expectStage(page, "failed");
  expect(await firstVersion()).toBe("building");

  await mock.serverBuilds({ delayMs: 300 });
  await mock.aiScript({
    steps: [writeFile('export const hero = "Bergen Bakery";\n')],
    response: ANSWER,
  });
  await studioOf(page)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("could not be built, and the fix asked for in the person's own words is stopped: still stopped, also after a reload", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.serverBuilds({ delayMs: 300, fail: "Unexpected token" });
  await mock.aiScript({
    steps: [
      report(PLAN),
      writeFile('export const hero = "Bakery";\n'),
      ...PLAN.steps.map(({ id }) => report({ done: id })),
    ],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");

  // Half a fix, which can be built.
  await mock.serverBuilds({ delayMs: 300 });
  await mock.aiScript({
    steps: [writeFile('export const hero = "Half";\n'), hold("never")],
    response: ANSWER,
  });
  await send(page, "Fix it");
  await expectStage(page, "building");
  await studioOf(page).getByRole("button", { name: "Stop generating" }).click();
  await expectStage(page, "failed");
  await page.waitForTimeout(3_000);
  await expectStage(page, "failed");
  await page.reload();
  await expectStage(page, "failed");
  await page.waitForTimeout(1_500);
  expect(await stagesOf(page)).not.toContain("ready");
  expect(await firstVersion()).toBe("building");
});

test("the connection is lost while it builds, and the turn ends before it is back: ready, with the answer in the chat", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.relayTurns();
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [report(PLAN), report({ done: "hero" }), hold("offline")],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "building");
  const studio = studioOf(page);
  await expect(studio.getByTestId("setup-pill")).toContainText("2/3", {
    timeout: 60_000,
  });
  await mock.aiOffline(true, { drop: true });
  await mock.aiRelease("offline");
  await expect
    .poll(async () => (await mock.aiState()).runningTurns.length)
    .toBe(0);
  await expectStage(page, "building");
  await mock.aiOffline(false);
  await expectStage(page, "ready");
  await expect(studio.getByText(ANSWER).first()).toBeVisible();
  await expect(
    studio.getByRole("button", { name: "Stop generating" }),
  ).toHaveCount(0);
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

/** Two by two pixels. */
const PICTURE = {
  name: "shop.png",
  dataUrl:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGNwaDgARAwQCgAoDgYBQzpj2gAAAABJRU5ErkJggg==",
};

test("the connection is lost while the brief's picture is uploaded: sent once it is back, and built", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true }, picture: PICTURE }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({ steps: [report(PLAN)], response: ANSWER });
  let uploads = 0;
  let upload: () => void = () => {};
  const held = new Promise<void>((resolve) => (upload = resolve));
  await page.route("**/ai/images?**", async (route) => {
    if (route.request().method() === "POST") {
      uploads += 1;
      await held;
    }
    await route.fallback();
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect.poll(() => uploads, { timeout: 60_000 }).toBe(1);
  await mock.aiOffline(true, { drop: true });
  // Long enough for the Studio to have noticed.
  await page.waitForTimeout(1_000);
  upload();
  await page.waitForTimeout(2_000);
  expect((await mock.aiState()).prompts).toEqual([]);
  await expectStage(page, "building");

  await mock.aiOffline(false);
  await expectStage(page, "ready");
  const { prompts } = await mock.aiState();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatchObject({ text: expect.stringContaining(BRIEF) });
  expect(prompts[0].imageKeys).toHaveLength(1);
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

/** The setup, with the brief held back by its picture, still uploading. */
async function landWithPictureUploading(page: Page): Promise<() => void> {
  await mock.setup(setup({ card: { closed: true }, picture: PICTURE }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({ steps: [report(PLAN)], response: ANSWER });
  let uploads = 0;
  let upload: () => void = () => {};
  const held = new Promise<void>((resolve) => (upload = resolve));
  await page.route("**/ai/images?**", async (route) => {
    if (route.request().method() === "POST") {
      uploads += 1;
      await held;
    }
    await route.fallback();
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect.poll(() => uploads, { timeout: 60_000 }).toBe(1);
  // Code mode is off as the proposal opens, and on its way on: not stopped.
  expect(await stagesOf(page)).not.toContain("failed");
  return upload;
}

/** Try again on the pill sends the brief, and it is built from there. */
async function expectBriefSentByTryAgain(page: Page): Promise<void> {
  expect((await mock.aiState()).prompts).toEqual([]);
  await studioOf(page)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "ready");
  // The brief alone, in the setup's conversation: not Try again's words too.
  const { prompts } = await mock.aiState();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatchObject({ text: expect.stringContaining(BRIEF) });
  const { segments } = (await mock.setups())[0];
  expect(segments.map((segment) => segment.sessionId)).toEqual([
    prompts[0].sessionId,
  ]);
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
}

test("New chat before the brief has gone: stopped, not building with nothing running, and Try again sends the brief", async ({
  page,
}) => {
  const upload = await landWithPictureUploading(page);
  await expectStage(page, "building");
  const studio = studioOf(page);
  await studio
    .getByRole("button", { name: "History", exact: true })
    .last()
    .click();
  await studio.getByRole("button", { name: "New chat" }).click();
  upload();
  await expectStage(page, "failed");
  await page.waitForTimeout(2_000);
  await expectStage(page, "failed");
  await expectBriefSentByTryAgain(page);
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("New chat while it builds: stopped, and nothing that other chat does makes it ready", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [
      report(PLAN),
      ...PLAN.steps.map(({ id }) => report({ done: id })),
      hold("last"),
    ],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expect
    .poll(async () => (await mock.aiState()).toolCalls.length, {
      timeout: 60_000,
    })
    .toBe(4);
  await expectStage(page, "building");
  const studio = studioOf(page);
  await studio
    .getByRole("button", { name: "History", exact: true })
    .last()
    .click();
  await studio.getByRole("button", { name: "New chat" }).last().click();
  await expectStage(page, "failed");

  await mock.aiScript({
    steps: [report({ done: "hours" })],
    response: "It has three tags.",
  });
  await send(page, "How many tags are there?");
  await expect(studio.getByText("It has three tags.")).toBeVisible({
    timeout: 60_000,
  });
  await page.waitForTimeout(2_000);
  await expectStage(page, "failed");
  expect(await firstVersion()).toBe("building");
  const asked = (await mock.aiState()).prompts.at(-1);
  expect(asked?.tools).not.toContain("report_build_steps");
});

test("code mode turned off before the brief has gone: stopped, and Try again turns it on and sends the brief", async ({
  page,
}) => {
  const upload = await landWithPictureUploading(page);
  await expectStage(page, "building");
  const studio = studioOf(page);
  await studio.getByRole("button", { name: "Code mode is on" }).click();
  await studio.getByRole("menuitem", { name: /Turn off code mode/ }).click();
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toHaveCount(0, { timeout: 60_000 });
  upload();
  await expectStage(page, "failed");
  await page.waitForTimeout(2_000);
  await expectBriefSentByTryAgain(page);
});

test("everything can be edited while it builds, and is kept", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [report(PLAN), hold("editing"), report({ done: "hero" })],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val/~/src/content/site.val.ts?setup=setup-1");
  await expectStage(page, "building");
  const studio = studioOf(page);
  // The first field: the address over the preview is a textbox as well.
  const field = studio
    .getByRole("textbox")
    .and(studio.locator(':not([aria-label="Canvas route"])'))
    .first();
  // Content is behind its switch once the setup is known, which can be before
  // or after the address opened the module in it.
  const openContent = studio.getByRole("button", { name: "Open Content" });
  await expect(async () => {
    if (await openContent.isVisible()) await openContent.click();
    await field.fill("Bergen Bakery", { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  await expect
    .poll(async () => (await mock.state()).patches, { timeout: 60_000 })
    .toMatchObject([{ path: "/src/content/site.val.ts" }]);
  await expectStage(page, "building");

  await mock.aiRelease("editing");
  await expect(studio.getByText(ANSWER)).toBeVisible({ timeout: 60_000 });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await expectStage(page, "ready");
  await expect(field).toHaveValue("Bergen Bakery");
});

/** Stopped with the card open, and closed to go on in the assistant. */
async function stopAndContinue(page: Page): Promise<void> {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [report(PLAN), report({ done: "hero" })],
    fail: "The model is overloaded",
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  const failed = studioOf(page).getByTestId("setup-card-failed");
  await expect(failed).toBeVisible({ timeout: 120_000 });
  await failed
    .getByRole("button", { name: "Continue in the assistant" })
    .click();
  await expectStage(page, "failed");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("panel"))
    .toBe("ai");
}

async function turnCodeModeOff(page: Page): Promise<void> {
  const studio = studioOf(page);
  await studio.getByRole("button", { name: "Code mode is on" }).click();
  await studio.getByRole("menuitem", { name: /Turn off code mode/ }).click();
  await expect(studio.getByRole("separator", { name: "Content" })).toBeVisible({
    timeout: 60_000,
  });
}

/** A question with code mode off, and on again: the next turn is a new part. */
async function askWithCodeModeOff(page: Page): Promise<void> {
  const studio = studioOf(page);
  await turnCodeModeOff(page);
  await mock.aiScript({ steps: [], response: "Open from 8 to 16." });
  await send(page, "When are we open?");
  await expect(studio.getByText("Open from 8 to 16.")).toBeVisible({
    timeout: 60_000,
  });
  await studio.getByRole("button", { name: "Turn on code mode" }).click();
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 60_000 });
}

/** The card is gone, the assistant has the conversation, nothing is held. */
async function expectStoppedPill(page: Page): Promise<void> {
  const studio = studioOf(page);
  await expect(studio.getByTestId("setup-pill")).toBeVisible();
  await expect(studio.getByTestId("setup-prompt-card")).toHaveCount(0);
  await expect(
    studio.getByText(BRIEF).filter({ visible: true }).first(),
  ).toBeVisible({ timeout: 60_000 });
  await expect(studio.getByTestId("ai-composer-hint")).toHaveCount(0);
  await expect(
    studio.getByRole("button", { name: "Publish", exact: true }),
  ).not.toHaveAttribute("aria-disabled", "true");
}

test("stopped, and closed to go on in the assistant: the pill, also after a reload, never the card, and Try again on it finishes", async ({
  page,
}) => {
  await stopAndContinue(page);
  await expectStoppedPill(page);
  await shot(page, "6-stopped-closed");
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });

  await page.reload();
  await expectStage(page, "failed");
  await page.waitForTimeout(1_500);
  expect(await stagesOf(page)).not.toContain("card");
  await expectStoppedPill(page);
  expect(await firstVersion()).toBe("building");

  await mock.aiScript({
    steps: [report({ done: "menu" }), report({ done: "hours" })],
    response: ANSWER,
  });
  await studioOf(page)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
  await expectOrdinaryProposal(page);
});

test("stopped, and the pill dismissed: an ordinary proposal with the conversation, for good", async ({
  page,
}) => {
  await stopAndContinue(page);
  const studio = studioOf(page);
  // The first telling is lost: the way out does not depend on it.
  await mock.loseSetupUpdates(1);
  await studio
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Dismiss" })
    .click();
  await expectOrdinaryProposal(page);
  await expect(studio.getByTestId("setup-steps-done")).toContainText(
    "1 of 3 steps",
  );
  await shot(page, "7-stopped-dismissed");

  // Not back on a reload, also before content has heard of it.
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
  await expectOrdinaryProposal(page);
  await expect.poll(firstVersion, { timeout: 60_000 }).toBe("ready");

  // And the assistant carries on as in any chat, with nothing announced.
  await mock.aiScript({ steps: [], response: "The menu is there now." });
  await send(page, "Add the menu");
  await expect(studio.getByText("The menu is there now.")).toBeVisible({
    timeout: 60_000,
  });
  expect(await stagesOf(page)).toEqual(["studio"]);
});

test("stopped in two tabs, and finished from one: not stopped in the other", async ({
  page,
}) => {
  await mock.relayTurns();
  await stopAndContinue(page);
  // As a tab that was not there when it stopped: from the transcript.
  await page.reload();
  await expectStage(page, "failed");
  const other = await page.context().newPage();
  await recordStages(other);
  await other.goto(page.url());
  await expectStage(other, "failed");
  await mock.aiScript({
    steps: [report({ done: "menu" }), report({ done: "hours" })],
    response: ANSWER,
  });
  await studioOf(other)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(other, "ready");
  await expectStage(page, "ready");
  await expect(studioOf(page).getByTestId("setup-pill")).toHaveCount(0);
});

test("could not be built, and tried again in another tab: not ready before that turn is done, however early its build lands", async ({
  page,
}) => {
  await mock.relayTurns();
  await mock.setup(setup({ card: { closed: true } }));
  await mock.serverBuilds({ delayMs: 300, fail: "Unexpected token" });
  await mock.aiScript({
    steps: [
      report(PLAN),
      writeFile('export const hero = "Bakery";\n'),
      ...PLAN.steps.map(({ id }) => report({ done: id })),
    ],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");
  await expect
    .poll(() => new URL(page.url()).searchParams.get("session"))
    .not.toBeNull();
  const other = await page.context().newPage();
  await recordStages(other);
  await other.goto(page.url());
  await expectStage(other, "failed");

  // The retry's code is built and served while its turn still runs.
  await mock.serverBuilds({ delayMs: 300 });
  await mock.aiScript({
    steps: [writeFile('export const hero = "Bergen Bakery";\n'), hold("retry")],
    fail: "The model is overloaded",
  });
  await studioOf(other)
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "building");
  await page.waitForTimeout(6_000);
  await expectStage(page, "building");
  // Nor in a tab that was not there when it started.
  await page.reload();
  await expectStage(page, "building");
  await page.waitForTimeout(3_000);
  expect(await stagesOf(page)).not.toContain("ready");
  expect(await firstVersion()).toBe("building");

  // And it stops there, so it is stopped here too.
  await mock.aiRelease("retry");
  await expectStage(other, "failed");
  await expectStage(page, "failed");
  expect(await firstVersion()).toBe("building");
});

test("tried again after a turn with code mode off, and reloaded while it runs: ready when it is done", async ({
  page,
}) => {
  await stopAndContinue(page);
  const studio = studioOf(page);
  await askWithCodeModeOff(page);

  await mock.aiScript({
    steps: [report({ done: "menu" }), hold("later"), report({ done: "hours" })],
    response: ANSWER,
  });
  await studio
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expectStage(page, "building");
  await expect
    .poll(async () => (await mock.setups())[0].segments)
    .toHaveLength(3);
  await page.reload();
  await expectStage(page, "building");
  await expect(studio.getByTestId("setup-pill")).toContainText("3/3", {
    timeout: 30_000,
  });
  await mock.aiRelease("later");
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("stopped, with code mode turned off after: Try again turns it on first, and the assistant builds with it", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await mock.aiScript({
    steps: [report(PLAN), report({ done: "hero" })],
    fail: "The model is overloaded",
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");
  await turnCodeModeOff(page);

  await mock.aiScript({
    steps: [report({ done: "menu" }), report({ done: "hours" })],
    response: ANSWER,
  });
  const studio = studioOf(page);
  await studio
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(
    studio.getByRole("button", { name: "Code mode is on" }),
  ).toBeVisible({ timeout: 60_000 });
  await expectStage(page, "ready");
  const asked = (await mock.aiState()).prompts.at(-1);
  expect(asked?.phase).toBe("code");
  expect(asked?.tools).toContain("report_build_steps");
  // In the code part of the conversation, not the content one it was in.
  const { segments } = (await mock.setups())[0];
  expect(asked?.sessionId).toBe(segments.at(-1)?.sessionId);
  expect(segments.at(-1)?.phase).toBe("code");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(await reloadTo(page, "studio")).toEqual(["studio"]);
});

test("a retry stopped in a later part of the conversation: still stopped after a reload, whichever part is read first", async ({
  page,
}) => {
  await mock.setup(setup({ card: { closed: true } }));
  await mock.serverBuilds({ delayMs: 300, fail: "Unexpected token" });
  await mock.aiScript({
    steps: [
      report(PLAN),
      writeFile('export const hero = "Bakery";\n'),
      ...PLAN.steps.map(({ id }) => report({ done: id })),
    ],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val?setup=setup-1");
  await expectStage(page, "failed");
  await askWithCodeModeOff(page);

  await mock.serverBuilds({ delayMs: 300 });
  await mock.aiScript({
    steps: [writeFile('export const hero = "Bergen Bakery";\n')],
    fail: "The model is overloaded",
  });
  const studio = studioOf(page);
  await studio
    .getByTestId("setup-pill")
    .getByRole("button", { name: "Try again" })
    .click();
  await expect
    .poll(async () => (await mock.setups())[0].segments)
    .toHaveLength(3);
  await expect(studio.getByText("The model is overloaded").first()).toBeVisible(
    {
      timeout: 60_000,
    },
  );
  await expectStage(page, "failed");
  const segments = (await mock.setups())[0].segments;

  let late = segments[2].sessionId;
  let held = 0;
  await page.route("**/ai/transcript/**", async (route) => {
    if (route.request().url().includes(late)) {
      held += 1;
      await new Promise((resolve) => setTimeout(resolve, 6_000));
    }
    await route.fallback();
  });
  for (const segment of [segments[2], segments[0]]) {
    late = segment.sessionId;
    held = 0;
    await page.reload();
    await expect.poll(() => held, { timeout: 60_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(9_000);
    await expectStage(page, "failed");
    expect(await stagesOf(page)).not.toContain("ready");
    expect(await firstVersion()).toBe("building");
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("from the site, code mode with a setup lands in the proposal, in setup mode", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({ steps: [report(PLAN), hold("never")] });
  await mock.proposalAddress(
    MOCK_PROPOSAL,
    `http://localhost:${PROPOSAL_APP_PORT}`,
  );
  await recordStages(page);
  await openSiteStudio(
    page,
    `http://localhost:${HTTP_APP_PORT}/val?mode=code&setup=setup-1`,
  );
  await page.waitForURL((url) => url.port === String(PROPOSAL_APP_PORT), {
    timeout: 120_000,
  });
  await expectStage(page, "card");
  expect(await stagesOf(page)).toEqual(["arriving", "card"]);
});

test("opened from the list of proposals, with nothing of the setup in the address: the card, and building once it is closed", async ({
  page,
}) => {
  await mock.setup(setup());
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: true, built: false });
  await mock.aiScript({
    steps: [report(PLAN), report({ done: "hero" }), hold("list")],
    response: ANSWER,
  });
  await recordStages(page);
  await openHttpStudio(page, "/val");
  // Nobody had landed in it yet: the brief goes from here.
  await expectStage(page, "card");
  const studio = studioOf(page);
  await expect(studio.getByText("Step 2 of 3", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await shot(page, "8-from-the-list");
  await page.keyboard.press("Escape");
  await expectStage(page, "building");
  await expect
    .poll(async () => (await mock.setups())[0].card)
    .toEqual({ closed: true });

  // Another tab, from the list again: not the card, the building.
  const other = await page.context().newPage();
  await recordStages(other);
  await other.goto(new URL("/val", page.url()).href);
  await expectStage(other, "building");
  expect(await stagesOf(other)).not.toContain("card");
  await expect(studioOf(other).getByTestId("setup-pill")).toContainText("2/3", {
    timeout: 30_000,
  });
  await other.close();

  await mock.aiRelease("list");
  await expect(studio.getByText(ANSWER)).toBeVisible({ timeout: 60_000 });
  await mock.proposalBuild(MOCK_PROPOSAL, { pending: false, built: true });
  await expectStage(page, "ready");
  await expect.poll(firstVersion, { timeout: 30_000 }).toBe("ready");
  expect(
    (await mock.aiState()).prompts.filter((each) => !each.hidden),
  ).toHaveLength(1);

  // And once it is ready, from the list: an ordinary proposal, at once.
  await page.goto(new URL("/val", page.url()).href);
  await expectStage(page, "studio");
  await page.waitForTimeout(2_000);
  expect(await stagesOf(page)).toEqual(["studio"]);
});

test.describe("no setup mode", () => {
  /** Nothing of the setup but, with `?setup=`, the moment before it is known. */
  async function expectNeverInSetup(page: Page): Promise<void> {
    await expectStage(page, "studio");
    await page.waitForTimeout(2_000);
    const stages = await stagesOf(page);
    expect(
      stages.filter((stage) => stage !== "arriving"),
      stages.join(" → "),
    ).toEqual(["studio"]);
    expectForward(stages);
    await expect(
      studioOf(page).getByRole("button", { name: "Publish", exact: true }),
    ).not.toHaveAttribute("aria-disabled", "true");
    await expect(studioOf(page).getByText(/site is ready/i)).toHaveCount(0);
  }

  test("an ordinary proposal, and its chat", async ({ page }) => {
    // The project has a setup, of another proposal.
    await mock.setup(
      setup({ firstVersion: { status: "building", proposal: "another" } }),
    );
    await recordStages(page);
    await openHttpStudio(page, "/val?panel=ai");
    await expectStage(page, "studio");
    await mock.aiScript({ steps: [], response: "The heading reads Hello." });
    await send(page, "Change the heading to Hello");
    await expect(
      studioOf(page).getByText("The heading reads Hello."),
    ).toBeVisible({ timeout: 60_000 });
    expect(await stagesOf(page)).toEqual(["studio"]);
    await expectNeverInSetup(page);
    // Nothing of a setup went with the message, nor to content.
    expect((await mock.aiState()).prompts[0]).toMatchObject({ setup: null });
    expect(await firstVersion()).toBe("building");
  });

  test("a setup that is done, opened again by its link", async ({ page }) => {
    // The link val.build handed over, from history or a bookmark. Its card
    // never said it was closed.
    await mock.setup(
      setup({ firstVersion: { status: "ready", proposal: MOCK_PROPOSAL } }),
    );
    await recordStages(page);
    await openHttpStudio(page, "/val?setup=setup-1");
    await expectNeverInSetup(page);
  });

  test("a setup that is another proposal's", async ({ page }) => {
    await mock.setup(
      setup({ firstVersion: { status: "building", proposal: "another" } }),
    );
    await recordStages(page);
    await openHttpStudio(page, "/val?setup=setup-1");
    await expectNeverInSetup(page);
  });

  test("a setup that is another person's", async ({ page }) => {
    // Content answers `null` to anyone but the person who ran the setup, as
    // it does for a setup it does not have (valbuild/home `setup/thread.ts`).
    await recordStages(page);
    await openHttpStudio(page, "/val?setup=somebody-elses");
    await expectNeverInSetup(page);
    expect((await mock.aiState()).prompts).toHaveLength(0);
  });
});
