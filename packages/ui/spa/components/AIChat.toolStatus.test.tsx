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

/** What a row's status says to a screen reader; the list is opened first. */
function rowStatus(toolCallId: string): string | null {
  const summary = document.querySelector<HTMLButtonElement>(
    "button[aria-expanded='false']",
  );
  if (summary) act(() => summary.click());
  const row = document.querySelector(`[data-tool-call-id="${toolCallId}"]`);
  return row?.querySelector(".sr-only")?.textContent ?? null;
}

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
  expect(rowStatus("t1")).toBe("Did not work");

  act(() => chat.completeToolCall("m1", "t1"));
  expect(rowStatus("t1")).toBe("Did not work");

  act(() => chat.appendAssistantChunk("m1", "Done!"));
  act(() => chat.completeAssistantMessage("m1", {}));
  expect(rowStatus("t1")).toBe("Did not work");
});

test("a failed call is a quiet warning: no count in the summary, its message under the row", () => {
  // The assistant handles a failed tool itself -- it reads the error and
  // tries something else -- so it is not the person's error, and nothing
  // they can act on. It is shown, not shouted: a warning triangle, and the
  // tool's own words for whoever opens the list.
  const chat = renderChat();
  act(() => chat.startAssistantMessage("m1"));
  act(() => chat.addToolCall("m1", "t1", "get_source"));
  act(() => chat.completeToolCall("m1", "t1"));
  act(() => chat.addToolCall("m1", "t2", "create_patch"));
  act(() =>
    chat.errorToolCall("m1", "t2", "Validation failed: title is required"),
  );
  act(() => chat.appendAssistantChunk("m1", "Done!"));
  act(() => chat.completeAssistantMessage("m1", {}));

  expect(page()).toContain("Used 2 tools");
  expect(page()).not.toMatch(/\d+ failed/);
  expect(rowStatus("t2")).toBe("Did not work");
  const row = document.querySelector('[data-tool-call-id="t2"]');
  expect(row?.getAttribute("data-status")).toBe("error");
  expect(row?.querySelector(".text-fg-error-on-surface")).toBeNull();
  expect(row?.textContent).toContain("Validation failed: title is required");
});
