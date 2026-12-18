import {
  CODE_READ_TOOLS,
  directoryInstructionsFor,
  runCodeReadTool,
  type CodeReadFiles,
} from "@valbuild/shared/codeTools";
import { runCodeTool, type CodeToolDeps } from "./proposalCode";

/*
 * The read tools have one implementation (`@valbuild/shared/codeTools`): the
 * Studio runs it in the tab (`runCodeTool`), and content's server runs it while
 * the tab reloads (`runCodeReadTool`, valbuild/home
 * `docs/technical/assistant.md`, "Studio tools run on the server"). The model
 * must get the same answer from either, so this asks both the same questions
 * about the same project and compares the answers whole.
 *
 * The proposal's files and the site's source are in memory: what each side
 * reads them with (the tab's snapshot over its client; content's own reads)
 * is its own, and is the edge here.
 */

const NAME = "0123456789abcdef0123";

const SITE: Record<string, string> = {
  "src/components/Hero.tsx": "export const Hero = () => <h1>Hello</h1>;\n",
  "src/app.tsx": "export const App = () => null;\n",
  "src/gone.ts": "export const gone = 1;\n",
  "src/long.ts": Array.from({ length: 40 }, (_, i) => `// line ${i + 1}`).join(
    "\n",
  ),
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n<h1>\n",
};

const FILES: CodeReadFiles = {
  files: {
    "src/components/Hero.tsx": "export const Hero = () => <h1>Hi</h1>;\n",
    "src/components/AGENTS.md": "Components are small.\n",
    "src/gone.ts": null,
  },
  staged: { files: ["src/components/Hero.tsx", "src/gone.ts"] },
};

/** The project as both sides make it: the site's files, the proposal's over them. */
const PROJECT: Record<string, string> = (() => {
  const project = { ...SITE };
  for (const [path, text] of Object.entries(FILES.files)) {
    if (text === null) delete project[path];
    else project[path] = text;
  }
  return project;
})();

const instructions = (paths: string[]) =>
  directoryInstructionsFor(paths, PROJECT);

/** `runCodeTool` as the Studio runs a read: its client, its site source. */
function studioDeps(): CodeToolDeps {
  const never = (): never => {
    throw new Error("a read does not do this");
  };
  return {
    proposal: { name: NAME },
    client: {
      files: async () => ({
        files: FILES.files,
        staged: {
          files: [...FILES.staged.files],
          inputs: "inputs-1",
          buildRequired: true,
        },
      }),
      stageFiles: never,
    },
    siteSource: async () => SITE,
    build: {
      start: never,
      running: () => null,
      report: () => ({ status: "idle", last: null }),
      cancel: () => false,
    },
    typecheck: never,
    directoryInstructions: instructions,
  };
}

const CALLS: Array<[string, Record<string, unknown>]> = [
  ["list_files", {}],
  ["list_files", { prefix: "src/components" }],
  ["read_file", { path: "src/components/Hero.tsx" }],
  ["read_file", { path: "/src/app.tsx" }],
  ["read_file", { path: "src/long.ts", offset: 10, limit: 5 }],
  ["read_file", { path: "src/long.ts", offset: 100 }],
  ["read_file", { path: "src/long.ts", offset: 0 }],
  ["read_file", { path: "src/gone.ts" }],
  ["read_file", { path: 3 }],
  ["search_code", { query: "<h1>" }],
  ["search_code", { query: "line [0-9]+", regex: true, max_results: 3 }],
  ["search_code", { query: "HERO", ignore_case: true, prefix: "src/" }],
  ["search_code", { query: "(", regex: true }],
  ["search_code", { query: "" }],
];

test.each(CALLS)(
  "%s %j answers the same in the tab and on the server",
  async (name, args) => {
    const inTab = await runCodeTool(name, args, studioDeps());
    const onServer = await runCodeReadTool(name, args, {
      proposal: { name: NAME },
      files: async () => FILES,
      siteSource: async () => SITE,
      directoryInstructions: instructions,
    });
    expect(onServer).toEqual(inTab);
  },
);

test("every read tool is asked here", () => {
  expect(new Set(CALLS.map(([name]) => name))).toEqual(
    new Set(CODE_READ_TOOLS),
  );
});
