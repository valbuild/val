/**
 * @jest-environment jsdom
 */
import { act, render, screen } from "@testing-library/react";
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
 * What the chat shows while a reply is on its way and nothing of it is here
 * yet: the model's thinking, and the tool call it is still writing. Driven
 * the way `useAI` drives it, through the imperative handle.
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

const thinking = () => screen.queryByTestId("ai-thinking")?.textContent;
const page = () => document.body.textContent ?? "";

beforeEach(() => {
  // jsdom has no layout; the chat scrolls to the newest message on every change.
  Element.prototype.scrollIntoView = () => {};
});

test("the model's thinking is open while it streams, and closes when it says or does something", () => {
  const chat = renderChat();
  act(() => chat.startAssistantMessage("m1"));
  expect(thinking()).toBeUndefined();

  act(() => chat.appendThinking("m1", "Reading the hero.\n"));
  act(() => chat.appendThinking("m1", "Now the title"));
  expect(thinking()).toBe("Reading the hero.\nNow the title");

  act(() => chat.appendAssistantChunk("m1", "Done."));
  expect(thinking()).toBeUndefined();
  // Closed, not gone: the thought stays where it was thought.
  expect(screen.getByTestId("ai-thought").textContent).toBe(
    "Reading the hero.\nNow the title",
  );
});

test("a long thought can be opened once it has finished streaming", () => {
  // jsdom has no layout: say every line is narrower than its text, as a long
  // thought is in the chat panel.
  const scrollWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollWidth",
  );
  const clientWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientWidth",
  );
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
    configurable: true,
    get: () => 500,
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => 100,
  });
  try {
    const chat = renderChat();
    act(() => chat.startAssistantMessage("m1"));
    act(() =>
      chat.appendThinking(
        "m1",
        "A thought far longer than one line of the panel",
      ),
    );
    // The model moves on; the thought's own text does not change.
    act(() => chat.appendAssistantChunk("m1", "Done."));

    const thought = screen.getByTestId("ai-thought");
    expect(thought.tagName).toBe("BUTTON");
    expect(thought.getAttribute("aria-expanded")).toBe("false");
    act(() => thought.click());
    expect(thought.getAttribute("aria-expanded")).toBe("true");
  } finally {
    if (scrollWidth)
      Object.defineProperty(HTMLElement.prototype, "scrollWidth", scrollWidth);
    if (clientWidth)
      Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
  }
});

test("a call being written has a row with its file, and becomes the call without a second row", () => {
  const chat = renderChat();
  act(() => chat.startAssistantMessage("m1"));
  act(() => chat.appendThinking("m1", "Planning"));

  act(() => chat.noteToolCallWriting("m1", "t1", "edit_file"));
  expect(page()).toContain("Changing the code…");
  // It is doing something now: the thinking line is over.
  expect(thinking()).toBeUndefined();

  act(() => chat.noteToolCallWriting("m1", "t1", "edit_file", "src/Hero.tsx"));
  expect(page()).toContain("Changing the code: src/Hero.tsx…");

  // The call itself: the same row, still running, its file kept.
  act(() => chat.addToolCall("m1", "t1", "edit_file"));
  expect(page()).toContain("Changing the code: src/Hero.tsx…");
  expect(page()).not.toContain("Used 2 tools");

  // A late word about writing it changes nothing.
  act(() => chat.noteToolCallWriting("m1", "t1", "edit_file", "other.tsx"));
  expect(page()).not.toContain("other.tsx");

  act(() => chat.completeToolCall("m1", "t1"));
  act(() => chat.completeAssistantMessage("m1"));
  expect(page()).toContain("Changing the code");
  expect(page()).not.toContain("Used 2 tools");
});

test("a call that never comes leaves no row: dropped, or its turn ended", () => {
  const chat = renderChat();
  act(() => chat.startAssistantMessage("m1"));
  act(() => chat.noteToolCallWriting("m1", "t1", "edit_file", "a.tsx"));
  act(() => chat.dropToolCallWriting("m1", "t1"));
  expect(page()).not.toContain("Changing the code");

  act(() => chat.noteToolCallWriting("m1", "t2", "write_files", "b.tsx"));
  act(() => chat.appendThinking("m1", "Hm"));
  act(() => chat.completeAssistantMessage("m1"));
  expect(page()).not.toContain("Changing the code");
  expect(thinking()).toBeUndefined();
});
