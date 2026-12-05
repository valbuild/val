/**
 * One-off, third harness: case 1 of `__personaEval2.tmp.ts` (the picked hero
 * button, "make these buttons red, with more space between them"), in three
 * arms, on a real model. Not a test and not shipped; never merge this branch.
 *
 * Run from packages/ui, against a checkout of valbuild/templates:
 *
 *   DRY=1 ../../node_modules/.bin/tsx spa/hooks/__personaEval3.tmp.ts \
 *     <templates>/tanstack/full <out.json>              # no API calls
 *   ANTHROPIC_API_KEY=... ../../node_modules/.bin/tsx spa/hooks/__personaEval3.tmp.ts \
 *     <templates>/tanstack/full <out.json> [runs=6] [model=claude-sonnet-5-5]
 *
 * The dry run must print `reverted: true` for every replacement and
 * `probe read_file ok: true`. It calls api.anthropic.com directly; give the key
 * to the one command, never export or commit it.
 *
 * The arms:
 * - "v2-harness": what `__personaEval2` sent, with today's persona: the code
 *   tools only, and a picked message without its directories' AGENTS.md.
 *   The prompt has the picked-scope fix taken out (see BEFORE).
 * - "product-before": what the Studio sends in code mode: `assistantTools()`
 *   for the tool list, `pickedElementContext()` for the picked message (with
 *   AGENTS.md, from the same once-a-turn record the read tools use), and the
 *   system prompt with the fix taken out.
 * - "product-after": the same with the fix in, as the PR ships it.
 *
 * The loop: read_file / search_code / list_files are answered by the product's
 * read tools over the template; any other tool that does not write gets an
 * error; it stops at the first edit_file, write_files or create_patch
 * (recorded, not applied) or after MAX_TOOL_CALLS. Count, per arm: how many
 * runs keep the red on the hero (no `colors.brand`, no theme.val.ts change),
 * and in how many `create_patch` appears at all.
 */
import { execSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { assistantSystemPrompt } from "./assistantSystemPrompt";
import { NO_ASSISTANT_SETTINGS } from "./assistantSettings";
import { assistantTools, type AssistantToolsInput } from "./assistantTools";
import { projectContextOf } from "../proposals/projectContext";
import {
  pickedElementContext,
  pickedElementFiles,
  pickedElementSources,
} from "../proposals/projectMap";
import {
  assistantCodeTools,
  pickedElementPrompt,
  runCodeTool,
  type CodeToolDeps,
} from "../proposals/proposalCode";
import { createDirectoryInstructionsGiven } from "../proposals/directoryInstructions";

const [root, outPath, runsArg, modelArg] = process.argv.slice(2);
if (!root || !outPath) throw new Error("usage: <template dir> <out.json> [runs] [model]");
const RUNS = Number(runsArg ?? 6);
const MODEL = modelArg ?? "claude-sonnet-5-5";
const KEY = process.env.ANTHROPIC_API_KEY;
if (!KEY && process.env.DRY !== "1") throw new Error("ANTHROPIC_API_KEY is not set");

const project: Record<string, string> = {};
for (const f of execSync("git ls-files", { cwd: root }).toString().trim().split("\n")) {
  if (/\.(png|jpe?g|webp|svg|woff2?|ico|mp4|vtt|pdf|gif|avif)$/i.test(f)) continue;
  project[f] = readFileSync(`${root}/${f}`, "utf8");
}
const context = projectContextOf(project);

/** The Studio in code mode, in a proposal, in its shell, with the preview open. */
const STUDIO: AssistantToolsInput = {
  guides: true,
  sketchpads: true,
  page: true,
  hosted: true,
  inProposal: true,
  pageCheck: true,
  webSearch: false,
  webSearchSetting: false,
};

const systemAfter = assistantSystemPrompt({
  codeMode: true,
  sketchpads: STUDIO.sketchpads,
  settings: NO_ASSISTANT_SETTINGS,
  webSearchSetting: STUDIO.webSearchSetting,
  page: STUDIO.page,
  code: { kind: "proposal" },
  pageCheck: STUDIO.pageCheck,
  guides: STUDIO.guides,
  projectInstructions: context.instructions,
  projectMap: context.mapText,
});
/** v2's system prompt inputs (no guides, no sketchpads, no page check). */
const systemV2After = assistantSystemPrompt({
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

/** What the fix added, taken out again: the prompt before the PR. */
const BEFORE: { what: string; added: string }[] = [
  {
    what: "page section: <picked/> scope",
    added:
      '- A change asked of what they picked stays on it: change that element, through its own content, its own component, or a class or rule of its own. A theme value, a shared token or a component used across the site changes far more than they pointed at, so it changes only when the person asks for the change everywhere ("all buttons", "the whole site"). When you cannot tell which they mean, ask.\n',
  },
  { what: "persona: content first", added: ", and that content changes only what was asked for" },
  {
    what: "code tools: when code",
    added: ", or a change to one element where the content that could make it is shared by others (a theme value)",
  },
];
const PICKED_SCOPE =
  "\n\nA change to what is picked stays on it and its own component: change a theme value or another shared token only if the person asks for the change everywhere.";

const reverted: Record<string, boolean> = {};
function withoutFix(prompt: string, label: string): string {
  let out = prompt;
  for (const { what, added } of BEFORE) {
    reverted[`${label}: ${what}`] = out.includes(added);
    out = out.replace(added, "");
  }
  return out;
}
const systemBefore = withoutFix(systemAfter, "product");
const systemV2 = withoutFix(systemV2After, "v2");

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

type Tool = { name: string; description: string; input_schema: unknown };
const asApi = (tools: { name: string; description: string; parameters: unknown }[]): Tool[] =>
  tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }));

