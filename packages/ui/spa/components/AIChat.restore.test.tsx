/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { AIChat, type AIChatHandle } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { toChatMessages } from "../hooks/sharedChat";
import type { AIMessagesResponse } from "./ValProvider";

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

/**
 * One turn in code mode, in the order it happened: some text, a tool, more
 * text, two tools, a request for code mode, and the answer.
 */
function playTurn(chat: AIChatHandle) {
  act(() => chat.sendUserMessage(QUESTION));
  act(() => chat.startAssistantMessage("p1"));
  act(() => chat.appendThinking("p1", "Where is the header defined?"));
  act(() => chat.appendAssistantChunk("p1", "Let me find the header."));
  act(() => chat.addToolCall("p1", "t1", "search_code"));
  act(() => chat.completeToolCall("p1", "t1"));
  act(() => chat.appendAssistantChunk("p1", "It is in Header.tsx."));
  act(() => chat.addToolCall("p1", "t2", "read_file"));
  act(() => chat.completeToolCall("p1", "t2"));
  act(() => chat.addToolCall("p1", "t3", "request_code_mode"));
  act(() =>
    chat.setCodeModeRequest("p1", "t3", {
      reason: "To change the header's styles",
      where: { kind: "proposal", displayName: "Sticky header" },
      state: "on",
    }),
  );
  act(() => chat.completeToolCall("p1", "t3"));
  act(() => chat.appendAssistantChunk("p1", "Done: the header now sticks."));
  act(() => chat.completeAssistantMessage("p1", {}));
}

/** What the content service returns for `playTurn`'s chat today. */
const STORED: AIMessagesResponse = {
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
      // `fullResponse += result.text`: every step's text, one after the other.
      content:
        "Let me find the header.It is in Header.tsx.Done: the header now sticks.",
    },
  ],
  nextCursor: null,
};

function reload(stored: AIMessagesResponse): string {
  const { chat, container } = renderChat();
  act(() =>
    chat.loadMessages(
      toChatMessages("s1", stored.messages, (id) => ({ id, name: id })),
    ),
  );
  return transcript(container);
}

test("a reloaded chat reads exactly as it did before the reload", () => {
  const live = renderChat();
  playTurn(live.chat);
  const before = transcript(live.container);
  live.unmount();

  expect(reload(STORED)).toEqual(before);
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
