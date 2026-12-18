import {
  assistantTools,
  createOfferedTools,
  type AssistantToolsInput,
} from "./assistantTools";

/*
 * What a turn offers the model, and what the Studio does with a call to a
 * tool that turn did not offer. One function builds the list `useAI` sends
 * with a prompt, and the same list is what a call is held against: a model
 * can name a tool it was never given (an eval saw one call create_patch in
 * a turn that offered only the code tools), and running it anyway would do
 * something nobody offered.
 */

const contentEditor: AssistantToolsInput = {
  guides: false,
  sketchpads: false,
  page: false,
  hosted: false,
  inProposal: false,
  pageCheck: false,
  webSearch: false,
  webSearchSetting: false,
};
const codeMode: AssistantToolsInput = {
  ...contentEditor,
  guides: true,
  page: true,
  hosted: true,
  inProposal: true,
  pageCheck: true,
};

const names = (input: AssistantToolsInput) =>
  assistantTools(input).map((tool) => tool.name);

describe("the tools a turn offers", () => {
  test("code mode offers the content tools with the code tools: content is changed with create_patch there too", () => {
    const offered = names(codeMode);
    expect(offered).toContain("create_patch");
    expect(offered).toContain("get_source");
    expect(offered).toContain("edit_file");
    expect(offered).toContain("write_files");
    expect(offered).toContain("read_page");
    expect(offered).toContain("quick_preview");
  });

  test("a content editor's Studio, not hosted, offers no code tools and no page tools", () => {
    const offered = names(contentEditor);
    expect(offered).toContain("create_patch");
    expect(offered).not.toContain("edit_file");
    expect(offered).not.toContain("write_files");
    expect(offered).not.toContain("request_code_mode");
    expect(offered).not.toContain("read_page");
    expect(offered).not.toContain("show_guide");
  });

  test("every name is offered once", () => {
    const offered = names(codeMode);
    expect(new Set(offered).size).toBe(offered.length);
  });
});

describe("a call to a tool the turn did not offer", () => {
  test("is refused with a typed answer that names the tools that are offered", () => {
    const offered = createOfferedTools();
    offered.offer("prompt-1", assistantTools(contentEditor));
    const answer = offered.refusal("prompt-1", "write_files");
    expect(answer?.isError).toBe(true);
    expect(answer?.result).toMatchObject({
      success: false,
      code: "unknown-tool",
      retry: "never",
    });
    const error = String(Object(answer?.result).error);
    expect(error).toContain("write_files");
    expect(error).toContain("create_patch");
    expect(error).not.toContain("edit_file");
    expect(Object(answer?.result).details).toEqual({
      offered: names(contentEditor),
    });
  });

  test("a tool the turn did offer is not refused", () => {
    const offered = createOfferedTools();
    offered.offer("prompt-1", assistantTools(contentEditor));
    expect(offered.refusal("prompt-1", "create_patch")).toBeNull();
  });

  test("each prompt is held against its own list", () => {
    const offered = createOfferedTools();
    offered.offer("site", assistantTools(contentEditor));
    offered.offer("proposal", assistantTools(codeMode));
    expect(offered.refusal("proposal", "write_files")).toBeNull();
    expect(offered.refusal("site", "write_files")).not.toBeNull();
  });

  test("a tool the server may run itself is never refused: a server that does not run it sends it here", () => {
    const offered = createOfferedTools();
    offered.offer("prompt-1", [{ name: "get_source" }]);
    expect(offered.refusal("prompt-1", "set_session_name")).toBeNull();
    expect(offered.refusal("prompt-1", "read_file")).toBeNull();
    expect(offered.refusal("prompt-1", "create_patch")).not.toBeNull();
  });

  test("a prompt this tab did not send (sent before a reload) is not second-guessed", () => {
    const offered = createOfferedTools();
    expect(offered.refusal("from-before-the-reload", "write_files")).toBeNull();
  });
});
