import { initVal } from "@valbuild/core";
import type { World } from "./world/createWorld";
import { buildLands, ok, openCodeModeProposal } from "./world/codeMode";
import { resetCodeMode } from "../../packages/ui/spa/proposals/codeMode";
import { resetStagedCode } from "../../packages/ui/spa/proposals/stagedCode";
import {
  backgroundLintOf,
  resetBackgroundLint,
} from "../../packages/ui/spa/proposals/backgroundLint";
import {
  pageCheckOf,
  resetPageCheck,
} from "../../packages/ui/spa/proposals/pageCheck";
import {
  checksFollowUpState,
  resetChecksFollowUp,
} from "../../packages/ui/spa/proposals/checksFollowUp";
import {
  resetProposalTypecheck,
  proposalTypecheckState,
} from "../../packages/ui/spa/proposals/useProposalTypecheck";
import {
  checksBarProps,
  type CheckStatus,
  type ChecksBarViewProps,
} from "../../packages/ui/spa/proposals/checksBarProps";
import {
  quickPreviewCannotShow,
  type QuickPreviewCannotShow,
} from "../../packages/ui/spa/proposals/pageCheck";
import {
  CASES,
  type CaseLevel,
  type CodeModeCase,
  casesAt,
  knownToFailAt,
  siteOf,
} from "../../e2e/proposal/codeModeCases";

// See `smoke.scenario.test.ts` and the README for these two.
jest.mock(
  "@tanstack/react-start/server",
  () => jest.requireActual("./world/tanstackStart"),
  { virtual: true },
);
jest.mock("../../packages/ui/spa/validation/schemaValidationBridge", () =>
  jest.requireActual("./world/noWorkerBridge"),
);

/**
 * The code-mode catalogue at the `headless` level
 * (`e2e/proposal/codeModeCases.ts`): each case's scripted turns run by the
 * assistant's tools as `useAI` runs them, against Val's real server at a
 * proposal's address, and then a Build lands.
 *
 * Held for every case:
 * - I1, the tools answer truthfully: every call succeeds, unless the case
 *   says which should not.
 * - I2, what is staged is what was written: `read_file` reads back each
 *   staged file, as the proposal's, and a deleted one is gone.
 * - Lint and typecheck report what the case says, where it says.
 * - I5/I6, a Build lands and the Studio does not reload for it.
 *
 * And for EVERY case, the page check's own judgment (the `judgment` level):
 * whether a quick preview can show the change at all, as
 * `usePageCheckSession` asks it -- decided by the product, never the model.
 *
 * What the page is handed for the change -- its code and its CSS -- is the
 * `build` level's (`packages/cli/src/publish/codeModeCatalogue.test.ts`):
 * nothing here bundles.
 */

const { s, c, config } = initVal({});
const HOME = "/content/home.val.ts";
const home = c.define(HOME, s.object({ title: s.string() }), {
  title: "Dette er så gøy",
});
const homeText = `import { c, s } from "../val.config";

export default c.define(
  "${HOME}",
  s.object({ title: s.string() }),
  { title: "Dette er så gøy" },
);
`;

let world: World | null = null;
afterEach(async () => {
  await world?.dispose();
  world = null;
  resetCodeMode();
  resetStagedCode();
  resetBackgroundLint();
  resetPageCheck();
  resetChecksFollowUp();
  resetProposalTypecheck();
});

