import {
  createDirectoryInstructionsGiven,
  directoryInstructionsFor,
  MAX_DIRECTORY_INSTRUCTION_CHARS,
  pathsOfCodeToolCall,
} from "./directoryInstructions";
import {
  pickedElementPrompt,
  runCodeTool,
  type CodeToolDeps,
} from "./proposalCode";
import type { ProposalStaged } from "./proposalsClient";

/** A project made from `tanstack/full`, with instructions beside its parts. */
const PROJECT: Record<string, string> = {
  "AGENTS.md": "The root's: in the system prompt, never here.",
  "src/AGENTS.md": "Everything in src: components never import the framework.",
  "src/components/AGENTS.md":
    "A literal colour is wrong: use a token, or add one in src/theme/surfaces.ts.",
  // Beside an AGENTS.md, a CLAUDE.md is Claude Code's copy of it.
  "src/components/CLAUDE.md": "@AGENTS.md",
  "src/components/sections/HeroSection.tsx": "export function HeroSection() {}",
  "src/components/atoms/Button.tsx": "export function Button() {}",
  "src/theme/CLAUDE.md": "Tokens live in theme.css; choices in theme.val.ts.",
  "src/theme/theme.css": ".button {}",
  "src/theme/empty/AGENTS.md": "   ",
  "src/theme/empty/x.ts": "",
  "node_modules/pkg/AGENTS.md": "Not the project's.",
  "node_modules/pkg/index.js": "",
};

describe("a directory's instructions", () => {
  test("every AGENTS.md from the root's down to the file's, outermost first, the root's left out", () => {
    expect(
      directoryInstructionsFor(
        ["src/components/sections/HeroSection.tsx"],
        PROJECT,
      ),
    ).toEqual([
      { path: "src/AGENTS.md", text: PROJECT["src/AGENTS.md"] },
      {
        path: "src/components/AGENTS.md",
        text: PROJECT["src/components/AGENTS.md"],
      },
    ]);
  });

  test("a CLAUDE.md where there is no AGENTS.md; an empty file and a package's are nothing", () => {
    expect(
      directoryInstructionsFor(
        [
          "src/theme/theme.css",
          "src/theme/empty/x.ts",
          "node_modules/pkg/index.js",
        ],
        PROJECT,
      ).map((instruction) => instruction.path),
    ).toEqual(["src/AGENTS.md", "src/theme/CLAUDE.md"]);
  });

  test("each file once, for several paths", () => {
    expect(
      directoryInstructionsFor(
        [
          "src/components/atoms/Button.tsx",
          "src/components/sections/HeroSection.tsx",
        ],
        PROJECT,
      ).map((instruction) => instruction.path),
    ).toEqual(["src/AGENTS.md", "src/components/AGENTS.md"]);
  });

  test("a long one is cut, and says where the rest is", () => {
    const long = "x".repeat(MAX_DIRECTORY_INSTRUCTION_CHARS + 10);
    const [instruction] = directoryInstructionsFor(["src/a.ts"], {
      "src/AGENTS.md": long,
    });
    expect(instruction?.text).toContain(
      "Cut here: the rest is 10 more characters. read_file src/AGENTS.md for it.",
    );
  });

  test("given once a turn: the next turn gives them again", () => {
    const given = createDirectoryInstructionsGiven();
    expect(
      given
        .take(["src/components/atoms/Button.tsx"], PROJECT)
        .map((instruction) => instruction.path),
    ).toEqual(["src/AGENTS.md", "src/components/AGENTS.md"]);
    expect(
      given.take(["src/components/sections/HeroSection.tsx"], PROJECT),
    ).toEqual([]);
    expect(
      given
        .take(["src/theme/theme.css"], PROJECT)
        .map((instruction) => instruction.path),
    ).toEqual(["src/theme/CLAUDE.md"]);
    given.newTurn();
    expect(
      given.take(["src/components/atoms/Button.tsx"], PROJECT),
    ).toHaveLength(2);
  });

  test("the paths of a call: read_file's and edit_file's path, write_files' files", () => {
    expect(pathsOfCodeToolCall("read_file", { path: "a/b.ts" })).toEqual([
      "a/b.ts",
    ]);
    expect(
      pathsOfCodeToolCall("write_files", {
        files: { "a.ts": "", "b.ts": null },
      }),
    ).toEqual(["a.ts", "b.ts"]);
    expect(pathsOfCodeToolCall("search_code", { query: "x" })).toEqual([]);
    expect(pathsOfCodeToolCall("read_file", null)).toEqual([]);
  });
});

