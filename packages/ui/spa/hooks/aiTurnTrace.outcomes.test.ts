import { createAITurnTrace, formatAITurnTrace } from "./aiTurnTrace";
import type { AIPromptMessage } from "./useAIWebSocket";

/*
 * Outcome codes in the turn trace
 * (`docs/handoff/code-mode-tool-reliability-plan.md`, section 6). The trace
 * still reads only the socket: a failed tool's answer carries `code` in its
 * result, and the trace counts it by tool. A tool that fails without one (a
 * tool not on the runner) is still an error, with no code.
 *
 * The clock is the edge, as in `aiTurnTrace.test.ts`.
 */
function trace() {
  let at = 0;
  const recorder = createAITurnTrace({
    now: () => at,
    changesCode: (name) => name === "edit_file" || name === "write_files",
  });
  return {
    recorder,
    after: (ms: number) => {
      at += ms;
    },
    last: () => {
      const turns = recorder.turns();
      return turns[turns.length - 1];
    },
  };
}

const prompt: AIPromptMessage = {
  type: "ai_prompt",
  id: "p1",
  message: "Make the heading red",
  agents: [
    {
      id: "val",
      systemPrompt: "",
      model: { provider: "anthropic", model: "claude-sonnet-5-5" },
      tools: [],
    },
  ],
};
const call = (toolCallId: string, name: string) => ({
  type: "ai_tool_call" as const,
  id: "p1",
  toolCallId,
  name,
  arguments: {},
});
const failed = (toolCallId: string, code?: string) => ({
  type: "ai_tool_result" as const,
  toolCallId,
  result: {
    success: false,
    error: "It did not work.",
    ...(code !== undefined ? { code, retry: "now" } : {}),
  },
  isError: true,
});
const ok = (toolCallId: string) => ({
  type: "ai_tool_result" as const,
  toolCallId,
  result: { success: true },
});

// `test.failing`: a cell that fails today, before the runner
// (`docs/handoff/code-mode-tool-reliability-plan.md`, section 7). Each step
// that makes one pass turns it back into `test`.
test.failing("a failed tool call is counted by its code", () => {
  const { recorder, after, last } = trace();
  recorder.sent(prompt);
  recorder.received(call("t1", "read_page"));
  after(5000);
  recorder.sent(failed("t1", "page-not-answering"));
  recorder.received(call("t2", "read_page"));
  after(100);
  recorder.sent(failed("t2", "page-reloaded"));
  recorder.received(call("t3", "read_page"));
  after(100);
  recorder.sent(failed("t3", "page-reloaded"));
  recorder.received(call("t4", "read_page"));
  after(100);
  recorder.sent(ok("t4"));
  recorder.received(call("t5", "screenshot_page"));
  after(100);
  // A tool not on the runner yet: an error with no code.
  recorder.sent(failed("t5"));
  recorder.received({
    type: "ai_response",
    id: "p1",
    sessionId: "s1",
    response: "Done.",
  });

  const turn = last();
  expect(turn.tools["read_page"]).toMatchObject({
    calls: 4,
    errors: 3,
    failures: { "page-reloaded": 2, "page-not-answering": 1 },
  });
  expect(turn.tools["screenshot_page"]).toMatchObject({ errors: 1 });
  expect(turn.tools["screenshot_page"]).not.toHaveProperty("failures");
});

test.failing("the text of a turn names the codes", () => {
  const { recorder, after, last } = trace();
  recorder.sent(prompt);
  recorder.received(call("t1", "write_files"));
  after(200);
  recorder.sent(failed("t1", "code-mode-off"));
  recorder.received({
    type: "ai_response",
    id: "p1",
    sessionId: "s1",
    response: "Done.",
  });
  expect(formatAITurnTrace(last())).toMatch(/write_files.*code-mode-off 1/);
});

test.failing("the timeline says which calls failed, and why", () => {
  const { recorder, after, last } = trace();
  recorder.sent(prompt);
  recorder.received(call("t1", "quick_preview"));
  after(1000);
  recorder.sent(failed("t1", "inputs-moved"));
  recorder.received({
    type: "ai_response",
    id: "p1",
    sessionId: "s1",
    response: "Done.",
  });
  const tools = last().timeline.filter((segment) => segment.kind === "tools");
  expect(tools).toEqual([
    expect.objectContaining({
      failed: [{ name: "quick_preview", code: "inputs-moved" }],
    }),
  ]);
});
