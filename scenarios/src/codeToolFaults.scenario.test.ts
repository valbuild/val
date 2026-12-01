import { initVal } from "@valbuild/core";
import { createWorld, type World } from "./world/createWorld";
import { openCodeModeProposal } from "./world/codeMode";
import type { CodeToolAnswer } from "../../packages/ui/spa/proposals/proposalCode";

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
 * The tool × condition matrix for the code tools against Val's real server
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 4, the cells
 * marked S): the assistant's code tools as one Studio's chat runs them
 * (`world.proposal.assistant`, `runCodeTool`), with the network dropping a
 * request, Val's server refusing a write for code mode, or another Studio
 * staging between a write's read and its staging.
 *
 * What a failing cell asks of the answer is what the jsdom cells ask
 * (`packages/ui/spa/proposals/codeToolFaults.test.ts`): `{ success: false,
 * code, retry, error }`.
 */

const { s, c, config } = initVal({});
const HOME = "/content/home.val.ts";
const HOME_FILE = "content/home.val.ts";
const HERO_FILE = "src/components/Hero.tsx";
const home = c.define(HOME, s.object({ title: s.string() }), {
  title: "Hello",
});
const homeText = `import { c, s } from "../val.config";

export default c.define(
  "${HOME}",
  s.object({ title: s.string() }),
  { title: "Hello" },
);
`;
const heroText = `export function Hero() {\n  return <h1>Hero</h1>;\n}\n`;

function expectFailure(answer: CodeToolAnswer, code: string, retry: string) {
  expect(answer.isError).toBe(true);
  expect(answer.result).toMatchObject({
    success: false,
    code,
    retry,
    error: expect.any(String),
  });
}

// `test.failing`: a cell that fails today, before the runner
// (`docs/handoff/code-mode-tool-reliability-plan.md`, section 7). Each step
// that makes one pass turns it back into `test`.
describe("code tools when something fails, against Val's server", () => {
  let world: World | null = null;
  afterEach(async () => {
    await world?.dispose();
    world = null;
  });

  const open = async () => {
    world = await createWorld({
      config,
      modules: [home],
      server: "http",
      sourceText: { [HOME]: homeText },
      proposal: { open: "Spring campaign" },
    });
    const proposal = world.proposal;
    if (proposal === null) throw new Error("not at a proposal's address");
    await proposal.codeMode(true);
    const editor = await world.studio("editor");
    const staged = await proposal.stage({ [HERO_FILE]: heroText }, "A hero");
    expect(staged.isError).toBe(false);
    return { world, proposal, editor };
  };

  test("F1 the network drops a read once: read again by itself, and say so", async () => {
    const { world, proposal, editor } = await open();
    const assistant = proposal.assistant(editor);
    world.network.drop({
      path: "/api/val/proposals-api",
      from: "assistant:editor",
      times: 1,
    });
    const answer = await assistant.run("read_file", { path: HERO_FILE });
    expect(answer.isError).toBe(false);
    expect(answer.result).toMatchObject({ retried: { code: "network" } });
  });

  test("F2 the network drops a write: network, and read before trying again", async () => {
    const { world, proposal, editor } = await open();
    const assistant = proposal.assistant(editor);
    // Read first, so the write's own request is the one that drops.
    await assistant.run("read_file", { path: HERO_FILE });
    world.network.drop({
      method: "POST",
      path: "/api/val/proposals-api",
      from: "assistant:editor",
    });
    expectFailure(
      await assistant.run("write_files", {
        files: { [HERO_FILE]: heroText.replace("Hero</h1>", "Hi</h1>") },
      }),
      "network",
      "after-reading",
    );
  });

  test("F3 code mode turned off by someone else: code-mode-off, for the person", async () => {
    const { proposal, editor } = await open();
    const assistant = proposal.assistant(editor);
    await proposal.codeMode(false);
    expectFailure(
      await assistant.run("write_files", {
        files: { [HERO_FILE]: heroText.replace("Hero</h1>", "Hi</h1>") },
      }),
      "code-mode-off",
      "ask-person",
    );
  });

  test("F4 the proposal moved under a write: another Studio's staging is not lost", async () => {
    const { world, proposal, editor } = await open();
    const mine = proposal.assistant(editor);
    await mine.run("read_file", { path: HERO_FILE });
    // Hold this chat's staging after its read, while the other Studio's
    // assistant stages the same file.
    world.network.hold({
      method: "POST",
      path: "/api/val/proposals-api/",
      from: "assistant:editor",
    });
    const editing = mine.run("edit_file", {
      path: HERO_FILE,
      old_string: "<h1>Hero</h1>",
      new_string: "<h1>Mine</h1>",
    });
    // The world's clock moves on until the edit's staging is the one held.
    await world.settle();
    expect(
      world.network.log.filter((each) => each.status === "held"),
    ).toHaveLength(1);
    // Another tab's staging: through the proposals client its assistant
    // stages with. Not through a second `assistant.run`, whose writes this
    // one process would queue behind the held one (`runCodeTool`'s chain is
    // per proposal, and two tabs do not share it).
    await proposal.client.stageFiles(
      proposal.name,
      { [HERO_FILE]: `${heroText}export const theirs = true;\n` },
      "Theirs",
    );
    world.network.release();
    await world.settle();
    const answer = await editing;

    const files = await proposal.client.files(proposal.name);
    expect(files.files[HERO_FILE]).toContain("theirs");
    if (answer.isError)
      expectFailure(answer, "proposal-moved", "after-reading");
  });

  test("F5 a person's content edit, saved just before a code write made from the file without it, is kept: the write is refused, and lands once read again", async () => {
    const opened = await openCodeModeProposal({
      config,
      modules: [home],
      moduleText: { [HOME]: homeText },
      code: { [HERO_FILE]: heroText },
    });
    world = opened.world;
    const { proposal, editor, assistant } = opened;
    const comment = {
      path: HOME_FILE,
      old_string: 'import { c, s } from "../val.config";',
      new_string: 'import { c, s } from "../val.config";\n// The home page.',
    };
    expect(
      (await assistant.run("read_file", { path: HOME_FILE })).result,
    ).toMatchObject({ text: expect.stringContaining('"Hello"') });
    // The person edits the module's content: pending, until a code write
    // saves it first (Val's server, `beforeProposalCodeWrite`).
    await editor.edit(home, ["title"], "Spring");
    await world.settle();

    const refused = await assistant.run("edit_file", comment);
    expectFailure(refused, "proposal-moved", "after-reading");
    const saved = await proposal.client.files(proposal.name);
    expect(saved.files[HOME_FILE]).toContain('"Spring"');
    expect(saved.files[HOME_FILE]).not.toContain("The home page");

    // Read again, as the answer asks, and the same edit lands on the edit.
    await assistant.run("read_file", { path: HOME_FILE });
    const written = await assistant.run("edit_file", comment);
    expect(written.isError).toBe(false);
    const after = await proposal.client.files(proposal.name);
    expect(after.files[HOME_FILE]).toContain('"Spring"');
    expect(after.files[HOME_FILE]).toContain("The home page");
  });
});
