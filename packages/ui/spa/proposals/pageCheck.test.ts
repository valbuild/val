import type { PageSnapshot } from "@valbuild/shared/internal";
import {
  askPageCheck,
  quickPreviewCannotShow,
  checksLine,
  MESSAGE_VERIFIER_TOOL,
  noteForMain,
  PAGE_CHECK_TOOLS,
  pageCheckPrompt,
  pageCheckReported,
  pickPageCheckModel,
  resetPageCheck,
  runPageCheckTool,
  VERIFY_TOOL,
  type PageCheckAsk,
  type PageCheckReport,
  type PageCheckToolDeps,
} from "./pageCheck";
import { resetBackgroundLint } from "./backgroundLint";
import { takeToolNotices } from "./toolNotices";
import { resetProposalTypecheck } from "./useProposalTypecheck";
import type { PageCheckAsked } from "./pageCheckScheduler";

jest.mock("../components/ValProvider", () => ({
  useCurrentProposal: () => null,
}));

const NAME = "0123456789abcdef0123";
const INPUTS = "a".repeat(64);
const HERO = "export const Hero = () => <h1>Spring sale</h1>;";

/** The page check's tools, over a proposal with one file and a page that answers `page`. */
const deps = (
  over: Partial<PageCheckToolDeps> = {},
): PageCheckToolDeps & {
  reports: PageCheckReport[];
  notes: string[];
  staged: unknown[];
} => {
  const reports: PageCheckReport[] = [];
  const notes: string[] = [];
  const staged: unknown[] = [];
  return {
    reports,
    notes,
    staged,
    readPage: null,
    readPageLog: null,
    project: {
      proposal: { name: NAME },
      siteSource: async () => ({}),
      client: {
        files: async () => ({
          files: { "src/Hero.tsx": HERO },
          staged: {
            files: ["src/Hero.tsx"],
            inputs: INPUTS,
            buildRequired: false,
          },
        }),
      },
    },
    onReport: (report) => reports.push(report),
    onMessage: (text) => notes.push(text),
    ...over,
  };
};

