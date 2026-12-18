/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { Internal, type ModuleFilePath } from "@valbuild/core";
import { AIChat, type AIChatHandle } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { CommentsProvider, createComments } from "./comments/CommentsContext";
import { createCommentStore } from "./comments/commentStore";
import type {
  AssistantComment,
  CommentTarget,
} from "./comments/assistantComments";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

const TITLE: CommentTarget = {
  kind: "field",
  path: Internal.joinModuleFilePathAndModulePath(
    "/content/page.val.ts" as ModuleFilePath,
    Internal.patchPathToModulePath(["title"]),
  ),
  label: "Title",
  excerpt: null,
};

function renderChat({ failFirst = false }: { failFirst?: boolean } = {}) {
  const comments = createComments(createCommentStore(null, "test"));
  const chat = createRef<AIChatHandle>();
  let calls = 0;
  /** The comments each send carried. */
  const sent: AssistantComment[][] = [];
  const onSendMessage = jest.fn<
    boolean,
    Parameters<NonNullable<Parameters<typeof AIChat>[0]["onSendMessage"]>>
  >((_content, _attachments, _context, carried) => {
    sent.push([...(carried ?? [])]);
    calls++;
    return !(failFirst && calls === 1);
  });
  render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <CommentsProvider value={comments}>
            <AIChat
              ref={chat}
              isConnected
              authError={false}
              mode="http"
              onSendMessage={onSendMessage}
            />
          </CommentsProvider>
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
  return { comments, onSendMessage, sent, chat };
}

beforeEach(() => {
  // jsdom has no layout; the chat scrolls to the newest message on every change.
  Element.prototype.scrollIntoView = () => {};
});

test("the send button says how many comments go with the message", () => {
  const { comments } = renderChat();
  act(() => {
    comments.store.add("Shorter", [TITLE]);
    comments.store.add("Say what we do", [TITLE]);
  });
  expect(screen.getByText("Send 2 comments")).not.toBeNull();
});

test("a send asked for by the phone's comment bar sends the drafts", () => {
  const { comments, onSendMessage, sent } = renderChat();
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(onSendMessage).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([[{ n: 1, text: "Shorter", targets: [TITLE] }]]);
  expect(comments.store.list()).toEqual([]);
  expect(comments.sendRequested.get()).toBe(false);
});

test("a send asked for with nothing waiting sends nothing", () => {
  const { comments, onSendMessage } = renderChat();
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(onSendMessage).not.toHaveBeenCalled();
  expect(comments.sendRequested.get()).toBe(false);
});

test("a suggestion goes without the tray's comments, and leaves them there", () => {
  const { comments, sent } = renderChat();
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  fireEvent.click(screen.getByText("Fix typos"));
  expect(sent).toEqual([[]]);
  expect(comments.store.list().map((c) => c.text)).toEqual(["Shorter"]);
});

test("a failed message is retried with its own comments, not the tray's", () => {
  const { comments, sent } = renderChat({ failFirst: true });
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(sent).toEqual([[{ n: 1, text: "Shorter", targets: [TITLE] }]]);
  act(() => {
    comments.store.add("For the next message", [TITLE]);
  });
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(sent[1]).toEqual([{ n: 1, text: "Shorter", targets: [TITLE] }]);
  expect(comments.store.list().map((c) => c.text)).toEqual([
    "For the next message",
  ]);
});

test("a queued message shows its comments, and removing it puts them back", () => {
  const { comments, sent, chat } = renderChat();
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(sent).toEqual([]);
  expect(comments.store.list()).toEqual([]);
  expect(screen.getByText("1 comment")).not.toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Remove from the queue" }),
  );
  expect(comments.store.list()).toEqual([
    { n: 1, text: "Shorter", targets: [TITLE] },
  ]);
});

test("a chat's numbers continue above its sent comments when its drafts load after its messages", () => {
  const { comments, chat } = renderChat();
  act(() =>
    chat.current?.loadMessages([
      {
        id: "u1",
        role: "user",
        content: "Fix these",
        status: "complete",
        comments: [{ n: 5, text: "Shorter", targets: [TITLE] }],
      },
    ]),
  );
  // The surface shows the chat's drafts after the chat has its messages.
  act(() => comments.store.setChat("opened-chat"));
  let n: number | "full" = "full";
  act(() => {
    n = comments.store.add("Next", [TITLE]);
  });
  expect(n).toBe(6);
});

test("retrying a failed answer asks again with the question's comments", () => {
  const { sent, chat } = renderChat();
  act(() =>
    chat.current?.loadMessages([
      {
        id: "u1",
        role: "user",
        content: "Tidy up",
        status: "complete",
        comments: [{ n: 1, text: "Shorter", targets: [TITLE] }],
      },
      {
        id: "a1",
        role: "assistant",
        content: "",
        status: "error",
        error: "Overloaded",
      },
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(sent).toEqual([[{ n: 1, text: "Shorter", targets: [TITLE] }]]);
});

test("a queued message's comments go back on the tray when the chat closes", () => {
  const comments = createComments(createCommentStore(null, "test"));
  const chat = createRef<AIChatHandle>();
  const { unmount } = render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <CommentsProvider value={comments}>
            <AIChat
              ref={chat}
              isConnected
              authError={false}
              mode="http"
              onSendMessage={() => true}
            />
          </CommentsProvider>
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(comments.store.list()).toEqual([]);
  unmount();
  expect(comments.store.list()).toEqual([
    { n: 1, text: "Shorter", targets: [TITLE] },
  ]);
});

test("while the assistant answers, waiting comments can still be sent", () => {
  const { comments, chat } = renderChat();
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  expect(screen.getByText("Send 1 comment")).not.toBeNull();
});

test("a failed send's comments go back on the tray when the chat closes", () => {
  const comments = createComments(createCommentStore(null, "test"));
  const { unmount } = render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <CommentsProvider value={comments}>
            <AIChat
              isConnected
              authError={false}
              mode="http"
              onSendMessage={() => false}
            />
          </CommentsProvider>
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(comments.store.list()).toEqual([]);
  unmount();
  expect(comments.store.list()).toEqual([
    { n: 1, text: "Shorter", targets: [TITLE] },
  ]);
});