describe.each(casesAt("headless"))("$id $title", (k) => {
  const run = knownToFailAt(k, "headless") ? test.failing : test;

  run("the tools stage the change, and a Build of it lands", async () => {
    const opened = await openCodeModeProposal({
      config,
      modules: [home],
      moduleText: { [HOME]: homeText },
      code: siteOf(k),
    });
    world = opened.world;
    const { editor, assistant } = opened;

    // I1: each call answers, as the case says it should.
    const errors = new Set(
      (k.expect.toolErrors ?? []).map(([turn, call]) => `${turn}:${call}`),
    );
    for (const [t, turn] of k.turns.entries()) {
      for (const [i, step] of turn.entries()) {
        const answer = await assistant.run(step.name, step.arguments);
        expect({
          call: `${t}:${i} ${step.name}`,
          isError: answer.isError,
          ...(answer.isError && !errors.has(`${t}:${i}`)
            ? { result: answer.result }
            : {}),
        }).toEqual({
          call: `${t}:${i} ${step.name}`,
          isError: errors.has(`${t}:${i}`),
        });
      }
      await world.settle();
    }

    // I2: what is staged is what was written.
    for (const [path, text] of Object.entries(k.expect.staged)) {
      const read = await assistant.run("read_file", { path });
      if (text === null) {
        expect({ path, isError: read.isError }).toEqual({
          path,
          isError: true,
        });
      } else {
        const answer = ok(read);
        expect({ path, text: answer.text, staged: answer.staged }).toEqual({
          path,
          text,
          staged: true,
        });
      }
    }

    if (k.expect.lint !== undefined) {
      const lint = await assistant.run("lint", {});
      const problems = problemsOf(lint.result);
      expect({ lint: problems === 0 ? "ok" : { problems } }).toEqual({
        lint: k.expect.lint,
      });
    }

    // I9: the checks bar ends where the case says, as the Studio builds
    // its props from the checks' own stores. The background lint the write
    // starts, and the page check's start: whether the change is on the
    // page, decided by the product. What a started check then says is the
    // model's, so not asserted; the typecheck is not run here (see
    // `packages/shared/src/typecheck/codeModeCatalogue.test.ts`).
    await assistant.lintInBackground();
    const began = await assistant.pageCheck(
      k.expect.preview.kind === "fails"
        ? { status: "failed", message: "The change does not bundle." }
        : {
            status: "shown",
            // What the quick preview's builder says only the server runs:
            // the bundler is the edge here, and the `build` level holds the
            // real one to the same list.
            ...(k.expect.serverOnly !== undefined
              ? { serverOnly: k.expect.serverOnly }
              : {}),
          },
    );
    const bar = checksBarProps(
      {
        typecheck: proposalTypecheckState(),
        lint: backgroundLintOf(opened.proposal.name),
        page: pageCheckOf(opened.proposal.name),
        followUp: checksFollowUpState(),
      },
      opened.proposal.name,
      "yes",
      { onFixIt: noop, retryPageCheck: noop, retryChecks: noop },
    );
    expect({ began, ...barData(bar) }).toEqual(expectedBar(k));

    // I5/I6: a Build lands, and the Studio does not reload for it.
    if (k.expect.build === "no-reload") {
      await buildLands(world);
      await world.observe();
      expect(editor.reloads()).toBe(0);
      expect(editor.errors()).toEqual([]);
      world.expectInvariants();
    }
  });
});

describe.each(CASES)("$id $title", (k) => {
  const run = knownToFailAt(k, "judgment") ? test.failing : test;

  run("the page check judges whether a quick preview can show it", () => {
    // With what the builder says only the server runs (the `build` level's).
    const judged = quickPreviewCannotShow(
      k.expect.staged,
      siteOf(k),
      k.expect.serverOnly,
    );
    expect({ blocked: blockedWhy(judged) }).toEqual({
      blocked: expectedBlock(k.expect.preview),
    });
  });
});

/**
 * K20, Build after any of the changes: every case says what its Build comes
 * to, and that is checked somewhere. A Build that should land without a
 * reload is checked here (`headless`) and in the browser; one that should
 * fail, and every case's, by the real builder (`build`,
 * `packages/cli/src/publish/codeModeCatalogue.test.ts`). A case at none of
 * those has a Build nobody checks.
 */
test("K20: every case's Build is checked at a level that builds it", () => {
  const unchecked = CASES.filter((k) => {
    const builtBy: CaseLevel[] =
      k.expect.build === "fails" ? ["build"] : ["headless", "browser", "build"];
    return !builtBy.some((level) => k.levels.includes(level));
  }).map((k) => k.id);
  expect({ unchecked }).toEqual({ unchecked: [] });
});

/** What the page check said a quick preview cannot show, in the catalogue's words. */
function blockedWhy(judged: QuickPreviewCannotShow | null): string | null {
  return judged?.kind ?? null;
}

function expectedBlock(preview: CodeModeCase["expect"]["preview"]) {
  return preview.kind === "blocked" ? preview.why : null;
}

/** How many problems a `lint` answer reports. */
function problemsOf(result: unknown): number {
  const problems: unknown = Reflect.get(Object(result), "problems");
  if (Array.isArray(problems)) return problems.length;
  const count: unknown = Reflect.get(Object(result), "count");
  if (typeof count === "number") return count;
  throw new Error(`a lint answer with no problems: ${JSON.stringify(result)}`);
}

function noop() {}

/** What the checks bar shows, without its buttons' functions. */
function barData(bar: ChecksBarViewProps) {
  return {
    lint: bar.lint,
    page: bar.page.status === "failed" ? notShownChip(bar.page) : bar.page,
    pageRetry: bar.pageRetry.status,
  };
}

/** A page chip that says the change was not on the page: only how it starts. */
function notShownChip(page: Extract<CheckStatus, { status: "failed" }>) {
  return {
    status: page.status,
    message: page.message.startsWith("The page was not checked: ")
      ? "The page was not checked: …"
      : page.message,
  };
}

/** The bar a case should end with (I9). */
function expectedBar(k: CodeModeCase) {
  const lint = k.expect.lint ?? "ok";
  const shown = k.expect.preview.kind === "shown";
  return {
    began: shown ? "started" : "reported",
    lint:
      lint === "ok"
        ? { status: "ok" }
        : { status: "problems", count: lint.problems },
    // Started: the model reads the page. Not shown: the product says so.
    page: shown
      ? { status: "running" }
      : { status: "failed", message: "The page was not checked: …" },
    pageRetry: shown ? "available" : "not-shown",
  };
}
