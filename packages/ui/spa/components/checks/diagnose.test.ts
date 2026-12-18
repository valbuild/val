import type { PlatformSuiteJson } from "@valbuild/shared/internal";
import {
  DIAGNOSE_TOOLS,
  DiagnosisVerdict,
  diagnosisPrompt,
  gatherDiagnosisContext,
  RUN_CHECK_LIMIT,
  runDiagnoseTool,
  type DiagnoseToolDeps,
  type DiagnosisReport as Report,
} from "./diagnose";
import { runChecksOnPlatform, type PlatformRunClient } from "./platformRun";
import { platformResult, platformSuite } from "./platformChecksFixtures";
import type { ProjectReadDeps } from "../../proposals/proposalCode";

const SITE: Record<string, string> = {
  "src/components/Header.tsx":
    "export function Header() {\n  const [open, setOpen] = useState(false);\n  return <button onClick={() => setOpen(!open)}>Menu</button>;\n}\n",
  "src/routes/_site.index.check.ts":
    'check("front page", async ({ page }) => {\n  await page.goto("/");\n});\n',
};
const PROPOSAL: Record<string, string | null> = {
  "src/components/Header.tsx":
    "export function Header() {\n  const [open, setOpen] = useState(false);\n  return <button onClick={() => setOpen(open)}>Menu</button>;\n}\n",
};

/** The project, as Val's server answers it: the edge the tools read through. */
function project(name: string | null): ProjectReadDeps {
  return {
    proposal: name === null ? null : { name },
    siteSource: async () => SITE,
    client: {
      files: async () => ({
        files: PROPOSAL,
        staged: {
          inputs: "inputs-1",
          files: Object.keys(PROPOSAL),
          buildRequired: false,
        },
      }),
    },
  };
}

const failing = platformResult({
  name: "front page",
  file: "src/routes/_site.index.check.ts",
  status: "failed",
  attempts: 2,
  failure: {
    kind: "assertion",
    message: 'The "Menu" button did not open the menu.',
    details: "expect(locator).toBeVisible() failed",
  },
  console: ["TypeError: x is undefined"],
  failedRequests: ["GET /api/member 503"],
  screenshot: "checks/screenshots/run-front page",
});

function deps(over: Partial<DiagnoseToolDeps> = {}): DiagnoseToolDeps & {
  reports: Report[];
} {
  const reports: Report[] = [];
  return {
    where: { kind: "proposal", name: "p1" },
    checkName: "front page",
    project: project("p1"),
    screenshot: async () => "img-key-1",
    runCheck: async () => ({ status: "answered", suite: platformSuite }),
    onReport: (report) => reports.push(report),
    reports,
    ...over,
  };
}

describe("the diagnosis is told", () => {
  test("the failing step and its error, the console, the failed requests, the check's code, what the proposal changes and whether it passes on the site", async () => {
    const context = await gatherDiagnosisContext({
      where: { kind: "proposal", name: "p1" },
      result: failing,
      onSite: platformResult({ name: "front page" }),
      again: false,
      project: project("p1"),
    });
    const prompt = diagnosisPrompt(context);
    expect(prompt).toContain('The "Menu" button did not open the menu.');
    expect(prompt).toContain("expect(locator).toBeVisible() failed");
    expect(prompt).toContain("TypeError: x is undefined");
    expect(prompt).toContain("GET /api/member 503");
    expect(prompt).toContain('check("front page"');
    expect(prompt).toContain("src/components/Header.tsx (modified)");
    expect(prompt).toContain("On the site: passes");
    expect(prompt).toContain("view_screenshot");
    expect(prompt).toContain("after 2 attempts");
  });

  test("a second diagnosis of the same check says the fix did not make it pass", async () => {
    const context = await gatherDiagnosisContext({
      where: { kind: "proposal", name: "p1" },
      result: failing,
      onSite: null,
      again: true,
      project: project("p1"),
    });
    expect(diagnosisPrompt(context)).toContain("still red after the fix");
  });

  test("on the live site there is no proposal to compare with", async () => {
    const context = await gatherDiagnosisContext({
      where: { kind: "site" },
      result: failing,
      onSite: undefined,
      again: false,
      project: project(null),
    });
    expect(context.changes).toBeNull();
    expect(diagnosisPrompt(context)).toContain("live site");
  });
});

