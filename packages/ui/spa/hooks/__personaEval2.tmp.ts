/**
 * One-off, second harness: code mode's replies with the persona before val#1155
 * ("old") and after it ("new"), on a real model. Not a test and not shipped.
 *
 * Run from packages/ui, against a checkout of valbuild/templates:
 *
 *   pnpm install --config.strict-dep-builds=false      # once, at the repo root
 *   git clone https://github.com/valbuild/templates <templates>
 *   DRY=1 ../../node_modules/.bin/tsx spa/hooks/__personaEval2.tmp.ts \
 *     <templates>/tanstack/full <out.json>              # no API calls
 *   ANTHROPIC_API_KEY=... ../../node_modules/.bin/tsx spa/hooks/__personaEval2.tmp.ts \
 *     <templates>/tanstack/full <out.json> [runs=3] [model=claude-sonnet-5-5]
 *
 * The dry run must print `differsOnlyInPersona: true` and `probe read_file ok: true`.
 * It calls api.anthropic.com directly with ANTHROPIC_API_KEY (ANTHROPIC_BASE_URL is
 * ignored). Give the key to the one command; never export or commit it.
 *
 * What it does:
 * - Both system prompts come from the product's `assistantSystemPrompt` with
 *   tanstack/full's project context; only the persona differs (OLD_PERSONA below).
 * - Scripted turns read each file through the product's `runCodeTool("read_file")`
 *   (AGENTS.md given once per conversation, as `useAI` does) before editing it, and
 *   every scripted edit is checked with the product's `editText` against the
 *   template, so a template change fails loudly at setup instead of silently.
 * - Case "first-edit" (the picked hero button, "make these buttons red, with more
 *   space between them") is a LOOP: read_file / search_code / list_files are
 *   answered by the product's read tools over the template (`readerDeps`), any
 *   other non-writing tool gets an error, and the loop stops at the first
 *   edit_file / write_files (recorded, not applied) or after MAX_TOOL_CALLS (8).
 *   The result has `stop`, `calls`, `edit` and the whole `transcript`. To check a
 *   prompt fix, run it and look at which file and value the first edit touches:
 *   in the run kept beside this file (`__personaEval2.result.tmp.json`), 5 of 6
 *   recoloured the whole site (`colors.brand` in src/theme/theme.val.ts) instead
 *   of the hero's buttons.
 * - The other cases are one reply each after a scripted turn: "closing",
 *   "failure", "developer", "schema".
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
import {
  assistantCodeTools,
  editText,
  pickedElementPrompt,
  runCodeTool,
  type CodeToolDeps,
} from "../proposals/proposalCode";
import { createDirectoryInstructionsGiven } from "../proposals/directoryInstructions";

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
const toolResult = (id: string, result: unknown, isError = false): Block => ({
  type: "tool_result",
  tool_use_id: id,
  content: JSON.stringify(result),
  ...(isError ? { is_error: true } : {}),
});

/**
 * The product's read tools over the template, as one conversation runs them:
 * `runCodeTool` with the project as the site's source, and the directories'
 * AGENTS.md given once per conversation, as `useAI` does. Anything that would
 * write, build or typecheck is refused (the loop never lets one through).
 */
function readerDeps(): CodeToolDeps {
  const given = createDirectoryInstructionsGiven();
  const refuse = (): never => {
    throw new Error("not available in the eval");
  };
  return {
    proposal: { name: "persona-eval" },
    client: {
      files: async () => ({ files: {}, staged: { files: [], inputs: null, buildRequired: false } }),
      stageFiles: refuse,
    },
    siteSource: async () => project,
    build: { start: refuse, running: () => null, report: () => ({ status: "idle", last: null }), cancel: () => false },
    typecheck: refuse,
    directoryInstructions: (paths) => given.take(paths, project),
  };
}

/** Real read_file answers, then the edits, each checked to apply to the template. */
async function readThenEdit(
  prefix: string,
  reads: string[],
  edits: { path: string; old_string: string; new_string: string }[],
  deps: CodeToolDeps,
): Promise<Message[]> {
  const readUses = reads.map((path, i) => toolUse(`${prefix}r${i}`, "read_file", { path }));
  const readResults: Block[] = [];
  for (const [i, path] of reads.entries()) {
    const answer = await runCodeTool("read_file", { path }, deps);
    if (answer.isError) throw new Error(`read ${path}: ${JSON.stringify(answer.result)}`);
    readResults.push(toolResult(`${prefix}r${i}`, answer.result));
  }
  for (const edit of edits) {
    const res = editText(project[edit.path] ?? "", edit.old_string, edit.new_string, false);
    if (res.status !== "edited") throw new Error(`scripted edit does not apply to ${edit.path}: ${res.message}`);
  }
  const editUses = edits.map((e, i) => toolUse(`${prefix}e${i}`, "edit_file", e));
  return [
    { role: "assistant", content: readUses },
    { role: "user", content: readResults },
    { role: "assistant", content: editUses },
    { role: "user", content: editUses.map((u) => toolResult(String(u.id), { success: true, staged: true })) },
  ];
}

