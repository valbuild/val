import { expect, test } from "@playwright/test";
import { MOCK_PROPOSAL } from "../http/config";
import { HERO_FILE, siteCode } from "./codeModeSite";
import {
  answered,
  arriveInCodeMode,
  mock,
  sessionCookie,
  turn,
} from "./codeModeStudio";

/**
 * The code tools that only read (`search_code`, `read_file`, `list_files`)
 * run on the content server when the Studio lets it (valbuild/home#460,
 * `ai_prompt.serverTools`): they need nothing of the tab, so run there they
 * go on while the tab reloads, and cost no round trip to it. The server runs
 * them with the Studio's own code (`runCodeReadTool`,
 * `@valbuild/shared/codeTools`), so the model gets the answers the Studio
 * would have given, and the Studio only draws their rows.
 *
 * The mock content host runs them as home does: in a proposal of the
 * project, with that same code.
 */
test.use({
  storageState: { cookies: [sessionCookie("ada")], origins: [] },
});

// The first test compiles the Studio and the page for this server.
test.setTimeout(240_000);

test.beforeEach(async () => {
  await mock.reset();
  await mock.proposal(MOCK_PROPOSAL);
  await mock.projectSource(siteCode);
});

test("in a proposal, the read tools run on the server: the Studio is never sent them, and the model gets the Studio's answers", async ({
  page,
}) => {
  await arriveInCodeMode(page);

  const calls = await turn(page, "Where is the hero?", [
    { name: "search_code", arguments: { query: "bg-white", prefix: "src/" } },
    { name: "read_file", arguments: { path: HERO_FILE } },
    { name: "list_files", arguments: { prefix: "src/components/" } },
  ]);

  // The Studio let the server run them...
  const [prompt] = (await mock.aiState()).prompts.slice(-1);
  expect(prompt.serverTools).toEqual(
    expect.arrayContaining(["search_code", "read_file", "list_files"]),
  );
  // ...and the server ran them: the Studio answered none.
  expect(calls.map((call) => [call.name, call.onServer])).toEqual([
    ["search_code", true],
    ["read_file", true],
    ["list_files", true],
  ]);
  const [search, read, list] = calls;
  expect(answered(search).matches).toEqual([
    {
      path: HERO_FILE,
      line: 11,
      text: `<section className="bg-white text-black py-24">`,
    },
  ]);
  expect(answered(read).text).toContain("bg-white");
  expect(JSON.stringify(answered(list))).toContain(HERO_FILE);
  // Their rows are drawn, and end done.
  const studio = page.locator("#val-shadow-root");
  await expect(studio.getByText(/running/i)).toHaveCount(0);
});