describe("the page check's tools", () => {
  beforeEach(() => {
    resetPageCheck();
    resetBackgroundLint();
    resetProposalTypecheck();
  });

  test("it is given tools that read and report, and none that change anything or click", () => {
    expect(PAGE_CHECK_TOOLS.map((tool) => tool.name)).toEqual([
      "read_page",
      "read_page_log",
      "list_files",
      "read_file",
      "search_code",
      "report",
      "message_main",
    ]);
  });

  test("reads the proposal's code as the assistant does", async () => {
    const answer = await runPageCheckTool(
      "read_file",
      { path: "src/Hero.tsx" },
      deps(),
    );
    expect(answer.isError).toBe(false);
    expect(JSON.stringify(answer.result)).toContain("Spring sale");
  });

  test("a tool it was not given is refused before it runs, and nothing is staged", async () => {
    for (const name of ["write_files", "edit_file", "interact_page", "lint"]) {
      const d = deps();
      const answer = await runPageCheckTool(
        name,
        { files: { "src/Hero.tsx": "" } },
        d,
      );
      expect(answer.isError).toBe(true);
      expect(answer.result).toMatchObject({
        success: false,
        error: expect.stringContaining("is not one of your tools"),
      });
    }
  });

  test("reads the page in the preview, and says so when none is open", async () => {
    const snapshot: PageSnapshot = {
      url: "https://spring.example.com/",
      title: "Spring",
      viewport: { width: 1280, height: 800, scrollY: 0, pageHeight: 800 },
      outline: [],
    };
    const open = await runPageCheckTool(
      "read_page",
      {},
      deps({ readPage: async () => snapshot }),
    );
    expect(open).toMatchObject({
      isError: false,
      result: { success: true, title: "Spring" },
    });
    const closed = await runPageCheckTool("read_page", {}, deps());
    expect(closed.isError).toBe(true);
  });

  test("its report is kept, and reaches the assistant once, while the files are as checked", async () => {
    const d = deps();
    const answer = await runPageCheckTool(
      "report",
      {
        status: "fail",
        summary: "The heading is there, in the wrong colour.",
        findings: [
          {
            message: "h1 is black; the change made it the brand colour.",
            where: "main h1",
          },
        ],
      },
      d,
    );
    expect(answer).toEqual({ result: { success: true }, isError: false });
    expect(d.reports).toHaveLength(1);
    const report = d.reports[0];
    if (report === undefined) throw new Error("no report");
    pageCheckReported(NAME, INPUTS, report);

    const notices = await takeToolNotices(NAME, async () => INPUTS);
    expect(notices).toEqual({
      page_check: {
        status: "fail",
        summary: "The heading is there, in the wrong colour.",
        findings: [
          {
            message: "h1 is black; the change made it the brand colour.",
            where: "main h1",
          },
        ],
        next: "The page check found these on the page. Fix the ones that are still there.",
      },
    });
    expect(await takeToolNotices(NAME, async () => INPUTS)).toEqual({});
  });

  test("a report about files changed since is dropped, never handed over", async () => {
    pageCheckReported(NAME, INPUTS, {
      status: "fail",
      summary: "The old heading.",
      findings: [],
    });
    expect(await takeToolNotices(NAME, async () => "b".repeat(64))).toEqual({});
    expect(await takeToolNotices(NAME, async () => INPUTS)).toEqual({});
  });

  test("a note sent while one is being handed over goes with the next answer", async () => {
    noteForMain(NAME, "first");
    let answer: (inputs: string | null) => void = () => {};
    // A finding tied to the files, so the take waits on what is staged.
    pageCheckReported(NAME, INPUTS, {
      status: "pass",
      summary: "Fine.",
      findings: [],
    });
    const taking = takeToolNotices(
      NAME,
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await Promise.resolve();
    noteForMain(NAME, "second");
    answer(INPUTS);
    expect(await taking).toMatchObject({ page_check_messages: ["first"] });
    expect(
      await takeToolNotices(NAME, () => new Promise(() => {}), { waitMs: 5 }),
    ).toEqual({ page_check_messages: ["second"] });
  });

  test("a report that is not one is refused, and it is told how to send one", async () => {
    const d = deps();
    const answer = await runPageCheckTool("report", { status: "fine" }, d);
    expect(answer.isError).toBe(true);
    expect(d.reports).toEqual([]);
  });

  test("a note for the assistant goes with its next tool answer, whatever is staged", async () => {
    const d = deps();
    await runPageCheckTool(
      "message_main",
      { text: "The page is blank." },
      { ...d, onMessage: (text) => noteForMain(NAME, text) },
    );
    expect(
      await takeToolNotices(NAME, () => new Promise(() => {}), { waitMs: 5 }),
    ).toEqual({ page_check_messages: ["The page is blank."] });
  });
});

describe("the assistant's verify and message_verifier", () => {
  const ask = (
    over: Partial<PageCheckAsk> = {},
  ): PageCheckAsk & { asked: (string | null)[] } => {
    const asked: (string | null)[] = [];
    return {
      asked,
      canCheck: () => true,
      verify: (focus): PageCheckAsked => {
        asked.push(focus);
        return { status: "started" };
      },
      message: () => ({ status: "sent" }),
      ...over,
    };
  };

  test("verify starts a check with what changed and what to look at, and answers at once", () => {
    const check = ask();
    const answer = askPageCheck(check, VERIFY_TOOL.name, {
      what_changed: "The hero's heading is the brand colour.",
      what_to_check: "h1 on /",
    });
    expect(check.asked).toEqual([
      "Changed: The hero's heading is the brand colour.\nLook at: h1 on /",
    ]);
    expect(answer).toMatchObject({
      result: { success: true, status: "started" },
    });
    expect(answer.isError).toBeUndefined();
  });

  test("with no preview open, nothing is started and the assistant is told how to check instead", () => {
    const check = ask({ canCheck: () => false });
    const answer = askPageCheck(check, VERIFY_TOOL.name, {
      what_changed: "x",
    });
    expect(check.asked).toEqual([]);
    expect(answer).toMatchObject({
      isError: true,
      result: { error: expect.stringContaining("read_page") },
    });
  });

  test("past the limit, it says when it runs again", () => {
    const answer = askPageCheck(
      ask({ verify: () => ({ status: "limited" }) }),
      VERIFY_TOOL.name,
      {},
    );
    expect(answer).toMatchObject({
      isError: true,
      result: {
        status: "limited",
        error: expect.stringContaining("after their next one"),
      },
    });
  });

  test("a note reaches a running check, and an empty one is refused", () => {
    expect(
      askPageCheck(ask(), MESSAGE_VERIFIER_TOOL.name, { text: "Ignore /old" }),
    ).toMatchObject({ result: { status: "sent" } });
    expect(
      askPageCheck(ask(), MESSAGE_VERIFIER_TOOL.name, { text: "  " }),
    ).toMatchObject({ isError: true });
  });
});

describe("what the page check is told", () => {
  test("why it runs, what to look at, the files, and what the typecheck and lint found", () => {
    expect(
      pageCheckPrompt(
        { reason: "turn-ended", focus: null },
        {
          stagedFiles: ["src/Hero.tsx"],
          typecheck: checksLine(
            { status: "done", count: 2, current: true },
            "type errors",
          ),
          lint: checksLine({ status: "running" }, "problems"),
        },
      ),
    ).toBe(
      [
        "The other assistant finished a turn that changed code.",
        "It did not say what to look at: find what the changed files render, and check that on the page.",
        "Files the proposal changes: src/Hero.tsx.",
        "Typecheck: 2 type errors.",
        "Lint: running.",
      ].join("\n"),
    );
  });

  test("a typecheck of files from before the last change says so", () => {
    expect(
      checksLine({ status: "done", count: 0, current: false }, "type errors"),
    ).toBe("no type errors, in the files as they were before the last change.");
  });
});

describe("the page check's model", () => {
  const info = (provider: "anthropic" | "openai", model: string) => ({
    ref: { provider, model },
    label: model,
  });

  test("the smallest on the chat's provider, which is known to answer", () => {
    expect(
      pickPageCheckModel(
        [
          info("openai", "gpt-5.1-mini"),
          info("anthropic", "claude-opus-5-5"),
          info("anthropic", "claude-haiku-5-5"),
        ],
        { provider: "anthropic", model: "claude-opus-5-5" },
      ),
    ).toEqual({ provider: "anthropic", model: "claude-haiku-5-5" });
  });

  test("another provider's small one, and else the chat's own", () => {
    const chat = { provider: "anthropic" as const, model: "claude-opus-5-5" };
    expect(pickPageCheckModel([info("openai", "gpt-5.1-mini")], chat)).toEqual({
      provider: "openai",
      model: "gpt-5.1-mini",
    });
    expect(
      pickPageCheckModel([info("anthropic", "claude-opus-5-5")], chat),
    ).toBe(chat);
  });
});

/**
 * G2 in `docs/handoff/code-mode-test-rig-plan.md`: what a quick preview
 * cannot show, decided from the staged files alone. It runs the change's
 * code for the browser in the last build, whose server still answers.
 */
describe("what a quick preview cannot show", () => {
  const site = {
    "package.json": `{ "dependencies": { "react": "^19.2.8" }, "devDependencies": { "typescript": "^6.0.0" } }`,
    "src/routes/index.tsx": "x",
    "src/routes/about.tsx": "x",
    "src/components/Hero.tsx": "x",
  };

  test("a component's change is shown", () => {
    expect(
      quickPreviewCannotShow({ "src/components/Hero.tsx": "y" }, site),
    ).toBeNull();
  });

  test("a route it adds is not: the server answers it with a 404", () => {
    expect(
      quickPreviewCannotShow({ "src/routes/pricing.tsx": "y" }, site),
    ).toEqual({ kind: "new-route", paths: ["src/routes/pricing.tsx"] });
  });

  test("nor one it removes: the server still serves it", () => {
    expect(
      quickPreviewCannotShow({ "src/routes/about.tsx": null }, site),
    ).toEqual({ kind: "removed-route", paths: ["src/routes/about.tsx"] });
  });

  test("what the builder says only the server runs is not: the last build's server answers", () => {
    expect(
      quickPreviewCannotShow({ "src/components/Hero.tsx": "y" }, site, [
        "src/components/Hero.tsx",
      ]),
    ).toEqual({ kind: "server-code", paths: ["src/components/Hero.tsx"] });
  });

  test("a builder that lists nothing, or says nothing, changes nothing", () => {
    expect(
      quickPreviewCannotShow({ "src/components/Hero.tsx": "y" }, site, []),
    ).toBeNull();
  });

  test("a route it adds is the reason it says first", () => {
    expect(
      quickPreviewCannotShow({ "src/routes/pricing.tsx": "y" }, site, [
        "src/routes/pricing.tsx",
      ]),
    ).toEqual({ kind: "new-route", paths: ["src/routes/pricing.tsx"] });
  });

  test("a route's own content module is content, not a route", () => {
    expect(
      quickPreviewCannotShow({ "src/routes/pricing.val.ts": "y" }, site),
    ).toBeNull();
  });

  test("a dependency it adds or moves is not: no layer the page can load has it", () => {
    expect(
      quickPreviewCannotShow(
        {
          "package.json": `{ "dependencies": { "react": "^19.2.8", "date-fns": "^4.1.0" }, "devDependencies": { "typescript": "^6.0.0" } }`,
        },
        site,
      ),
    ).toEqual({ kind: "dependency", paths: ["date-fns"] });
  });

  test("package.json written again with the same dependencies is shown", () => {
    expect(
      quickPreviewCannotShow(
        {
          "package.json": `{ "name": "renamed", "dependencies": { "react": "^19.2.8" }, "devDependencies": { "typescript": "^6.0.0" } }`,
        },
        site,
      ),
    ).toBeNull();
  });

  test("a Next.js page it adds is a new route too", () => {
    expect(
      quickPreviewCannotShow({ "src/app/pricing/page.tsx": "y" }, site),
    ).toEqual({ kind: "new-route", paths: ["src/app/pricing/page.tsx"] });
  });

  const withContent = {
    ...site,
    "val.modules.ts": "modules",
    "src/content/hero.val.ts": "hero",
  };

  test("a content module it changes is not: the server reads the module as built", () => {
    expect(
      quickPreviewCannotShow(
        { "src/content/hero.val.ts": "hero, with an eyebrow" },
        withContent,
      ),
    ).toEqual({ kind: "schema", paths: ["src/content/hero.val.ts"] });
  });

  test("nor one it deletes", () => {
    expect(
      quickPreviewCannotShow({ "src/content/hero.val.ts": null }, withContent),
    ).toEqual({ kind: "schema", paths: ["src/content/hero.val.ts"] });
  });

  test("nor a change to val.modules.ts: the server has the modules it was built with", () => {
    expect(
      quickPreviewCannotShow(
        {
          "val.modules.ts": "modules, and the footer",
          "src/content/footer.val.ts": "footer",
        },
        withContent,
      ),
    ).toEqual({ kind: "module", paths: ["val.modules.ts"] });
  });

  test("a content module written again unchanged is shown", () => {
    expect(
      quickPreviewCannotShow(
        { "src/content/hero.val.ts": "hero" },
        withContent,
      ),
    ).toBeNull();
  });

  test("a new content module nothing registers is shown: nothing reads it", () => {
    expect(
      quickPreviewCannotShow(
        { "src/content/extra.val.ts": "extra" },
        withContent,
      ),
    ).toBeNull();
  });
});