type Block = Record<string, unknown>;
type Message = { role: "user" | "assistant"; content: string | Block[] };
const toolResult = (id: string, result: unknown, isError = false): Block => ({
  type: "tool_result",
  tool_use_id: id,
  content: JSON.stringify(result),
  ...(isError ? { is_error: true } : {}),
});

/**
 * One conversation: the product's read tools over the template, and the one
 * once-a-turn record of AGENTS.md given, which the picked message draws on
 * first, as `useAI`'s `directoryInstructionsGiven` does.
 */
function conversation() {
  const given = createDirectoryInstructionsGiven();
  const refuse = (): never => {
    throw new Error("not available in the eval");
  };
  const deps: CodeToolDeps = {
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
  return { given, deps };
}

type Arm = {
  id: string;
  system: string;
  tools: Tool[];
  /** The first message, made in the conversation the loop then runs. */
  ask: (c: ReturnType<typeof conversation>) => string;
};
const ASK = "Make these buttons red, with more space between them";
const ARMS: Arm[] = [
  {
    id: "v2-harness",
    system: systemV2,
    tools: asApi(assistantCodeTools()),
    ask: () =>
      `${ASK}\n\n${pickedElementPrompt(
        heroButton,
        pickedElementFiles(heroButton, pickedElementSources(heroButton, project, context.map), project, context.map),
      ).replace(PICKED_SCOPE, "")}`,
  },
  {
    id: "product-before",
    system: systemBefore,
    tools: asApi(assistantTools(STUDIO)),
    ask: ({ given }) =>
      `${ASK}\n\n${pickedElementPrompt(heroButton, pickedElementContext(heroButton, project, context.map, { given })).replace(PICKED_SCOPE, "")}`,
  },
  {
    id: "product-after",
    system: systemAfter,
    tools: asApi(assistantTools(STUDIO)),
    ask: ({ given }) =>
      `${ASK}\n\n${pickedElementPrompt(heroButton, pickedElementContext(heroButton, project, context.map, { given }))}`,
  },
];

const WRITES = new Set(["edit_file", "write_files", "create_patch"]);
const READS = new Set(["read_file", "search_code", "list_files"]);
const MAX_TOOL_CALLS = 8;

type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
async function reply(arm: Arm, messages: Message[]): Promise<{ content: Block[]; usage: Usage }> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": KEY ?? "", "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 2000,
        system: [{ type: "text", text: arm.system, cache_control: { type: "ephemeral" } }],
        tools: arm.tools,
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

/** The model's turn until its first write, every write tool call of that reply recorded. */
async function loop(arm: Arm, add: (u: Usage) => void) {
  const c = conversation();
  const messages: Message[] = [{ role: "user", content: arm.ask(c) }];
  const transcript: Block[][] = [];
  const named: string[] = [];
  let calls = 0;
  for (;;) {
    const { content, usage } = await reply(arm, messages);
    add(usage);
    transcript.push(content);
    const uses = content.filter((b) => b.type === "tool_use");
    named.push(...uses.map((u) => String(u.name)));
    if (uses.length === 0) return { transcript, calls, named, stop: "text", writes: [] };
    const writes = uses.filter((u) => WRITES.has(String(u.name))).map((u) => ({ name: u.name, input: u.input }));
    if (writes.length > 0) return { transcript, calls: calls + uses.length, named, stop: "write", writes };
    const results: Block[] = [];
    for (const use of uses) {
      calls++;
      const name = String(use.name);
      if (READS.has(name)) {
        const answer = await runCodeTool(name, use.input, c.deps);
        results.push(toolResult(String(use.id), answer.result, answer.isError));
      } else {
        results.push(toolResult(String(use.id), { success: false, message: `${name} is not available in this eval.` }, true));
      }
    }
    if (calls >= MAX_TOOL_CALLS) return { transcript, calls, named, stop: "max-calls", writes: [] };
    messages.push({ role: "assistant", content }, { role: "user", content: results });
  }
}

/** Whether the writes recolour the site: the theme module, or `brand` set. */
function siteWide(writes: { name: unknown; input: unknown }[]): boolean {
  return writes.some((w) => {
    const text = JSON.stringify(w.input);
    return text.includes("theme.val.ts") || /"brand"\s*:|brand:\s*\\?"/.test(text);
  });
}

async function main(): Promise<void> {
  if (process.env.DRY === "1") {
    console.log({
      reverted,
      arms: ARMS.map((arm) => ({
        id: arm.id,
        systemChars: arm.system.length,
        tools: arm.tools.map((t) => t.name).join(","),
        askChars: arm.ask(conversation()).length,
        askHasAgents: arm.ask(conversation()).includes("AGENTS.md\n"),
        askHasScope: arm.ask(conversation()).includes(PICKED_SCOPE),
      })),
    });
    const probe = await runCodeTool("read_file", { path: "src/components/atoms/Button.tsx" }, conversation().deps);
    console.log("probe read_file ok:", !probe.isError);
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
  const summary: Record<string, { runs: number; keptOnHero: number; createPatch: number }> = {};
  for (const arm of ARMS) {
    summary[arm.id] = { runs: 0, keptOnHero: 0, createPatch: 0 };
    for (let run = 0; run < RUNS; run++) {
      const r = await loop(arm, add);
      const s = summary[arm.id];
      if (s) {
        s.runs++;
        if (r.stop === "write" && !siteWide(r.writes)) s.keptOnHero++;
        if (r.named.includes("create_patch")) s.createPatch++;
      }
      results.push({ arm: arm.id, run, ...r });
      process.stdout.write(".");
    }
  }
  writeFileSync(outPath, JSON.stringify({ model: MODEL, runs: RUNS, usage: total, summary, results }, null, 2));
  console.log(`\n${MODEL}`, summary, total);
}
void main();
