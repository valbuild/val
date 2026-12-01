import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import type { MockAiToolCall } from "../http/httpMode";
import {
  CASES,
  type CodeModeCase,
  casesAt,
  knownToFailAt,
  siteOf,
} from "./codeModeCases";
import {
  arriveInCodeMode,
  logLines,
  mock,
  quickPreviewInFront,
  sessionCookie,
  turn,
  watchForReload,
} from "./codeModeStudio";

/**
 * The code-mode catalogue at the `browser` level
 * (`e2e/proposal/codeModeCases.ts`): each case's scripted turns sent in a
 * real Studio at a proposal's address, in code mode, run by the Studio as it
 * runs a model's tool calls (no model is called), and then what a person
 * sees follow.
 *
 * Held for each case:
 * - I1, the tools answer as the case says, and I2, the proposal stages what
 *   was written (`/proposals-api/:name/files`).
 * - The quick preview: made of the staged files and in front of the canvas,
 *   or refused, where the change does not bundle.
 * - I4, nothing went wrong on the page the change did not do: the page
 *   check's own `read_page_log`, with `levels: ["error"]`, run by the hidden
 *   page check the turn started (`mock.hiddenScript`) -- where the product
 *   lets the check read the page at all.
 * - I9, the checks bar ends where it should: the props it was given, read
 *   from the bar (`data-checks`, `checksBarSummary`), not its words.
 * - I5/K20, Build: built by Val Build, and the Studio not reloaded, from the
 *   turn to the end. A case whose code does not bundle is not built.
 *
 * What the browser cannot hold here: the mock's quick preview bundles
 * nothing, so the canvas shows the example app, not the case's site. The
 * change drawn is the jsdom level's (`quickPreviewCatalogue.test.tsx`) and
 * the platform's; its CSS is the build level's.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

// The first test compiles the Studio and the page for this server.
test.setTimeout(300_000);

/** What Val Build says of code that does not bundle, as the mock is told to. */
const BUNDLE_FAILURE =
  "Could not bundle the proposal: src/components/sections/HeroSection.tsx: Unterminated string literal";

for (const k of casesAt("browser")) {
  test.describe(`${k.id} ${k.title}`, () => {
    if (knownToFailAt(k, "browser")) test.fail();

    test.beforeEach(async () => {
      await mock.reset();
      await mock.proposal(MOCK_PROPOSAL);
      await mock.projectSource(siteOf(k));
      await mock.quickPreviews({
        delayMs: 300,
        ...(k.expect.preview.kind === "fails" ? { fail: BUNDLE_FAILURE } : {}),
      });
      await mock.serverBuilds({
        delayMs: 1_500,
        ...(k.expect.build === "fails" ? { fail: BUNDLE_FAILURE } : {}),
      });
    });

    test("the turn, its quick preview, the automatic Build, the page check of the built page, and the checks bar", async ({
      page,
    }) => {
      await arriveInCodeMode(page);
      const reloads = await watchForReload(page);
      const builds = k.expect.build === "no-reload";
      const pageChecked = builds;
      // The page check the turn starts reads the BUILT page's log and says
      // what it saw: a scripted check, so its verdict proves nothing; what
      // it read does. Not queued where the change does not build: the
      // product says so, without a model.
      if (pageChecked) {
        await mock.hiddenScript({
          steps: [
            {
              type: "tool",
              name: "read_page_log",
              arguments: { levels: ["error"] },
            },
            {
              type: "tool",
              name: "report",
              arguments: { status: "pass", summary: "The change is on it." },
            },
          ],
          response: "Checked.",
        });
      }

      // I1: each call answers as the case says.
      const errors = new Set(
        (k.expect.toolErrors ?? []).map(([t, i]) => `${t}:${i}`),
      );
      for (const [t, steps] of k.turns.entries()) {
        const calls = await turn(page, `${k.id}: ${k.title}`, steps);
        expect(calls.map((call, i) => answeredAs(call, `${t}:${i}`))).toEqual(
          calls.map((call, i) => ({
            call: `${t}:${i} ${call.name}`,
            isError: errors.has(`${t}:${i}`),
          })),
        );
      }

      // I2: what is staged is what was written.
      expect(await stagedFiles(page, Object.keys(k.expect.staged))).toEqual(
        k.expect.staged,
      );

      // The quick preview of the staged files: in front, or refused.
      if (k.expect.preview.kind === "fails") {
        await expect
          .poll(async () => (await mock.quickPreviewsMade()).length, {
            timeout: 10_000,
          })
          .toBe(0);
      } else {
        await expect
          .poll(async () => (await mock.quickPreviewsMade()).length, {
            timeout: 60_000,
            message: "no quick preview was made once the turn ended",
          })
          .toBeGreaterThan(0);
        await quickPreviewInFront(page);
      }

      // K20: code mode builds the change by itself once the turn has
      // ended: nobody presses Build. Made once, and the Studio not
      // reloaded for it.
      await expect
        .poll(async () => (await mock.serverBuildsMade()).length, {
          timeout: 60_000,
          message: "code mode did not build the change by itself",
        })
        .toBe(builds ? 1 : 0);

      // I4: what the page check read of the built page's log.
      if (pageChecked) {
        const read = await hiddenCall(page, "read_page_log");
        const lines = logLines(read);
        const expected = k.expect.pageErrors ?? [];
        expect({
          unexpected: lines.filter(
            (line) => !expected.some((text) => line.includes(text)),
          ),
        }).toEqual({ unexpected: [] });
      }

      // I9: the checks bar ends where it should.
      await expect
        .poll(() => checksBar(page), {
          timeout: 120_000,
          message: "the checks bar did not settle where the case says",
        })
        .toEqual(expectedBar(k));

      // A Build made by itself is quiet: the canvas changing is the sign.
      await expect(
        page.getByText("Built: the preview shows the change"),
      ).toHaveCount(0);
      await page.waitForTimeout(3_000);
      expect(await reloads()).toEqual([]);
    });
  });
}