describe("a code tool's answer carries them", () => {
  const NAME = "0123456789abcdef0123";
  const staged = (files: string[]): ProposalStaged => ({
    files,
    inputs: "a".repeat(64),
    buildRequired: true,
  });
  const deps = (
    directoryInstructions: CodeToolDeps["directoryInstructions"],
  ): CodeToolDeps => ({
    proposal: { name: NAME },
    client: {
      files: async () => ({ files: {}, staged: staged([]) }),
      stageFiles: async (_name, files) => ({
        commit: "c1",
        staged: staged(Object.keys(files).sort()),
      }),
    },
    siteSource: async () => PROJECT,
    typecheck: async () => ({ status: "nothing-staged" }),
    build: {
      start: async () => ({ status: "failed", message: "no" }),
      running: () => null,
      report: () => ({ status: "idle", last: null }),
      cancel: () => false,
    },
    codeModeHere: () => true,
    directoryInstructions,
  });

  test("the first read in a directory brings its instructions; the next one in it does not", async () => {
    const given = createDirectoryInstructionsGiven();
    const tools = deps((paths) => given.take(paths, PROJECT));
    const first = await runCodeTool(
      "read_file",
      { path: "src/components/atoms/Button.tsx" },
      tools,
    );
    expect(first.result).toMatchObject({
      text: "export function Button() {}",
      directory_instructions: {
        files: [
          { path: "src/AGENTS.md", text: PROJECT["src/AGENTS.md"] },
          {
            path: "src/components/AGENTS.md",
            text: PROJECT["src/components/AGENTS.md"],
          },
        ],
      },
    });
    const second = await runCodeTool(
      "read_file",
      { path: "src/components/sections/HeroSection.tsx" },
      tools,
    );
    expect(second.result).not.toHaveProperty("directory_instructions");
  });

  test("a write in a directory not read yet brings them too", async () => {
    const given = createDirectoryInstructionsGiven();
    const answer = await runCodeTool(
      "write_files",
      { files: { "src/theme/new.css": ".x {}" } },
      deps((paths) => given.take(paths, PROJECT)),
    );
    expect(answer.isError).toBe(false);
    expect(answer.result).toMatchObject({
      directory_instructions: {
        files: [{ path: "src/AGENTS.md" }, { path: "src/theme/CLAUDE.md" }],
      },
    });
  });

  test("a read that fails brings none, and does not use them up", async () => {
    const given = createDirectoryInstructionsGiven();
    const tools = deps((paths) => given.take(paths, PROJECT));
    const missing = await runCodeTool(
      "read_file",
      { path: "src/components/Gone.tsx" },
      tools,
    );
    expect(missing.isError).toBe(true);
    expect(missing.result).not.toHaveProperty("directory_instructions");
    const found = await runCodeTool(
      "read_file",
      { path: "src/components/atoms/Button.tsx" },
      tools,
    );
    expect(found.result).toHaveProperty("directory_instructions");
  });
});

describe("a picked element's message carries them", () => {
  test("before its files, under a heading that says whose they are", () => {
    const prompt = pickedElementPrompt(
      { tag: "a", text: "Go", classes: ["button"], selector: "a" },
      {
        classesIn: ["src/components/atoms/Button.tsx"],
        files: [
          {
            path: "src/components/atoms/Button.tsx",
            text: "export function Button() {}",
          },
        ],
        instructions: [
          {
            path: "src/components/AGENTS.md",
            text: "A literal colour is wrong.",
          },
        ],
      },
    );
    const instructionsAt = prompt.indexOf(
      "==== src/components/AGENTS.md\nA literal colour is wrong.",
    );
    const fileAt = prompt.indexOf(
      "==== src/components/atoms/Button.tsx\nexport function Button() {}",
    );
    expect(instructionsAt).toBeGreaterThan(-1);
    expect(fileAt).toBeGreaterThan(instructionsAt);
    expect(prompt).toContain(
      "The project's own instructions for the directories of these files",
    );
    expect(prompt.endsWith("==== end")).toBe(true);
  });
});
