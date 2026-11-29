/**
 * @jest-environment jsdom
 */
import { act, render } from "@testing-library/react";
import { createRef } from "react";
import { AIChat, type AIChatHandle } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * What a tool call's row says once it is answered. Driven the way `useAI`
 * drives it, through the imperative handle.
 */
function renderChat() {
  const ref = createRef<AIChatHandle>();
  render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <AIChat ref={ref} isConnected authError={false} mode="http" />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
  if (!ref.current) throw new Error("AIChat did not mount");
  return ref.current;
}

const page = () => document.body.textContent ?? "";

beforeEach(() => {
  // jsdom has no layout; the chat scrolls to the newest message on every change.
  Element.prototype.scrollIntoView = () => {};
});

test("a call answered as failed stays failed, whatever completes it after", () => {
  // `create_patch` refused (a validation error) is answered as failed, and
  // its handler then completed every call it ran, failed or not: the row
  // said "Updating content" with nothing failed under it, beside a model's
  // "Done!" for a change that never happened.
  const chat = renderChat();
  act(() => chat.startAssistantMessage("m1"));
  act(() => chat.addToolCall("m1", "t1", "create_patch"));
  act(() => chat.errorToolCall("m1", "t1"));
  expect(page()).toContain("1 failed");

  act(() => chat.completeToolCall("m1", "t1"));
  expect(page()).toContain("1 failed");

  act(() => chat.appendAssistantChunk("m1", "Done!"));
  act(() => chat.completeAssistantMessage("m1", {}));
  expect(page()).toContain("1 failed");
});
