/**
 * @jest-environment jsdom
 */
import { Profiler, useState, type ReactNode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import { ValPortalProvider } from "../ValPortalProvider";
import { ValThemeProvider } from "../ValThemeProvider";
import type { CommentTarget } from "./assistantComments";
import { CommentMode, flashCommentTarget } from "./CommentMode";
import { commentTargetAttributes, CommentPin } from "./CommentPin";
import {
  CommentsProvider,
  createComments,
  type Comments,
} from "./CommentsContext";
import { createCommentStore } from "./commentStore";
import {
  AssistantPageContext,
  type AssistantPage,
} from "../shell/canvas/AssistantPage";

const MODULE = "/content/page.val.ts" as ModuleFilePath;
const fieldTarget = (key: string): CommentTarget => ({
  kind: "field",
  path: Internal.joinModuleFilePathAndModulePath(
    MODULE,
    Internal.patchPathToModulePath([key]),
  ) as SourcePath,
  label: key,
  excerpt: null,
});
const TITLE = fieldTarget("title");
const BODY = fieldTarget("body");

function Portal({ children }: { children: ReactNode }) {
  return (
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>{children}</ValPortalProvider>
    </ValThemeProvider>
  );
}

/** The Assistant's Select, as the shell provides it. */
function WithSelect({
  initially,
  control,
  children,
}: {
  initially: boolean;
  control: { selecting: boolean; set: (selecting: boolean) => void };
  children: ReactNode;
}) {
  const [selecting, setSelecting] = useState(initially);
  control.selecting = selecting;
  control.set = setSelecting;
  const page: AssistantPage = {
    codeMode: false,
    selecting,
    setSelecting,
    pointedAt: null,
    setPointedAt: () => {},
    readPage: () => null,
    screenshotPage: () => null,
    readPageLog: () => null,
    interactPage: () => null,
  };
  return (
    <AssistantPageContext.Provider value={page}>
      {children}
    </AssistantPageContext.Provider>
  );
}

function setup({
  phone = false,
  on = true,
  selecting = false,
}: { phone?: boolean; on?: boolean; selecting?: boolean } = {}) {
  const comments: Comments = createComments(createCommentStore(null, "test"));
  comments.mode.set(on);
  const pressed: string[] = [];
  const openAssistant = jest.fn();
  const select = { selecting, set: (_: boolean) => {} };
  render(
    <Portal>
      <WithSelect initially={selecting} control={select}>
        <CommentsProvider value={comments}>
          <CommentMode phone={phone} onOpenAssistant={openAssistant} />
          <div
            {...commentTargetAttributes(TITLE)}
            data-testid="title"
            onClick={() => pressed.push("title")}
          >
            Title
            <input data-testid="title-input" />
          </div>
          <div
            {...commentTargetAttributes(BODY)}
            data-testid="body"
            onClick={() => pressed.push("body")}
          >
            Body
          </div>
        </CommentsProvider>
      </WithSelect>
    </Portal>,
  );
  const box = () => screen.queryByRole("dialog");
  const write = (text: string) => {
    const textarea = screen.getByPlaceholderText("What should change here?");
    fireEvent.change(textarea, { target: { value: text } });
    fireEvent.keyDown(textarea, { key: "Enter" });
  };
  return { comments, pressed, openAssistant, box, write, select };
}

describe("comment mode", () => {
  test("turning the Assistant's Select on ends it", () => {
    const { comments, select } = setup();
    act(() => select.set(true));
    expect(comments.mode.get()).toBe(false);
  });

  test("a click on a target opens the box instead of acting", () => {
    const { pressed, box } = setup();
    fireEvent.click(screen.getByTestId("title"));
    expect(box()).not.toBeNull();
    expect(pressed).toEqual([]);
  });

  test("Alt-click acts as it normally does", () => {
    const { pressed, box } = setup();
    fireEvent.click(screen.getByTestId("title"), { altKey: true });
    expect(box()).toBeNull();
    expect(pressed).toEqual(["title"]);
  });

  test("the Enter that picks an input method's candidate does not save", () => {
    const { comments, box } = setup();
    fireEvent.click(screen.getByTestId("title"));
    const textarea = screen.getByPlaceholderText("What should change here?");
    fireEvent.change(textarea, { target: { value: "短く" } });
    fireEvent.keyDown(textarea, { key: "Enter", isComposing: true });
    expect(box()).not.toBeNull();
    expect(comments.store.list()).toEqual([]);
  });

  test("what is written is saved as a numbered comment on the target", () => {
    const { comments, box, write } = setup();
    fireEvent.click(screen.getByTestId("title"));
    write("Shorter");
    expect(box()).toBeNull();
    expect(comments.store.list()).toEqual([
      { n: 1, text: "Shorter", targets: [TITLE] },
    ]);
  });

  test("Shift-click adds a target to the comment being written", () => {
    const { comments, write } = setup();
    fireEvent.click(screen.getByTestId("title"));
    fireEvent.click(screen.getByTestId("body"), { shiftKey: true });
    write("One voice");
    expect(comments.store.list()[0]?.targets).toEqual([TITLE, BODY]);
  });

  test("Esc closes the box, and then ends the mode", () => {
    const { comments, box } = setup();
    fireEvent.click(screen.getByTestId("title"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(box()).toBeNull();
    expect(comments.mode.get()).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(comments.mode.get()).toBe(false);
  });

  test("Esc in the box's own text field closes the box", () => {
    const { comments, box } = setup();
    fireEvent.click(screen.getByTestId("title"));
    fireEvent.keyDown(screen.getByPlaceholderText("What should change here?"), {
      key: "Escape",
    });
    expect(box()).toBeNull();
    expect(comments.mode.get()).toBe(true);
  });

  test("Esc in a text input is left to it, and the mode stays", () => {
    const { comments } = setup();
    const heard: string[] = [];
    const input = screen.getByTestId("title-input");
    input.addEventListener("keydown", () => heard.push("input"));
    fireEvent.keyDown(input, { key: "Escape" });
    expect(heard).toEqual(["input"]);
    expect(comments.mode.get()).toBe(true);
  });

  test("off, a click acts and nothing opens", () => {
    const { pressed, box } = setup({ on: false });
    fireEvent.click(screen.getByTestId("title"));
    expect(box()).toBeNull();
    expect(pressed).toEqual(["title"]);
  });
});

describe("comment mode on a phone", () => {
  test("Add more folds the sheet; taps tick targets; the text is kept", () => {
    const { comments, box, write } = setup({ phone: true });
    fireEvent.click(screen.getByTestId("title"));
    fireEvent.change(screen.getByPlaceholderText("What should change here?"), {
      target: { value: "One voice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add more" }));
    expect(box()).toBeNull();
    fireEvent.click(screen.getByTestId("body"));
    expect(screen.getByText(/2 picked/)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write comment" }));
    expect(
      screen.getByPlaceholderText<HTMLTextAreaElement>(
        "What should change here?",
      ).value,
    ).toBe("One voice");
    write("One voice");
    expect(comments.store.list()[0]?.targets).toEqual([TITLE, BODY]);
  });

  test("Browse lets taps act, and the mode stays", () => {
    const { comments, pressed, box } = setup({ phone: true });
    fireEvent.click(screen.getByRole("button", { name: "Browse" }));
    fireEvent.click(screen.getByTestId("title"));
    expect(pressed).toEqual(["title"]);
    expect(box()).toBeNull();
    expect(comments.mode.get()).toBe(true);
  });

  test("the bar's Send asks the assistant to send, and goes there", () => {
    const { comments, openAssistant, write } = setup({ phone: true });
    fireEvent.click(screen.getByTestId("title"));
    write("Shorter");
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(comments.sendRequested.get()).toBe(true);
    expect(openAssistant).toHaveBeenCalledTimes(1);
  });

  describe("long-press", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const press = (element: Element, ms: number) => {
      fireEvent.pointerDown(element, { pointerType: "touch" });
      act(() => {
        jest.advanceTimersByTime(ms);
      });
      fireEvent.pointerUp(element, { pointerType: "touch" });
      fireEvent.click(element);
    };

    test("turns the mode on with the box open, and does not also tap", () => {
      const { comments, pressed, box } = setup({ phone: true, on: false });
      press(screen.getByTestId("title"), 600);
      expect(comments.mode.get()).toBe(true);
      expect(box()).not.toBeNull();
      expect(pressed).toEqual([]);
    });

    test("a short press is a tap", () => {
      const { comments, pressed } = setup({ phone: true, on: false });
      press(screen.getByTestId("title"), 200);
      expect(comments.mode.get()).toBe(false);
      expect(pressed).toEqual(["title"]);
    });

    test("while the Assistant's Select is on, it turns Select off and stays on", () => {
      const { comments, box, select } = setup({
        phone: true,
        on: false,
        selecting: true,
      });
      press(screen.getByTestId("title"), 600);
      expect(select.selecting).toBe(false);
      expect(comments.mode.get()).toBe(true);
      expect(box()).not.toBeNull();
    });

    test("not in a text input, where a long-press selects text", () => {
      const { comments } = setup({ phone: true, on: false });
      press(screen.getByTestId("title-input"), 600);
      expect(comments.mode.get()).toBe(false);
    });
  });
});

describe("without an assistant", () => {
  test("there is no comment mode, and a long-press is a long-press", () => {
    jest.useFakeTimers();
    const comments = createComments(createCommentStore(null, "test"));
    const pressed: string[] = [];
    render(
      <Portal>
        <CommentsProvider value={comments} enabled={false}>
          <CommentMode phone />
          <div
            {...commentTargetAttributes(TITLE)}
            data-testid="title"
            onClick={() => pressed.push("title")}
          >
            Title
          </div>
        </CommentsProvider>
      </Portal>,
    );
    const title = screen.getByTestId("title");
    fireEvent.pointerDown(title, { pointerType: "touch" });
    act(() => {
      jest.advanceTimersByTime(600);
    });
    fireEvent.pointerUp(title, { pointerType: "touch" });
    fireEvent.click(title);
    jest.useRealTimers();
    expect(comments.mode.get()).toBe(false);
    expect(pressed).toEqual(["title"]);
  });
});

describe("going to a target", () => {
  test("flashing it twice leaves its own outline when done", () => {
    jest.useFakeTimers();
    const element = document.createElement("div");
    element.style.outline = "1px solid red";
    element.setAttribute("data-val-comment-target", "field:x");
    element.scrollIntoView = () => {};
    document.body.appendChild(element);
    flashCommentTarget(document, "field:x");
    act(() => {
      jest.advanceTimersByTime(300);
    });
    flashCommentTarget(document, "field:x");
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    jest.useRealTimers();
    expect(element.style.outline).toBe("1px solid red");
    element.remove();
  });
});

describe("pins", () => {
  test("a comment renders the pin of its target and no other", () => {
    const comments = createComments(createCommentStore(null, "test"));
    const renders: string[] = [];
    const count = (id: string) => () => renders.push(id);
    render(
      <CommentsProvider value={comments}>
        <Profiler id="title" onRender={count("title")}>
          <CommentPin target={TITLE} />
        </Profiler>
        <Profiler id="body" onRender={count("body")}>
          <CommentPin target={BODY} />
        </Profiler>
      </CommentsProvider>,
    );
    renders.length = 0;
    act(() => {
      comments.store.add("Shorter", [TITLE]);
    });
    expect(renders).toEqual(["title"]);
    expect(screen.getByTitle("Comment 1 for the assistant")).not.toBeNull();
  });

  test("turning the mode on renders no pin", () => {
    const comments = createComments(createCommentStore(null, "test"));
    comments.store.add("Shorter", [TITLE]);
    const renders: string[] = [];
    render(
      <Portal>
        <CommentsProvider value={comments}>
          <CommentMode />
          <Profiler id="title" onRender={() => renders.push("title")}>
            <CommentPin target={TITLE} />
          </Profiler>
        </CommentsProvider>
      </Portal>,
    );
    renders.length = 0;
    act(() => {
      comments.mode.set(true);
    });
    expect(renders).toEqual([]);
  });
});
