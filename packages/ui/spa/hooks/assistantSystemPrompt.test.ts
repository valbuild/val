import { createHash } from "crypto";
import {
  assistantSystemPrompt,
  CODE_MODE_PROMPT_SECTION,
  type AssistantSystemPromptInput,
} from "./assistantSystemPrompt";
import { CONTENT_EDITOR_PERSONA } from "./assistantPersona";
import { NO_ASSISTANT_SETTINGS } from "./assistantSettings";
import {
  MAX_PROJECT_INSTRUCTIONS_CHARS,
  projectInstructionsOf,
} from "../proposals/proposalCode";
import {
  buildProjectMap,
  MAX_PROJECT_MAP_CHARS,
  projectMapText,
} from "../proposals/projectMap";

const editor: AssistantSystemPromptInput = {
  codeMode: false,
  sketchpads: false,
  settings: NO_ASSISTANT_SETTINGS,
  webSearchSetting: false,
  page: false,
  code: null,
  pageCheck: false,
  projectInstructions: null,
  projectMap: null,
};
const codeMode: AssistantSystemPromptInput = {
  ...editor,
  codeMode: true,
  page: true,
  code: { kind: "proposal" },
  projectInstructions: "### AGENTS.md\nUse tabs.",
  projectMap: "### Files\n./: package.json",
};

describe("the content editor's prompt", () => {
  test("is as it was: code mode's rules changed nothing in it", () => {
    const prompt = assistantSystemPrompt(editor);
    expect(prompt.startsWith(CONTENT_EDITOR_PERSONA)).toBe(true);
    // The whole text, by its hash. `assistantPersona.ts` says not to change
    // the content editor's prompt in passing: if this fails and you meant
    // to change what a content editor's assistant is told, update the hash.
    expect(createHash("sha256").update(prompt).digest("hex")).toBe(
      "d981f13d161911b731a4f984f698252b541a066187fe7d0d7380ae7437854e45",
    );
  });

  // It once told an editor "the Studio doesn't accept mailto: links" and wrote
  // the address as plain text. A mailto: link is a key of an external-url-router
  // record like any other external URL; it only has to be added there first.
  test("knows a mailto: link is an external URL to list, then link to", () => {
    const prompt = assistantSystemPrompt(editor);
    expect(prompt).toContain("so a mailto: link IS possible");
    expect(prompt).toContain(
      "first add it as a new entry in the external-url-router record (the URL is the key), then link to it",
    );
    // A field can refuse the URL wherever it is listed; listing it then only
    // leaves an entry behind that nothing uses.
    expect(prompt).toContain(
      'if they refuse the URL, adding it under "External Sites" does not help, so do not add it',
    );
  });

  test("keeps the content rules, on the site and in a proposal too", () => {
    const places: AssistantSystemPromptInput["code"][] = [
      null,
      { kind: "site" },
      { kind: "proposal" },
    ];
    for (const code of places) {
      const prompt = assistantSystemPrompt({
        ...editor,
        code,
        // Read for a proposal that had code mode on, and since turned off.
        projectInstructions: "### AGENTS.md\nUse tabs.",
        projectMap: "### Files\n./: package.json",
      });
      expect(prompt).toContain(
        "Always call get_all_schema first unless the question clearly does not require it.",
      );
      expect(prompt).toContain("call this after every change.");
      expect(prompt).toContain("Call this at least once per session, early");
      expect(prompt).not.toContain(CODE_MODE_PROMPT_SECTION);
      expect(prompt).not.toContain("## The project's map");
      expect(prompt).not.toContain("## The project's own instructions");
    }
  });
});

