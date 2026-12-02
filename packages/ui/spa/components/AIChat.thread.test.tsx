/**
 * @jest-environment jsdom
 */
import { render, screen, within } from "@testing-library/react";
import { AIChat } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { threadView } from "../hooks/useThreadInChat";
import type { ConversationThread } from "../hooks/conversationThread";
import type { ChatThreadView } from "./AIChatThread";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * A conversation carried on from the setup on val.build, in the chat: the
 * setup's messages above, read-only, under a phase line; then each earlier
 * session, compact; then the one being written in, which starts with a
 * welcome rather than the empty state's suggestions.
 */

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});

const CODE = "11111111-1111-4111-8111-111111111111";

function thread(segments: ConversationThread["segments"]): ConversationThread {
  return {
    setup: {
      id: "setup-1",
      summary: "A bakery",
      features: [],
      messages: [
        { role: "user", text: "A site for my bakery" },
        { role: "assistant", text: "Here is one to start from." },
      ],
      proposal: { name: "p1", status: "building", reason: null, removing: [] },
    },
    segments,
  };
}

function show(view: ChatThreadView | null) {
  render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <AIChat
            isConnected
            authError={false}
            mode="http"
            onSendMessage={() => true}
            suggestions={["Fix validation errors"]}
            thread={view}
          />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
}

test("arriving: the setup above its phase line, and a welcome instead of suggestions", () => {
  show(threadView(thread([]), "code", () => ({ kind: "loading" })));
  const setup = screen.getByRole("region", {
    name: "Earlier: Set up on val.build",
  });
  expect(within(setup).getByText("A site for my bakery")).toBeTruthy();
  expect(within(setup).getByText("Here is one to start from.")).toBeTruthy();
  expect(screen.getByRole("separator", { name: "Code mode" })).toBeTruthy();
  expect(screen.getByTestId("ai-thread-welcome").textContent).toMatch(
    /building the changes/,
  );
  expect(screen.queryByText("How can I help?")).toBe(null);
  expect(screen.queryByText("Fix validation errors")).toBe(null);
});

test("after code mode: the code session above, compact, with the tools it used", () => {
  show(
    threadView(thread([{ phase: "code", sessionId: CODE }]), "content", () => ({
      kind: "ready",
      list: [
        { id: "u", role: "user", text: "Make the header blue", tools: 0 },
        { id: "a", role: "assistant", text: "Done.", tools: 2 },
      ],
    })),
  );
  const code = screen.getByRole("region", { name: "Earlier: Code mode" });
  expect(within(code).getByText("Make the header blue")).toBeTruthy();
  expect(within(code).getByText("Used 2 tools")).toBeTruthy();
  expect(screen.getByRole("separator", { name: "Content" })).toBeTruthy();
  expect(screen.getByTestId("ai-thread-welcome").textContent).toMatch(
    /^Code mode is off/,
  );
});

test("an earlier part that could not be read offers Try again", () => {
  const onRetry = jest.fn();
  show(
    threadView(thread([{ phase: "code", sessionId: CODE }]), "content", () => ({
      kind: "failed",
      onRetry,
    })),
  );
  screen.getByRole("button", { name: "Try again" }).click();
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("no thread: the ordinary empty state", () => {
  show(null);
  expect(screen.getByText("How can I help?")).toBeTruthy();
  expect(screen.queryByTestId("ai-thread-history")).toBe(null);
});