/**
 * K18's shape: the assistant writes again while the quick preview of its
 * first change is still being made. Code mode builds only the newer change
 * (the first was never quiet), and the page check the first turn started
 * follows the staging (bug 11 in `docs/handoff/code-mode-rig-status.md`),
 * so it reads the page once the NEWER change's BUILD is in front, and the
 * checks bar ends on that. Headlessly:
 * `useCodeModeQuickPreview.counts.test.tsx` and `usePageCheckSession.test.tsx`.
 */
test.describe("K18 an edit while a quick preview is being made", () => {
  const [text, dark] = ["K5", "K1"].map((id) => {
    const found = CASES.find((k) => k.id === id);
    if (found === undefined) throw new Error(`no case ${id}`);
    return found;
  });

  test.beforeEach(async () => {
    await mock.reset();
    await mock.proposal(MOCK_PROPOSAL);
    await mock.projectSource(siteOf(text));
    await mock.quickPreviews({ delayMs: 4_000 });
    await mock.serverBuilds({ delayMs: 1_500 });
  });

  test("the Build, the page check and the canvas end on the newer change", async ({
    page,
  }) => {
    await arriveInCodeMode(page);
    const reloads = await watchForReload(page);
    // Two checks: the one the first turn starts, and the one the second
    // turn asks for, which runs after it (`pageCheckScheduler.ts`).
    for (const _ of [1, 2]) {
      await mock.hiddenScript({
        steps: [
          {
            type: "tool",
            name: "read_page_log",
            arguments: { levels: ["error"] },
          },
          {
            type: "tool",
            name: "report",
            arguments: { status: "pass", summary: "The change is on it." },
          },
        ],
        response: "Checked.",
      });
    }

    for (const call of await turn(page, "Change the title", text.turns[0])) {
      expect(answeredAs(call, "0")).toEqual({
        call: `0 ${call.name}`,
        isError: false,
      });
    }
    // Its quick preview is on its way (4 s) when the next change is written.
    for (const call of await turn(page, "And a dark hero", dark.turns[0])) {
      expect(answeredAs(call, "1")).toEqual({
        call: `1 ${call.name}`,
        isError: false,
      });
    }
    const inputs = await stagedInputs(page);

    // The newer change's quick preview is made, and in front.
    await expect
      .poll(
        async () => (await mock.quickPreviewsMade()).map((made) => made.inputs),
        { timeout: 60_000 },
      )
      .toContain(inputs);

    // One Build, of the newer change: the first was never quiet.
    await expect
      .poll(
        async () => (await mock.serverBuildsMade()).map((made) => made.inputs),
        { timeout: 60_000, message: "code mode did not build the change" },
      )
      .toEqual([inputs]);

    // Both checks read the built page -- the first did not wait out its
    // wait for a build of files no longer staged -- and the bar ends on
    // what the last one said.
    const reads = async () =>
      (await mock.aiState()).toolCalls.filter(
        (call) => call.hidden && call.name === "read_page_log",
      );
    await expect
      .poll(async () => (await reads()).length, {
        timeout: 90_000,
        message: "the page checks did not both read the page",
      })
      .toBe(2);
    expect((await reads()).flatMap(logLines)).toEqual([]);
    await expect
      .poll(() => checksBar(page), { timeout: 60_000 })
      .toEqual(
        expect.objectContaining({
          lint: "ok",
          page: "ok",
          pageRetry: expect.any(String),
        }),
      );
    expect(await reloads()).toEqual([]);
  });
});