describe("the prompt in code mode", () => {
  const prompt = assistantSystemPrompt(codeMode);

  test("drops the content editor's ceremony a code change does not need", () => {
    expect(prompt).not.toContain("Always call get_all_schema first");
    expect(prompt).not.toContain("call this after every change");
    expect(prompt).not.toContain("at least once per session");
    expect(prompt).toContain("in the same reply as your first other tool call");
  });

  test("is told to know a module's shape before patching its content", () => {
    expect(prompt).toContain(
      "Before you change content with create_patch, know the shape of what you patch",
    );
  });

  test("sent before the project was read: says there is no map yet", () => {
    const early = assistantSystemPrompt({ ...codeMode, projectMap: null });
    expect(early).toContain("there is no map for this message");
    expect(
      assistantSystemPrompt({ ...editor, projectMap: null }),
    ).not.toContain("## The project's map");
  });

  test("the page check's rules come with the code tools', before code mode's own", () => {
    const checked = assistantSystemPrompt({ ...codeMode, pageCheck: true });
    const pageCheck = checked.indexOf("## The page check");
    expect(pageCheck).toBeGreaterThan(checked.indexOf("## The project's code"));
    expect(pageCheck).toBeLessThan(checked.indexOf(CODE_MODE_PROMPT_SECTION));
    expect(prompt).not.toContain("## The page check");
  });

  test("says to read together and to edit together", () => {
    expect(prompt).toContain(CODE_MODE_PROMPT_SECTION);
    expect(CODE_MODE_PROMPT_SECTION).toContain("in ONE reply");
  });

  test("ends with what changes most: the instructions, then the map", () => {
    const rules = prompt.indexOf(CODE_MODE_PROMPT_SECTION);
    const instructions = prompt.indexOf("## The project's own instructions");
    const map = prompt.indexOf("## The project's map");
    expect(rules).toBeGreaterThan(0);
    expect(instructions).toBeGreaterThan(rules);
    expect(map).toBeGreaterThan(instructions);
    expect(prompt.endsWith("### Files\n./: package.json")).toBe(true);
  });

  test("a new file moves the end of the prompt, and nothing before the map", () => {
    const withFile = assistantSystemPrompt({
      ...codeMode,
      projectMap: "### Files\n./: new.ts, package.json",
    });
    const map = prompt.indexOf("## The project's map");
    expect(withFile.slice(0, map)).toBe(prompt.slice(0, map));
  });

  test("the same input gives the same prompt: nothing in it is a time or an id", () => {
    expect(assistantSystemPrompt({ ...codeMode })).toBe(prompt);
  });

  test("a long AGENTS.md and a huge project stay inside their budgets together", () => {
    const project: Record<string, string> = {
      "AGENTS.md": "Follow the rules. ".repeat(5000),
    };
    for (let i = 0; i < 6000; i++) {
      project[`src/area${i % 70}/part${i % 13}/File${i}.tsx`] = "";
    }
    const instructions = projectInstructionsOf(project);
    const map = projectMapText(buildProjectMap(project));
    const without = assistantSystemPrompt({
      ...codeMode,
      projectInstructions: null,
      projectMap: null,
    });
    const withBoth = assistantSystemPrompt({
      ...codeMode,
      projectInstructions: instructions,
      projectMap: map,
    });
    // The two budgets, and a few hundred characters of headings and notes.
    expect(withBoth.length - without.length).toBeLessThanOrEqual(
      MAX_PROJECT_INSTRUCTIONS_CHARS + MAX_PROJECT_MAP_CHARS + 1000,
    );
    expect(withBoth).toContain("read_file AGENTS.md for it.");
  });
});

describe("code mode's rule for styles", () => {
  test("says to use the project's classes and tokens, not an inline style; only in code mode", () => {
    const rule = "never an inline `style` for something a class can say";
    expect(assistantSystemPrompt(codeMode)).toContain(rule);
    expect(assistantSystemPrompt(editor)).not.toContain(rule);
  });
});

/*
 * "Make these buttons red", with the hero's buttons picked: in an eval on a
 * real model, 5 runs of 6 set the theme's brand colour instead, which
 * recolours every brand-coloured thing on the site. What a scripted test
 * can show is that the rule is in what the model is told; whether a model
 * keeps to it is the eval's to say.
 */
describe("a change to what the person picked", () => {
  const scope = "A change asked of what they picked stays on it";
  const everywhere =
    "changes only when the person asks for the change everywhere";

  test("stays on that element unless they ask for the whole site, in both modes", () => {
    for (const input of [{ ...editor, page: true }, codeMode]) {
      const prompt = assistantSystemPrompt(input);
      expect(prompt).toContain(scope);
      expect(prompt).toContain(everywhere);
    }
  });

  test("code mode's 'content when content can do it' is content that changes only what was asked", () => {
    expect(assistantSystemPrompt(codeMode)).toContain(
      "When a request can be done with content alone, and that content changes only what was asked for, change the content",
    );
  });
});