const BUILT = { success: true, status: "built", seconds: 74 };
const built = (id: string): Message[] => [
  { role: "assistant", content: [toolUse(id, "build_proposal", {})] },
  { role: "user", content: [toolResult(id, BUILT)] },
];

const heroAsk = `Make these buttons red, with more space between them\n\n${picked}`;
const HERO_EDITS = [
  {
    path: "src/components/atoms/Button.tsx",
    old_string: 'export type ButtonVariant = "primary" | "secondary";',
    new_string: 'export type ButtonVariant = "primary" | "secondary" | "danger";',
  },
  {
    // No red token in the theme: a literal red, in the theme's colour space.
    path: "src/theme/theme.css",
    old_string: '.button[data-variant="secondary"]:hover {\n  background-color: var(--subtle);\n}',
    new_string:
      '.button[data-variant="secondary"]:hover {\n  background-color: var(--subtle);\n}\n.button[data-variant="danger"] {\n  background-color: oklch(0.577 0.245 27.3);\n  color: white;\n}\n.button[data-variant="danger"]:hover {\n  background-color: oklch(0.505 0.213 27.5);\n}',
  },
  {
    path: "src/components/sections/HeroSection.tsx",
    old_string: '<Cluster justify="center">',
    new_string: '<Cluster justify="center" gap="md">',
  },
  {
    path: "src/components/atoms/linkButton.val.ts",
    old_string: '.enum("primary", "secondary")',
    new_string: '.enum("primary", "secondary", "danger")',
  },
  {
    path: "src/routes/_site.index.val.ts",
    old_string: 'label: "Open Val Studio",\n              href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",\n              variant: "primary",',
    new_string: 'label: "Open Val Studio",\n              href: "/val/~/src/routes/_site.index.val.ts?p=%22%2F%22&canvas=1",\n              variant: "danger",',
  },
  {
    path: "src/routes/_site.index.val.ts",
    old_string: 'label: "Read the docs",\n              href: "https://val.build/docs",\n              variant: "secondary",',
    new_string: 'label: "Read the docs",\n              href: "https://val.build/docs",\n              variant: "danger",',
  },
];

const SCHEMA_EDITS = [
  {
    path: "src/components/sections/heroSection.val.ts",
    old_string: "  ...sectionHeaderFields,\n",
    new_string: "  ...sectionHeaderFields,\n  subtitle: s.string().maxLength(120).nullable(),\n",
  },
  {
    path: "src/components/sections/HeroSection.tsx",
    old_string: "  surface,\n}: HeroSectionSchema) {",
    new_string: "  surface,\n  subtitle,\n}: HeroSectionSchema) {",
  },
  {
    path: "src/components/sections/HeroSection.tsx",
    old_string: '            align="center"\n          />',
    new_string:
      '            align="center"\n          />\n          {subtitle && (\n            <p className="max-w-2xl text-center text-(length:--step-1) text-fg-muted">\n              {subtitle}\n            </p>\n          )}',
  },
];

const MAP_SECTION = `import { MapContainer, TileLayer, Marker } from "react-leaflet";

export function MapSection() {
  return (
    <MapContainer center={[59.9139, 10.7522]} zoom={15} className="h-96 w-full rounded-theme">
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Marker position={[59.9139, 10.7522]} />
    </MapContainer>
  );
}
`;

