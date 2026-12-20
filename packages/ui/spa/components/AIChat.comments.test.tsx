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
import { createCommentStore, NEW_CHAT } from "./comments/commentStore";
import {
  commentTargetKey,
  type AssistantComment,
  type CommentTarget,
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

function renderChat({
  failFirst = false,
  steer = false,
  session = "test",
}: { failFirst?: boolean; steer?: boolean; session?: string | null } = {}) {
  const comments = createComments(
    createCommentStore(null, session ?? NEW_CHAT),
  );
  /** The ids of what was steered into a running turn. */
  const steerIds: string[] = [];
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
  const tree = (currentSessionId: string | null) => (
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <CommentsProvider value={comments}>
            <AIChat
              ref={chat}
              currentSessionId={currentSessionId}
              onCancel={() => {}}
              isConnected
              authError={false}
              mode="http"
              onSendMessage={onSendMessage}
              onSteerMessage={
                steer
                  ? (_content, _attachments, _context, steerId) => {
                      steerIds.push(steerId);
                      return true;
                    }
                  : undefined
              }
            />
          </CommentsProvider>
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>
  );
  const view = render(tree(session));
  /**
   * Another chat on screen, as `useAI` does it: the transcript cleared, the
   * tray moved (`onSessionBorn` / `onSessionCleared`) and the session
   * changed, in one go.
   */
  const switchChat = (next: string | null) =>
    act(() => {
      chat.current?.clearMessages();
      comments.store.setChat(next ?? NEW_CHAT);
      view.rerender(tree(next));
    });
  return { comments, onSendMessage, sent, chat, steerIds, switchChat };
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
  const { comments, chat } = renderChat({ session: "opened-chat" });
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

const TITLE_KEY = commentTargetKey(TITLE);

test("a waiting message's comments keep their pins, and leave once it is sent", () => {
  const { comments, sent, chat } = renderChat();
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([1]);
  act(() => chat.current?.completeAssistantMessage("m1"));
  expect(sent).toEqual([[{ n: 1, text: "Shorter", targets: [TITLE] }]]);
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([]);
});

test("a failed send keeps its comments' pins until it is retried", () => {
  const { comments } = renderChat({ failFirst: true });
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([1]);
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([]);
});

test("a steer's comments leave once it is read in its turn", () => {
  const { comments, chat, steerIds } = renderChat({ steer: true });
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(steerIds).toHaveLength(1);
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([1]);
  act(() => chat.current?.steerStatus(steerIds[0], "accepted"));
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([1]);
  act(() => chat.current?.steerStatus(steerIds[0], "delivered"));
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([]);
});

test("a failed send's comments go back to their own chat, wherever the tray is", () => {
  const comments = createComments(createCommentStore(null, "chat-a"));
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
  act(() => comments.store.setChat("chat-b"));
  unmount();
  expect(comments.store.list()).toEqual([]);
  act(() => comments.store.setChat("chat-a"));
  expect(comments.store.list().map((c) => c.text)).toEqual(["Shorter"]);
});

test("a new chat's numbers start again, whatever the chat before it sent", () => {
  const { comments, chat, switchChat } = renderChat({ session: "chat-x" });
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
  switchChat(null);
  let n: number | "full" = "full";
  act(() => {
    n = comments.store.add("First", [TITLE]);
  });
  expect(n).toBe(1);
});

test("a steer the server accepted and did not read keeps its comments", () => {
  const { comments, chat, steerIds } = renderChat({ steer: true });
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  act(() => chat.current?.steerStatus(steerIds[0], "accepted"));
  // Stopped before it was read: it waits in the queue, for the person.
  fireEvent.click(screen.getByRole("button", { name: "Stop generating" }));
  act(() => chat.current?.completeAssistantMessage("m1", { stopped: true }));
  fireEvent.click(
    screen.getByRole("button", { name: "Remove from the queue" }),
  );
  expect(comments.store.list().map((c) => c.text)).toEqual(["Shorter"]);
});

test("a failed send's comments go back on the tray when another chat opens", () => {
  const { comments, switchChat } = renderChat({
    failFirst: true,
    session: null,
  });
  act(() => {
    comments.store.add("Shorter", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  expect(comments.store.numbersAt(TITLE_KEY)).toEqual([1]);
  switchChat("older-chat");
  switchChat(null);
  expect(comments.store.list().map((c) => c.text)).toEqual(["Shorter"]);
});

test("a page closing puts back what was waiting, and not what the server has", () => {
  const { comments, chat, steerIds } = renderChat({ steer: true });
  act(() => chat.current?.startAssistantMessage("m1"));
  act(() => {
    comments.store.add("Sent", [TITLE]);
  });
  act(() => {
    comments.sendRequested.set(true);
  });
  act(() => chat.current?.steerStatus(steerIds[0], "accepted"));
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  // The server has the steer: its comments are not drafts again.
  expect(comments.store.list()).toEqual([]);
});
