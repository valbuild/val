import { createAITurnTrace } from "./aiTurnTrace";
import type { AIPromptMessage } from "./useAIWebSocket";

/*
 * A tool the server runs itself (valbuild/home#455, `serverTools`) is never
 * an `ai_tool_call` to the tab: the trace sees it as `ai_tool_activity`,
 * `pending` and then `complete` or `error`. It is tool time, and counted as
 * the tool's call, like one the tab ran; and it does not leave the turn
 * waiting for a result the tab will never send.
 *
 * The clock is the edge, as in `aiTurnTrace.test.ts`.
 */
function trace() {
  let at = 0;
  const recorder = createAITurnTrace({
    now: () => at,
    changesCode: () => false,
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
  message: "Rename this chat",
  serverTools: ["set_session_name"],
  agents: [
    {
      id: "val",
      systemPrompt: "",
      model: { provider: "anthropic", model: "claude-sonnet-5-5" },
      tools: [],
    },
  ],
};

const activity = (status: "pending" | "complete" | "error") => ({
  type: "ai_tool_activity" as const,
  id: "p1",
  toolCallId: "t1",
  name: "set_session_name",
  status,
});

test("a tool the server ran is tool time, counted as the tool's call", () => {
  const { recorder, after, last } = trace();
  recorder.sent(prompt);
  after(500);
  recorder.received(activity("pending"));
  after(120);
  recorder.received(activity("complete"));
  after(300);
  recorder.received({
    type: "ai_response",
    id: "p1",
    sessionId: "s1",
    response: "Done.",
  });
  const turn = last();
  expect(turn.toolCalls).toBe(1);
  expect(turn.toolMs).toBe(120);
  expect(turn.tools["set_session_name"]).toMatchObject({
    calls: 1,
    ms: 120,
    errors: 0,
  });
  expect(turn.modelMs).toBe(800);
});

test("one that failed on the server is counted as failed", () => {
  const { recorder, after, last } = trace();
  recorder.sent(prompt);
  recorder.received(activity("pending"));
  after(50);
  recorder.received(activity("error"));
  recorder.received({
    type: "ai_response",
    id: "p1",
    sessionId: "s1",
    response: "Done.",
  });
  expect(last().tools["set_session_name"]).toMatchObject({ errors: 1 });
});
