import { expect, test, type Page } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import {
  canvasFrames,
  mock,
  openCodeMode,
  sessionCookie,
  turn,
} from "./codeModeStudio";

/**
 * The tool × condition matrix's browser cells
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 4, marked B):
 * what only a real browser shows. Scripted turns, no model; the faults
 * enter at the edges -- the Studio's requests to its own `/api/val`
 * (`page.route`, answering as Val's relay would) and the customer's page in
 * the canvas, which reloads while a read is on its way to it.
 *
 * The rest of the matrix is jsdom and scenario tests:
 * `packages/ui/spa/proposals/codeToolFaults.test.ts`,
 * `packages/ui/spa/hooks/pageToolFaults.test.tsx`,
 * `packages/ui/spa/components/proposals/quickPreviewToolFaults.test.tsx`,
 * `scenarios/src/codeToolFaults.scenario.test.ts`.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

// The first test compiles the Studio and the page for this server.
test.setTimeout(240_000);

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.quickPreviews({ delayMs: 300 });
});

function failure(result: unknown): Record<string, unknown> {
  return Object(result);
}

/**
 * The canvas's page reloads the next time it is asked to read itself,
 * instead of answering: its bridge reads the page, and the answer never
 * leaves the document, which is replaced. As a page navigating or
 * hot-reloading at that moment does. The Studio's window is untouched: the
 * page shadows `postMessage` on its own view of it, once.
 */
async function reloadOnNextRead(page: Page): Promise<void> {
  const handle = await canvasFrames(page).first().elementHandle();
  const frame = await handle?.contentFrame();
  if (frame === null || frame === undefined) {
    throw new Error("the canvas has no page");
  }
  await frame.evaluate(() => {
    const studio = window.parent;
    const original = studio.postMessage;
    const restore = () =>
      Object.defineProperty(studio, "postMessage", {
        configurable: true,
        writable: true,
        value: original,
      });
    Object.defineProperty(studio, "postMessage", {
      configurable: true,
      writable: true,
      value: (message: unknown, targetOrigin: string) => {
        if (
          typeof message === "object" &&
          message !== null &&
          Reflect.get(message, "type") === "pageRead"
        ) {
          restore();
          location.reload();
          return;
        }
        Reflect.apply(original, studio, [message, targetOrigin]);
      },
    });
  });
}

test("B1 read_page while the page reloads: read again from the new page, and say so", async ({
  page,
}) => {
  await openCodeMode(page);
  await reloadOnNextRead(page);
  const [read] = await turn(page, "What is on the page?", [
    { name: "read_page" },
  ]);
  expect(read.isError, JSON.stringify(read.result)).toBe(false);
  expect(read.result).toMatchObject({ retried: { code: "page-reloaded" } });
});

test("B2 quick_preview when the staging moved under it: inputs-moved", async ({
  page,
}) => {
  await openCodeMode(page);
  await page.route("**/api/val/proposals-api/*/quick-preview", (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        message: "The staged files changed since this was asked for.",
        details: { code: "inputs-moved" },
      }),
    }),
  );
  const [, preview] = await turn(page, "Show it", [
    {
      name: "write_files",
      arguments: {
        files: {
          "src/components/sections/HeroSection.tsx": `export default function HeroSection() {\n  return <section><h1>Faults</h1></section>;\n}\n`,
        },
      },
    },
    { name: "quick_preview" },
  ]);
  expect(preview.isError).toBe(true);
  expect(failure(preview.result)).toMatchObject({
    code: "inputs-moved",
    retry: "now",
  });
});

test("B3 signed out mid-turn: a code tool says signed-out", async ({
  page,
}) => {
  await openCodeMode(page);
  // Val's relay answers 401 once the session has run out.
  await page.route("**/api/val/proposals-api/**", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ message: "Unauthorized" }),
    }),
  );
  const [write] = await turn(page, "Change the hero", [
    {
      name: "write_files",
      arguments: {
        files: {
          "src/components/sections/HeroSection.tsx": "export default 1;\n",
        },
      },
    },
  ]);
  expect(write.isError).toBe(true);
  expect(failure(write.result)).toMatchObject({
    code: "signed-out",
    retry: "ask-person",
  });
  // Its row in the chat ends as failed, not as done -- said quietly, on the
  // row, and not counted in the summary: the assistant handles it.
  const studio = page.locator("#val-shadow-root");
  await studio.getByRole("button", { name: /changing the code/i }).click();
  await expect(
    studio.locator('[data-status="error"]').getByText("Did not work"),
  ).toHaveCount(1);
  await expect(studio).not.toContainText("1 failed");
});
