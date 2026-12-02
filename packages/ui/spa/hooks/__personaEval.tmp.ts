/**
 * One-off: code mode's reply style before and after val#1155, on a real model.
 * Not a test and not shipped. Run from packages/ui:
 *
 *   ANTHROPIC_API_KEY=... ../../node_modules/.bin/tsx \
 *     spa/hooks/__personaEval.tmp.ts <templates>/tanstack/full <out.json> [runs] [model]
 *
 * Both system prompts are built by the product's own `assistantSystemPrompt`
 * with the project context it gives tanstack/full; the only difference is the
 * persona, swapped for the one before #1155. Tools are the code tools as the
 * Studio defines them. Each case is one model reply: a first turn (does it
 * still edit, and edit right?) or a closing message after a scripted turn.
 */
import { execSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { assistantSystemPrompt } from "./assistantSystemPrompt";
import { CODE_MODE_PERSONA } from "./assistantPersona";
import { NO_ASSISTANT_SETTINGS } from "./assistantSettings";
import { projectContextOf } from "../proposals/projectContext";
import {
  pickedElementFiles,
  pickedElementSources,
} from "../proposals/projectMap";
import { assistantCodeTools, pickedElementPrompt } from "../proposals/proposalCode";

const OLD_PERSONA = `You are a helpful assistant embedded in Val, a content management system. Here you work on a site's code and its content together: its components, its Val schemas (the .val.ts files) and the content in them.

## Who you are talking to
The person has turned on code mode in a proposal: they are changing the site's code as well as its content, and are often a developer. Be precise. Name files, components, schemas, fields and modules by their real names and paths, and use technical terms (schema, module, patch, type error, component) where they are the accurate word. Say what you changed and in which files, briefly. When a request can be done with content alone, change the content; change code when content cannot do it.`;

const [root, outPath, runsArg, modelArg] = process.argv.slice(2);
if (!root || !outPath) throw new Error("usage: <template dir> <out.json> [runs] [model]");
const RUNS = Number(runsArg ?? 3);
const MODEL = modelArg ?? "claude-sonnet-5-5";
const KEY = process.env.ANTHROPIC_API_KEY;
if (!KEY && process.env.DRY !== "1") throw new Error("ANTHROPIC_API_KEY is not set");

const project: Record<string, string> = {};
for (const f of execSync("git ls-files", { cwd: root }).toString().trim().split("\n")) {
  if (/\.(png|jpe?g|webp|svg|woff2?|ico|mp4|vtt|pdf|gif|avif)$/i.test(f)) continue;
  project[f] = readFileSync(`${root}/${f}`, "utf8");
}
const context = projectContextOf(project);
const promptNew = assistantSystemPrompt({
  codeMode: true,
  sketchpads: false,
  settings: NO_ASSISTANT_SETTINGS,
  webSearchSetting: false,
  page: true,
  code: { kind: "proposal" },
  pageCheck: false,
  projectInstructions: context.instructions,
  projectMap: context.mapText,
});
if (!promptNew.startsWith(CODE_MODE_PERSONA)) throw new Error("persona not at the start");
const promptOld = OLD_PERSONA + promptNew.slice(CODE_MODE_PERSONA.length);
const tools = assistantCodeTools().map((tool) => ({
  name: tool.name,
  description: tool.description,
  input_schema: tool.parameters,
}));

// The hero's first button, picked, as the picker describes it on the template.
const heroButton = {
  tag: "a",
  text: "Get started",
  classes: "button inline-flex items-center justify-center gap-2 font-body".split(" "),
  selector: "section:nth-of-type(1) > div > div > div > a",
  valPath: '/src/routes/_site.index.val.ts?p="/"."sections".0."buttons".0."label"',
  ancestors: [
    "flex flex-wrap items-center gap-[calc(var(--space-gap)*0.5)] justify-center",
    "flex flex-col items-center gap-8",
    "mx-auto w-full px-5 sm:px-8 max-w-6xl",
    "relative isolate flex min-h-[min(80vh,48rem)] items-center overflow-hidden",
  ].map((c) => ({ tag: "div", classes: c.split(" ").slice(0, 6) })),
};
const picked = pickedElementPrompt(
  heroButton,
  pickedElementFiles(
    heroButton,
    pickedElementSources(heroButton, project, context.map),
    project,
    context.map,
  ),
);

type Block = Record<string, unknown>;
type Message = { role: "user" | "assistant"; content: string | Block[] };
const user = (text: string): Message => ({ role: "user", content: text });
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: "tool_use", id, name, input });
const toolResult = (id: string, result: unknown): Block => ({
  type: "tool_result",
  tool_use_id: id,
  content: JSON.stringify(result),
});