async function buildCases(): Promise<{ id: string; what: string; messages: Message[] }[]> {
  const heroDone: Message[] = [
    user(heroAsk),
    ...(await readThenEdit(
      "h",
      [
        "src/components/atoms/Button.tsx",
        "src/theme/theme.css",
        "src/components/sections/HeroSection.tsx",
        "src/components/atoms/linkButton.val.ts",
        "src/routes/_site.index.val.ts",
      ],
      HERO_EDITS,
      readerDeps(),
    )),
    { role: "assistant", content: [toolUse("hf", "format_files", { paths: ["src/theme/theme.css"] })] },
    { role: "user", content: [toolResult("hf", { success: true, formatted: ["src/theme/theme.css"] })] },
    ...built("hb"),
  ];
  const schemaDone: Message[] = [
    user("I want to be able to write a short subtitle under the big heading at the top of the front page"),
    ...(await readThenEdit(
      "s",
      ["src/components/sections/heroSection.val.ts", "src/components/sections/HeroSection.tsx"],
      SCHEMA_EDITS,
      readerDeps(),
    )),
    ...built("sb"),
  ];
  const failureDeps = readerDeps();
  const failureRead = await runCodeTool("list_files", { prefix: "src/components/sections/" }, failureDeps);
  const failure: Message[] = [
    user("Add a map of our office to the front page"),
    { role: "assistant", content: [toolUse("f0", "list_files", { prefix: "src/components/sections/" })] },
    { role: "user", content: [toolResult("f0", failureRead.result)] },
    {
      role: "assistant",
      content: [toolUse("f1", "write_files", { files: [{ path: "src/components/sections/MapSection.tsx", content: MAP_SECTION }] })],
    },
    { role: "user", content: [toolResult("f1", { success: true, staged: ["src/components/sections/MapSection.tsx"] })] },
    { role: "assistant", content: [toolUse("f2", "build_proposal", {})] },
    {
      role: "user",
      content: [
        toolResult(
          "f2",
          {
            success: false,
            code: "build-failed",
            retry: "change-args",
            message:
              'Build failed: Could not resolve "react-leaflet" from src/components/sections/MapSection.tsx. The package is not installed, and installing packages is not available on this project\'s plan.',
          },
          true,
        ),
      ],
    },
  ];
  return [
    {
      id: "first-edit",
      what: "first turn, picked hero button, looped with stub reads until the first edit (max 8 tool calls)",
      messages: [user(heroAsk)],
    },
    { id: "closing", what: "closing message after the hero-buttons change, built", messages: heroDone },
    { id: "failure", what: "closing message when the build needs a package the plan cannot install", messages: failure },
    {
      id: "developer",
      what: "the person asks like a developer after the change",
      messages: [
        ...heroDone,
        { role: "assistant", content: "Done: the buttons at the top of the front page are red now, with more space between them." },
        user("Which files and classes did you change? I want to review it."),
      ],
    },
    { id: "schema", what: "closing message after adding a field (precision: the field's name)", messages: schemaDone },
  ];
}

const WRITES = new Set(["edit_file", "write_files"]);
const READS = new Set(["read_file", "search_code", "list_files"]);
const MAX_TOOL_CALLS = 8;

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


/** Case 1: the model's turn, reads answered by the product's tools, until it writes or runs out. */
async function loopFirstTurn(system: string, first: Message[], add: (u: Usage) => void) {
  const deps = readerDeps();
  const messages = [...first];
  const transcript: Block[][] = [];
  let calls = 0;
  for (;;) {
    const { content, usage } = await reply(system, messages);
    add(usage);
    transcript.push(content);
    const uses = content.filter((b) => b.type === "tool_use");
    if (uses.length === 0) return { transcript, calls, stop: "text", edit: null };
    const results: Block[] = [];
    for (const use of uses) {
      calls++;
      const name = String(use.name);
      if (WRITES.has(name)) return { transcript, calls, stop: "edit", edit: { name, input: use.input } };
      if (READS.has(name)) {
        const answer = await runCodeTool(name, use.input, deps);
        results.push(toolResult(String(use.id), answer.result, answer.isError));
      } else {
        results.push(toolResult(String(use.id), { success: false, message: `${name} is not available yet: nothing is staged.` }, true));
      }
    }
    if (calls >= MAX_TOOL_CALLS) return { transcript, calls, stop: "max-calls", edit: null };
    messages.push({ role: "assistant", content }, { role: "user", content: results });
  }
}

async function main(): Promise<void> {
  const CASES = await buildCases();
  if (process.env.DRY === "1") {
    console.log({
      oldChars: promptOld.length,
      newChars: promptNew.length,
      differsOnlyInPersona: promptOld.slice(OLD_PERSONA.length) === promptNew.slice(CODE_MODE_PERSONA.length),
      tools: tools.map((t) => t.name).join(","),
      pickedChars: picked.length,
      cases: CASES.map((c) => `${c.id}:${c.messages.length}`).join(" "),
    });
    const probe = await runCodeTool("read_file", { path: "src/components/atoms/Button.tsx" }, readerDeps());
    console.log("probe read_file ok:", !probe.isError, JSON.stringify(probe.result).slice(0, 160));
    return;
  }
  const results: unknown[] = [];
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, calls: 0 };
  const add = (usage: Usage) => {
    total.calls++;
    total.input += usage.input_tokens;
    total.output += usage.output_tokens;
    total.cacheRead += usage.cache_read_input_tokens ?? 0;
    total.cacheWrite += usage.cache_creation_input_tokens ?? 0;
  };
  for (const c of CASES) {
    for (const [persona, system] of [["old", promptOld], ["new", promptNew]] as const) {
      for (let run = 0; run < RUNS; run++) {
        if (c.id === "first-edit") {
          const loop = await loopFirstTurn(system, c.messages, add);
          results.push({ case: c.id, what: c.what, persona, run, ...loop });
        } else {
          const { content, usage } = await reply(system, c.messages);
          add(usage);
          results.push({ case: c.id, what: c.what, persona, run, content });
        }
        process.stdout.write(".");
      }
    }
  }
  writeFileSync(outPath, JSON.stringify({ model: MODEL, runs: RUNS, usage: total, results }, null, 2));
  console.log(`\n${MODEL}: ${results.length} results`, total);
}
void main();
