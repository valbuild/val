/**
 * @jest-environment jsdom
 */
import { act, render, screen } from "@testing-library/react";
import { Internal, type ModuleFilePath } from "@valbuild/core";
import { AIChat } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { CommentsProvider, createComments } from "./comments/CommentsContext";
import { createCommentStore, takeComments } from "./comments/commentStore";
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

function renderChat() {
  const comments = createComments(createCommentStore(null, "test"));
  /** What each send carried, taken as `useAI` takes it. */
  const sent: AssistantComment[][] = [];
  const onSendMessage = jest.fn<
    boolean,
    Parameters<NonNullable<Parameters<typeof AIChat>[0]["onSendMessage"]>>
  >((_content, _attachments, context) => {
    sent.push(takeComments(context, comments.store));
    return true;
  });
  render(
    <ValThemeProvider theme="dark" setTheme={() => {}} config={undefined}>
      <ValPortalProvider>
        <TooltipProvider>
          <CommentsProvider value={comments}>
            <AIChat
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
  return { comments, onSendMessage, sent };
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
