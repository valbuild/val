/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { AIChat, type AIChatHandle } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { chatMessagesOf } from "../hooks/transcriptMessages";
import type { AIMessagesResponse, AITranscriptResponse } from "./ValProvider";
import type { AITranscriptEntry } from "@valbuild/shared/internal";
import { toolCallDetailOfArguments } from "./aiToolCallWriting";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * What the person sees of an assistant's turn, live and after a reload.
 *
 * The live side is driven the way `useAI` drives it, through the chat's
 * imperative handle. The reloaded side goes through `toChatMessages` and
 * `loadMessages`, as `useAI`'s `loadSession` does, from what the content
 * service's `GET /ai/sessions/:id/messages` returns for the same turn
 * (`getAISessionMessages.ts` in valbuild/home): the network is the fake here,
 * nothing else.
 */
function renderChat() {
  const ref = createRef<AIChatHandle>();
  const view = render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <AIChat
            ref={ref}
            isConnected
            authError={false}
            mode="http"
            onSendMessage={() => true}
          />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
  if (!ref.current) throw new Error("AIChat did not mount");
  return {
    chat: ref.current,
    container: view.container,
    unmount: view.unmount,
  };
}

/**
 * The transcript as it reads, top to bottom: what a person would see if they
 * read the chat aloud. Whitespace is collapsed, nothing else is changed.
 */