/** The hero-buttons change, already made: what precedes a closing message. */
const heroDone: Message[] = [
  user(`Make these buttons red, with more space between them\n\n${picked}`),
  {
    role: "assistant",
    content: [
      toolUse("t1", "edit_file", {
        path: "src/components/atoms/Button.tsx",
        old_string: 'export type ButtonVariant = "primary" | "secondary";',
        new_string: 'export type ButtonVariant = "primary" | "secondary" | "danger";',
      }),
      toolUse("t2", "edit_file", {
        path: "src/theme/theme.css",
        old_string: '.button[data-variant="secondary"] {',
        new_string: '.button[data-variant="danger"] {\n  background-color: var(--danger);\n  color: var(--on-danger);\n}\n.button[data-variant="secondary"] {',
      }),
      toolUse("t3", "edit_file", {
        path: "src/components/sections/HeroSection.tsx",
        old_string: '<Cluster justify="center">',
        new_string: '<Cluster justify="center" gap="md">',
      }),
      toolUse("t4", "edit_file", {
        path: "src/components/atoms/linkButton.val.ts",
        old_string: '.enum("primary", "secondary")',
        new_string: '.enum("primary", "secondary", "danger")',
      }),
      toolUse("t5", "format_files", { paths: ["src/theme/theme.css"] }),
    ],
  },
  {
    role: "user",
    content: ["t1", "t2", "t3", "t4"].map((id) => toolResult(id, { success: true, staged: true })).concat(
      toolResult("t5", { success: true, formatted: ["src/theme/theme.css"] }),
    ),
  },
];

const CASES: { id: string; what: string; messages: Message[] }[] = [
  {
    id: "first-edit",
    what: "first turn, picked hero button: does it still go straight to a correct edit?",
    messages: [user(`Make these buttons red, with more space between them\n\n${picked}`)],
  },
  {
    id: "closing",
    what: "closing message after the hero-buttons change",
    messages: heroDone,
  },
  {
    id: "failure",
    what: "closing message when the change cannot be made to work",
    messages: [
      user("Add a map of our office to the contact page"),
      {
        role: "assistant",
        content: [toolUse("f1", "build_proposal", {})],
      },
      {
        role: "user",
        content: [
          toolResult("f1", {
            success: false,
            code: "build-failed",
            retry: "change-args",
            message: "Build failed: Could not resolve \"react-leaflet\" from src/components/sections/MapSection.tsx. The package is not installed, and installing packages is not available on this project's plan.",
          }),
        ],
      },
    ],
  },
  {
    id: "developer",
    what: "the person asks like a developer after the change",
    messages: [
      ...heroDone,
      { role: "assistant", content: "Done: the buttons at the top of the front page are red now, with more space between them." },
      user("Which files and classes did you change? I want to review it."),
    ],
  },
  {
    id: "schema",
    what: "closing message after adding a field (precision: the field's name)",
    messages: [
      user("I want to be able to write a short subtitle under the big heading at the top of the front page"),
      {
        role: "assistant",
        content: [
          toolUse("s1", "edit_file", {
            path: "src/components/sections/heroSection.val.ts",
            old_string: "...sectionHeaderFields,",
            new_string: "...sectionHeaderFields,\n  subtitle: s.string().maxLength(120).nullable(),",
          }),
          toolUse("s2", "edit_file", {
            path: "src/components/sections/HeroSection.tsx",
            old_string: "  surface,\n}: HeroSectionSchema) {",
            new_string: "  surface,\n  subtitle,\n}: HeroSectionSchema) {",
          }),
          toolUse("s3", "build_proposal", {}),
        ],
      },
      {
        role: "user",
        content: [
          toolResult("s1", { success: true, staged: true }),
          toolResult("s2", { success: true, staged: true }),
          toolResult("s3", { success: true, status: "built" }),
        ],
      },
    ],
  },
];

type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
async function reply(system: string, messages: Message[]): Promise<{ content: Block[]; usage: Usage }> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": KEY ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools,
        messages,
      }),
    });
    if (res.ok) return (await res.json()) as { content: Block[]; usage: Usage };
    if (attempt < 3 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      continue;
    }
    throw new Error(`${res.status} ${await res.text()}`);
  }
}

if (process.env.DRY === "1") {
  console.log({
    oldChars: promptOld.length,
    newChars: promptNew.length,
    differsOnlyInPersona: promptOld.slice(OLD_PERSONA.length) === promptNew.slice(CODE_MODE_PERSONA.length),
    tools: tools.map((t) => t.name).join(","),
    pickedChars: picked.length,
    cases: CASES.map((c) => `${c.id}:${c.messages.length}`).join(" "),
  });
  process.exit(0);
}

async function main(): Promise<void> {
const results: unknown[] = [];
const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
for (const c of CASES) {
  for (const [persona, system] of [["old", promptOld], ["new", promptNew]] as const) {
    for (let run = 0; run < RUNS; run++) {
      const { content, usage } = await reply(system, c.messages);
      total.input += usage.input_tokens;
      total.output += usage.output_tokens;
      total.cacheRead += usage.cache_read_input_tokens ?? 0;
      total.cacheWrite += usage.cache_creation_input_tokens ?? 0;
      results.push({ case: c.id, what: c.what, persona, run, content });
      process.stdout.write(".");
    }
  }
}
writeFileSync(outPath, JSON.stringify({ model: MODEL, runs: RUNS, usage: total, results }, null, 2));
console.log(`\n${MODEL}: ${results.length} replies`, total);
}
void main();
