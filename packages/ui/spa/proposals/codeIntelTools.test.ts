import * as fs from "node:fs";
import * as path from "node:path";
import {
  CodeIntel,
  createCodeIntelSession,
  type CodeIntelProject,
} from "@valbuild/shared/typecheck";
import { installedSources } from "@valbuild/shared/typecheck/node";
import { runCodeTool, type CodeToolDeps } from "./proposalCode";
import { codeIntelFor } from "./codeIntelForProject";
import type { ProposalStaged } from "./proposalsClient";

/**
 * find_references, definition and type_at, as the assistant calls them:
 * through `runCodeTool`, the project the code tools read, the lockfile
 * `codeIntelFor` finds for it, and TypeScript kept open by a session. The
 * worker between the Studio and the session is left out -- jest has no
 * Worker -- and so is adept: the types come from this repository's
 * installed packages, as in `@valbuild/shared`'s typecheck tests.
 */

const REPO = path.resolve(__dirname, "../../../..");
const LOCKFILE = fs.readFileSync(
  path.join(
    REPO,
    "packages/shared/src/typecheck/fixtures/template-tanstack-minimal/pnpm-lock.yaml",
  ),
  "utf8",
);
const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    lib: ["ES2022", "DOM"],
    jsx: "react-jsx",
    module: "ESNext",
    moduleResolution: "bundler",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  },
  include: ["src"],
});

/** The site as published: no lockfile among its files, one on record. */
const SITE: Record<string, string> = {
  "package.json": '{ "name": "site", "private": true }',
  "tsconfig.json": TSCONFIG,
  "src/base/Stack.tsx": `export type Space = "xs" | "sm" | "md" | "lg";

export function Cluster({ gap = "sm" }: { gap?: Space }) {
  return <div data-gap={gap} />;
}
`,
  "src/sections/Hero.tsx": `import { Cluster } from "../base/Stack";

// Cluster, in a comment.
export function Hero() {
  return <Cluster gap="md" />;
}
`,
};

const NAME = "0123456789abcdef0123";
const staged = (files: string[]): ProposalStaged => ({
  files,
  inputs: "a".repeat(64),
  buildRequired: true,
});

function deps(
  recorded: Record<string, string>,
  proposalFiles: Record<string, string | null> = {},
): CodeToolDeps & { opened: () => number } {
  let opened = 0;
  const session = createCodeIntelSession((input) => {
    opened++;
    return CodeIntel.open({
      ...input,
      sources: installedSources(REPO, { anyVersion: true }),
    });
  });
  return {
    opened: () => opened,
    proposal: { name: NAME },
    client: {
      files: async () => ({
        files: proposalFiles,
        staged: staged(Object.keys(proposalFiles)),
      }),
      stageFiles: async (_name, files) => ({
        commit: "c1",
        staged: staged(Object.keys(files)),
      }),
    },
    siteSource: async () => SITE,
    typecheck: async () => ({ status: "nothing-staged" }),
    build: {
      start: async () => ({ status: "failed", message: "no" }),
      running: () => null,
      report: () => ({ status: "idle", last: null }),
      cancel: () => false,
    },
    codeIntel: codeIntelFor(NAME, {
      recorded: async () => recorded,
      ask: (project: CodeIntelProject, question) =>
        session.ask(project, question),
    }),
  };
}

describe("TypeScript's answers, as code tools", () => {
  test("where a component is used, what a prop accepts, where a name comes from -- one opening for all three", async () => {
    const tools = deps({ "pnpm-lock.yaml": LOCKFILE });
    const [uses, type, definition] = await Promise.all([
      runCodeTool(
        "find_references",
        { path: "src/base/Stack.tsx", symbol: "Cluster" },
        tools,
      ),
      runCodeTool(
        "type_at",
        { path: "src/base/Stack.tsx", symbol: "gap", line: 3 },
        tools,
      ),
      runCodeTool(
        "definition",
        { path: "src/sections/Hero.tsx", symbol: "Cluster", line: 5 },
        tools,
      ),
    ]);
    expect(uses).toEqual({
      isError: false,
      result: {
        references: [
          {
            path: "src/base/Stack.tsx",
            line: 3,
            text: 'export function Cluster({ gap = "sm" }: { gap?: Space }) {',
            definition: true,
          },
          {
            path: "src/sections/Hero.tsx",
            line: 1,
            text: 'import { Cluster } from "../base/Stack";',
          },
          {
            path: "src/sections/Hero.tsx",
            line: 5,
            text: 'return <Cluster gap="md" />;',
          },
        ],
        more: 0,
        inDependencies: 0,
      },
    });
    expect(type).toMatchObject({
      isError: false,
      // The destructured `gap`, with its default: never undefined.
      result: { expanded: '"xs" | "sm" | "md" | "lg"' },
    });
    expect(definition).toMatchObject({
      isError: false,
      result: { definitions: [{ path: "src/base/Stack.tsx", line: 3 }] },
    });
    expect(tools.opened()).toBe(1);
  }, 120_000);

  test("asked about the proposal's code: a file it staged is read", async () => {
    const tools = deps(
      { "pnpm-lock.yaml": LOCKFILE },
      {
        "src/sections/Footer.tsx": `import { Cluster } from "../base/Stack";\nexport const Footer = () => <Cluster />;\n`,
      },
    );
    const uses = await runCodeTool(
      "find_references",
      { path: "src/base/Stack.tsx", symbol: "Cluster" },
      tools,
    );
    expect(JSON.stringify(uses.result)).toContain("src/sections/Footer.tsx");
  }, 120_000);

  test("a name it cannot find is the model's to fix; a project with no lockfile sends it back to search_code", async () => {
    const tools = deps({ "pnpm-lock.yaml": LOCKFILE });
    const missing = await runCodeTool(
      "type_at",
      { path: "src/sections/Hero.tsx", symbol: "Nope" },
      tools,
    );
    expect(missing).toMatchObject({
      isError: true,
      result: { code: "not-found", retry: "change-args" },
    });

    const none = await runCodeTool(
      "definition",
      { path: "src/sections/Hero.tsx", symbol: "Cluster" },
      deps({}),
    );
    expect(none).toMatchObject({ isError: true, result: { code: "internal" } });
    expect(JSON.stringify(none.result)).toContain(
      "Use search_code and read_file instead.",
    );

    const bad = await runCodeTool(
      "find_references",
      { path: "src/sections/Hero.tsx" },
      tools,
    );
    expect(bad).toMatchObject({
      isError: true,
      result: { code: "invalid-args" },
    });
  }, 120_000);
});
