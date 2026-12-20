/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { AIChat, type ChatMessage } from "./AIChat";
import { TooltipProvider } from "./designSystem/tooltip";
import { ValPortalProvider } from "./ValPortalProvider";
import { ValThemeProvider } from "./ValThemeProvider";
import { threadView } from "../hooks/useThreadInChat";
import type {
  ConversationThread,
  ProposalFacts,
} from "../hooks/conversationThread";
import type { ChatThreadView } from "./AIChatThread";

// ESM-only, which this jest setup does not transform; the markdown is not
// what is under test.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: string }) => <p>{children}</p>,
}));

/**
 * A conversation carried on from the setup on val.build, in the chat: the
 * brief as the person's first message, once; the setup's progress lines
 * under it, each change a button that puts its words in the composer; the
 * earlier sessions in the chat's own style; and where the site went live.
 */

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});

const CODE = "11111111-1111-4111-8111-111111111111";
const CONTENT = "22222222-2222-4222-8222-222222222222";
const BRIEF = "A site for my bakery in Bergen";

function thread(segments: ConversationThread["segments"]): ConversationThread {
  return {
    setup: {
      id: "setup-1",
      brief: BRIEF,
      picture: {
        name: "bakery.png",
        dataUrl: "data:image/png;base64,iVBORw0KGgo=",
      },
      summary: "A bakery",
      features: [],
      progress: [
        {
          kind: "name",
          text: "Calling it Bergen Bakery",
          change: { label: "Rename", say: "Call the site " },
          name: "Bergen Bakery",
          applied: true,
          reason: null,
        },
        {
          kind: "look",
          text: "Warm colours, from your picture",
          change: { label: "Change", say: "Change the colours to " },
          swatches: ["#fff8f0", "#b5542c", "#2c6cb5"],
          applied: true,
          reason: null,
        },
        {
          kind: "building",
          text: "Building your site",
          change: null,
          proposal: "p1",
          status: "building",
          reason: null,
        },
      ],
      proposal: { name: "p1", status: "building", reason: null, removing: [] },
      card: null,
      firstVersion: null,
    },
    segments,
  };
}

const CODE_SESSION: ChatMessage[] = [
  { id: "u1", role: "user", content: BRIEF, status: "complete" },
  {
    id: "a1",
    role: "assistant",
    content: "I made it warm, and left out the blog.",
    status: "complete",
  },
];

function show(
  view: ChatThreadView | null,
  initialMessages: ChatMessage[] = [],
) {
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
            initialMessages={initialMessages}
            thread={view}
          />
        </TooltipProvider>
      </ValPortalProvider>
    </ValThemeProvider>,
  );
}

function view(
  segments: ConversationThread["segments"],
  phase: "code" | "content",
  facts: ProposalFacts | null = { built: false, published: false },
) {
  return threadView(
    thread(segments),
    phase,
    () => ({ kind: "ready", list: CODE_SESSION }),
    facts,
    {
      url: "https://f3a9c21.valstart.dev",
      domainsUrl: "https://admin.val.build/~/acme/bakery/domains",
    },
  );
}

test("while building: the brief once, with its picture, and the progress under it", () => {
  // The live session starts with the brief the Studio sent for the person.
  show(view([{ phase: "code", sessionId: CODE }], "code"), [CODE_SESSION[0]]);
  expect(screen.getAllByText(BRIEF)).toHaveLength(1);
  expect(screen.getByAltText("bakery.png")).toBeTruthy();
  const progress = screen.getByRole("list", { name: "What was set up" });
  const rows = within(progress).getAllByRole("listitem");
  expect(rows.map((row) => row.getAttribute("data-state"))).toEqual([
    "done",
    "done",
    "working",
  ]);
  expect(within(rows[2]).getByText("In progress:")).toBeTruthy();
  // No welcome, and no suggestions: the assistant is answering the brief.
  expect(screen.queryByTestId("ai-thread-welcome")).toBe(null);
  expect(screen.queryByText("How can I help?")).toBe(null);
});

test("a change puts its words in the composer, for the person to finish", () => {
  show(view([], "code"));
  fireEvent.click(screen.getByRole("button", { name: "Rename" }));
  const composer = document.querySelector(".val-chat-editor-content");
  expect(composer?.textContent).toBe("Call the site ");
});

test("after code mode: the code session above, in the same style, and the brief still once", () => {
  show(
    view(
      [
        { phase: "code", sessionId: CODE },
        { phase: "content", sessionId: CONTENT },
      ],
      "content",
      { built: true, published: true },
    ),
  );
  expect(screen.getAllByText(BRIEF)).toHaveLength(1);
  expect(
    screen.getByText("I made it warm, and left out the blog."),
  ).toBeTruthy();
  // Published, once: where the site is served, and the way to a domain of
  // its own -- the project's domain setting, not the settings page.
  const published = screen.getByTestId("ai-thread-published");
  expect(
    within(published)
      .getByRole("link", { name: "f3a9c21.valstart.dev" })
      .getAttribute("href"),
  ).toBe("https://f3a9c21.valstart.dev");
  expect(
    within(published)
      .getByRole("link", { name: "Connect your own domain" })
      .getAttribute("href"),
  ).toBe("https://admin.val.build/~/acme/bakery/domains");
  expect(screen.getAllByTestId("ai-thread-published")).toHaveLength(1);
  expect(screen.getByRole("separator", { name: "Content" })).toBeTruthy();
});

test("an earlier part that could not be read offers Try again", () => {
  const onRetry = jest.fn();
  show(
    threadView(
      thread([{ phase: "code", sessionId: CODE }]),
      "content",
      () => ({ kind: "failed", onRetry }),
      null,
      { url: null, domainsUrl: null },
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("no thread: the ordinary empty state", () => {
  show(null);
  expect(screen.getByText("How can I help?")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "What was set up" })).toBe(null);
});