describe("report_diagnosis", () => {
  const report = (args: unknown) =>
    runDiagnoseTool("report_diagnosis", args, deps(), { count: 0 });

  test("takes exactly one of the four verdicts", async () => {
    expect(
      (
        await report({
          verdict: "broken",
          summary: "x",
          fix: null,
          forDeveloper: "y",
        })
      ).isError,
    ).toBe(true);
    for (const verdict of DiagnosisVerdict.options) {
      const d = deps();
      const answer = await runDiagnoseTool(
        "report_diagnosis",
        {
          verdict,
          summary: "What broke.",
          fix: null,
          forDeveloper: "Header.tsx line 3",
        },
        d,
        { count: 0 },
      );
      expect(answer.isError).toBe(false);
      expect(d.reports[0].verdict).toBe(verdict);
    }
  });

  test("a fix is one line and says whether it changes the check", async () => {
    const d = deps();
    await runDiagnoseTool(
      "report_diagnosis",
      {
        verdict: "change-broke-it",
        summary: "Header.tsx sets the menu to the state it is in.",
        fix: { changes: "site", line: "the button toggles the menu again" },
      },
      d,
      { count: 0 },
    );
    expect(d.reports[0].fix).toEqual({
      changes: "site",
      line: "the button toggles the menu again",
    });
  });

  test("without a fix it must say what a developer should look at", async () => {
    const answer = await report({
      verdict: "change-broke-it",
      summary: "x",
      fix: null,
    });
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer.result)).toContain("developer");
  });

  test("nothing the site does not control has a fix", async () => {
    const answer = await report({
      verdict: "not-the-site",
      summary: "The backend answered 503 here and on the site.",
      fix: { changes: "site", line: "retry the request" },
    });
    expect(answer.isError).toBe(true);
  });

  test("a check out of date is fixed in the check", async () => {
    const answer = await report({
      verdict: "check-out-of-date",
      summary: "The button was renamed on purpose.",
      fix: { changes: "site", line: "rename it back" },
    });
    expect(answer.isError).toBe(true);
  });
});

describe("the diagnosis's tools", () => {
  test("only read, run the check, and report: nothing that writes", () => {
    const names = DIAGNOSE_TOOLS.map((tool) => tool.name);
    expect(names).not.toContain("write_files");
    expect(names).not.toContain("edit_file");
    expect(names).not.toContain("create_patch");
    expect(names).toEqual(
      expect.arrayContaining(["run_check", "report_diagnosis", "read_change"]),
    );
  });

  test("a tool it was not given is refused", async () => {
    const answer = await runDiagnoseTool("write_files", {}, deps(), {
      count: 0,
    });
    expect(answer.isError).toBe(true);
  });

  test("read_change shows the proposal's change to a file, line by line", async () => {
    const answer = await runDiagnoseTool(
      "read_change",
      { file: "src/components/Header.tsx" },
      deps(),
      { count: 0 },
    );
    expect(answer.isError).toBe(false);
    const diff = (answer.result as { diff: string }).diff;
    expect(diff).toContain(
      "-  return <button onClick={() => setOpen(!open)}>Menu</button>;",
    );
    expect(diff).toContain(
      "+  return <button onClick={() => setOpen(open)}>Menu</button>;",
    );
  });

  test("view_screenshot shows the screenshot with its answer", async () => {
    const answer = await runDiagnoseTool("view_screenshot", {}, deps(), {
      count: 0,
    });
    expect(answer.images).toEqual(["img-key-1"]);
  });

  test("run_check runs the check again through the Checks view's own run, at most twice", async () => {
    const calls: { names: string[] | null; again: boolean }[] = [];
    const rerun: PlatformSuiteJson = {
      ...platformSuite,
      results: [failing],
    };
    // The edge: this app's Val server.
    const client: PlatformRunClient = {
      start: async (input) => {
        calls.push(input);
        return { ok: true, suite: rerun };
      },
      read: async () => rerun,
    };
    const d = deps({
      runCheck: () =>
        runChecksOnPlatform(client, { names: ["front page"], again: true }),
    });
    const runs = { count: 0 };
    const first = await runDiagnoseTool("run_check", {}, d, runs);
    expect(first.isError).toBe(false);
    expect(first.result).toMatchObject({ success: true, status: "failed" });
    expect(calls[0]).toEqual({ names: ["front page"], again: true });
    await runDiagnoseTool("run_check", {}, d, runs);
    const third = await runDiagnoseTool("run_check", {}, d, runs);
    expect(third.isError).toBe(true);
    expect(calls).toHaveLength(RUN_CHECK_LIMIT);
  });
});