/** A call's answer, as the case's I1 compares it. */
function answeredAs(call: MockAiToolCall, at: string) {
  return {
    call: `${at} ${call.name}`,
    isError: call.isError,
    ...(call.isError ? { result: call.result } : {}),
  };
}

/** The proposal's staged files: text, or `null` for one it deletes. */
async function stagedFiles(
  page: Page,
  paths: string[],
): Promise<Record<string, string | null>> {
  return page.evaluate(
    async ({ name, paths }) => {
      const res = await fetch(`/api/val/proposals-api/${name}/files`);
      const body: unknown = await res.json();
      const files: unknown = Reflect.get(Object(body), "files");
      return Object.fromEntries(
        paths.map((path) => {
          const text: unknown = Reflect.get(Object(files), path);
          return [path, typeof text === "string" ? text : null];
        }),
      );
    },
    { name: MOCK_PROPOSAL, paths },
  );
}

/** What the proposal stages now: the inputs a quick preview is of. */
async function stagedInputs(page: Page): Promise<string> {
  const inputs = await page.evaluate(async (name) => {
    const res = await fetch(`/api/val/proposals-api/${name}/files`);
    const body: unknown = await res.json();
    const got: unknown = Reflect.get(
      Object(Reflect.get(Object(body), "staged")),
      "inputs",
    );
    return typeof got === "string" ? got : null;
  }, MOCK_PROPOSAL);
  if (inputs === null) throw new Error("nothing is staged");
  return inputs;
}

/** The hidden page check's call of a tool, once it has answered. */
async function hiddenCall(page: Page, name: string): Promise<MockAiToolCall> {
  let found: MockAiToolCall | undefined;
  await expect
    .poll(
      async () => {
        found = (await mock.aiState()).toolCalls.find(
          (call) => call.hidden && call.name === name,
        );
        return found !== undefined;
      },
      { timeout: 150_000, message: `the page check never called ${name}` },
    )
    .toBe(true);
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
}

/** The props the checks bar was given, as it writes them (`data-checks`). */
async function checksBar(page: Page): Promise<unknown> {
  const bar = page
    .locator("#val-shadow-root")
    .locator('[aria-label="Checks of the change"]');
  if ((await bar.count()) === 0) return null;
  const json = await bar.first().getAttribute("data-checks");
  return json === null ? null : JSON.parse(json);
}

/** Where the checks bar should settle after the case's turns and its Build. */
function expectedBar(k: CodeModeCase) {
  const lint = k.expect.lint ?? "ok";
  const fails = k.expect.build === "fails";
  return expect.objectContaining({
    lint: lint === "ok" ? "ok" : { problems: lint.problems },
    // The scripted check passes where it reads the built page; a change
    // that does not build is a finding, said without a model.
    page: fails ? { problems: 1 } : "ok",
    pageRetry: expect.any(String),
  });
}