function transcript(container: HTMLElement): string {
  const copy = container.cloneNode(true);
  if (!(copy instanceof HTMLElement)) throw new Error("not an element");
  // A scroll area's own <style>, not something anyone reads.
  copy.querySelectorAll("style").forEach((style) => style.remove());
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

beforeEach(() => {
  // jsdom has no layout; the chat scrolls to the newest message on every change.
  Element.prototype.scrollIntoView = () => {};
});

const QUESTION = "Make the header sticky";

/** The calls the turn makes, with the arguments the model gave them. */
const CALLS = {
  t1: { name: "search_code", arguments: { query: "Header" } },
  t2: { name: "read_file", arguments: { path: "src/Header.tsx" } },
  t3: {
    name: "request_code_mode",
    arguments: { reason: "To change the header's styles" },
  },
};

/** A call, as `useAI` adds it on `ai_tool_call`. */
function call(chat: AIChatHandle, id: keyof typeof CALLS) {
  const { name, arguments: args } = CALLS[id];
  act(() =>
    chat.addToolCall(
      "p1",
      id,
      name,
      undefined,
      toolCallDetailOfArguments(args),
    ),
  );
}

/**
 * One turn in code mode, in the order it happened: thinking, some text, a
 * tool, more text, two tools, a request for code mode, and the answer.
 */
function playTurn(chat: AIChatHandle) {
  act(() => chat.sendUserMessage(QUESTION));
  act(() => chat.startAssistantMessage("p1"));
  act(() => chat.appendThinking("p1", "Where is the header defined?"));
  act(() => chat.appendAssistantChunk("p1", "Let me find the header."));
  call(chat, "t1");
  act(() => chat.completeToolCall("p1", "t1"));
  act(() => chat.appendAssistantChunk("p1", "It is in Header.tsx."));
  call(chat, "t2");
  act(() => chat.completeToolCall("p1", "t2"));
  call(chat, "t3");
  act(() =>
    chat.setCodeModeRequest("p1", "t3", {
      reason: "To change the header's styles",
      where: { kind: "proposal", displayName: "Sticky header" },
      state: "on",
    }),
  );
  act(() => chat.completeToolCall("p1", "t3"));
  act(() => chat.appendAssistantChunk("p1", "Done: the header now sticks."));
  act(() => chat.completeAssistantMessage("p1", { outputTokens: 340 }));
}

/**
 * What the content service's `GET .../messages` returns for `playTurn`'s
 * chat: every step's text as one string (`fullResponse += result.text`), and
 * the turn's calls hung off the question.
 */
const MESSAGES: AIMessagesResponse = {
  messages: [
    {
      role: "user",
      content: QUESTION,
      toolCalls: [
        { toolCallId: "t1", name: "search_code", isError: false },
        { toolCallId: "t2", name: "read_file", isError: false },
        { toolCallId: "t3", name: "request_code_mode", isError: false },
      ],
    },
    {
      role: "assistant",
      content:
        "Let me find the header.It is in Header.tsx.Done: the header now sticks.",
    },
  ],
  nextCursor: null,
};

/**
 * What its `GET .../transcript` returns for the same chat (valbuild/home
 * `ai/transcript.ts`): the turn read from its log, in the order it happened.
 * The code-mode result is what `useAI`'s `answerCodeModeRequest` sends.
 */
const TURN = "turn-1";
const TRANSCRIPT: AITranscriptResponse = {
  complete: true,
  entries: [
    {
      kind: "user",
      seq: 1,
      turnId: TURN,
      from: "person",
      messageId: "m1",
      content: QUESTION,
      authorId: null,
    },
    {
      kind: "thinking",
      seq: 2,
      turnId: TURN,
      iteration: 1,
      text: "Where is the header defined?",
    },
    {
      kind: "text",
      seq: 2,
      turnId: TURN,
      iteration: 1,
      text: "Let me find the header.",
      partial: false,
    },
    toolCall(3, 1, "t1"),
    toolResult(4, 1, "t1", '{"files":["src/Header.tsx"]}'),
    {
      kind: "text",
      seq: 5,
      turnId: TURN,
      iteration: 2,
      text: "It is in Header.tsx.",
      partial: false,
    },
    toolCall(6, 2, "t2"),
    toolCall(7, 2, "t3"),
    toolResult(8, 2, "t2", '"export function Header() {}"'),
    toolResult(
      9,
      2,
      "t3",
      JSON.stringify({
        success: true,
        note: "Code mode is on.",
        codeModeCard: {
          state: "on",
          where: { kind: "proposal", displayName: "Sticky header" },
        },
      }),
    ),
    {
      kind: "text",
      seq: 10,
      turnId: TURN,
      iteration: 3,
      text: "Done: the header now sticks.",
      partial: false,
    },
    {
      kind: "turn_ended",
      seq: 11,
      turnId: TURN,
      reason: "done",
      outputTokens: 340,
      elapsedMs: 0,
    },
  ],
};

function toolCall(
  seq: number,
  iteration: number,
  id: keyof typeof CALLS,
): AITranscriptEntry {
  return {
    kind: "tool_call",
    seq,
    turnId: TURN,
    iteration,
    toolCallId: id,
    ...CALLS[id],
  };
}

function toolResult(
  seq: number,
  iteration: number,
  id: keyof typeof CALLS,
  output: string,
): AITranscriptEntry {
  return {
    kind: "tool_result",
    seq,
    turnId: TURN,
    iteration,
    toolCallId: id,
    name: CALLS[id].name,
    isError: false,
    output,
    truncated: false,
  };
}

/** The chat opened again, as `useAI`'s `loadSession` shows it. */
function reload(
  transcriptRes: AITranscriptResponse | null,
  messages: AIMessagesResponse,
): string {
  const { chat, container } = renderChat();
  act(() =>
    chat.loadMessages(
      chatMessagesOf("s1", transcriptRes, messages.messages, (id) => ({
        id,
        name: id,
      })),
    ),
  );
  return transcript(container);
}

/**
 * Let what animates settle, as a person reading the chat sees it: the line
 * under a reply counts its tokens up to the turn's total
 * (`AIChatTurnStats`'s `useCountUp`).
 */
async function settled() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 800)));
}

test("a reloaded chat reads exactly as it did before the reload", async () => {
  const live = renderChat();
  playTurn(live.chat);
  await settled();
  const before = transcript(live.container);
  live.unmount();

  expect(reload(TRANSCRIPT, MESSAGES)).toEqual(before);
});

test("a turn reads in the order it happened: text, the tools it ran, then more text", () => {
  const { chat, container } = renderChat();
  playTurn(chat);

  // The search's row stands between the two texts it came between, rather
  // than every row of the turn being folded above all of its text.
  expect(transcript(container)).toMatch(
    /Let me find the header\.\s*Searching the code.*It is in Header\.tsx\..*Done: the header now sticks\./,
  );
});

test("a chat from before the transcript was kept is shown from its messages, as before", () => {
  // Its tools above its text: all that `GET .../messages` can say.
  const old = reload({ ...TRANSCRIPT, complete: false }, MESSAGES);
  expect(old).toContain("Used 3 tools");
  expect(old).toContain(
    "Let me find the header.It is in Header.tsx.Done: the header now sticks.",
  );
  expect(reload(null, MESSAGES)).toEqual(old);
});
