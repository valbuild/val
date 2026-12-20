import type { Meta, StoryObj } from "@storybook/react";
import { useEffect, useRef } from "react";
import {
  AIChat,
  AIChatHandle,
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  ChatMessage,
} from "./AIChat";
import { endTurn, reportOutputTokens, startTurn } from "./aiTurnStats";
import type { AICredits } from "./aiCreditsModel";
import { transcriptToChatMessages } from "../hooks/transcriptMessages";

const meta: Meta<typeof AIChat> = {
  title: "Components/AIChat",
  component: AIChat,
  parameters: {
    layout: "fullscreen",
  },
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="h-[600px] w-full max-w-2xl mx-auto border border-border-primary rounded-lg overflow-hidden">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof AIChat>;

// ---------------------------------------------------------------------------
// 1. Empty — shows greeting + suggestion chips
// ---------------------------------------------------------------------------

export const Empty: Story = {
  args: {
    onSendMessage: (content) => {
      console.log("Send:", content);
      return true;
    },
  },
};

export const CustomSuggestions: Story = {
  args: {
    suggestions: [
      "Update the blog title",
      "Translate to Norwegian",
      "Fix validation errors",
      "Generate a summary",
    ],
    onSendMessage: (content) => {
      console.log("Send:", content);
      return true;
    },
  },
};

// ---------------------------------------------------------------------------
// 2. With conversation — pre-populated via initialMessages
// ---------------------------------------------------------------------------

const conversationMessages: ChatMessage[] = [
  {
    id: "msg-1",
    role: "user",
    content: "Can you summarize the recent changes?",
    status: "complete",
  },
  {
    id: "msg-2",
    role: "assistant",
    content:
      "Here's a summary of the recent changes:\n\n" +
      "1. **Schema updates** — The `blog` schema was extended with a new `author` field\n" +
      "2. **Content fixes** — Three validation errors in `/content/posts` were resolved\n" +
      "3. **New module** — Added `events.val.ts` with a rich-text description field\n\n" +
      "Would you like me to go into more detail on any of these?",
    status: "complete",
  },
  {
    id: "msg-3",
    role: "user",
    content: "Tell me more about the schema updates",
    status: "complete",
  },
  {
    id: "msg-4",
    role: "assistant",
    content:
      "The `blog` schema in `content/posts.val.ts` was updated with:\n\n" +
      "```typescript\ns.object({\n  title: s.string(),\n  author: s.object({\n    name: s.string(),\n    avatar: s.image(),\n  }),\n  body: s.richtext(),\n})\n```\n\n" +
      "The new `author` field is an object containing a `name` (string) and an `avatar` (image). " +
      "All existing content has been migrated — no manual changes needed.",
    status: "complete",
  },
];

export const WithConversation: Story = {
  args: {
    initialMessages: conversationMessages,
    onSendMessage: (content) => {
      console.log("Send:", content);
      return true;
    },
  },
};

// ---------------------------------------------------------------------------
// 3. Streaming — simulates token-append arriving over time
// ---------------------------------------------------------------------------

const STREAMING_TEXT =
  "Let me analyze that for you.\n\n" +
  "The content module at `/content/authors.val.ts` defines the following schema:\n\n" +
  "```typescript\nexport const authors = val.content(\n" +
  '  "/content/authors",\n' +
  "  s.array(\n" +
  "    s.object({\n" +
  "      name: s.string(),\n" +
  "      role: s.string(),\n" +
  "      bio: s.richtext(),\n" +
  "    })\n" +
  "  )\n" +
  ");\n```\n\n" +
  "This schema supports:\n" +
  "- **name** — plain text string for the author's display name\n" +
  "- **role** — their role or title\n" +
  "- **bio** — rich text content with full formatting support\n\n" +
  "The array wrapper means you can have multiple authors. Each author entry will be validated against this shape.";

export const Streaming: Story = {
  render: () => <AutoStartStreamingDemo />,
};

function AutoStartStreamingDemo() {
  const chatRef = useRef<AIChatHandle>(null);

  useEffect(() => {
    if (!chatRef.current) return;

    const assistantId = "auto-stream-1";
    chatRef.current.startAssistantMessage(assistantId);

    let idx = 0;
    const interval = setInterval(() => {
      if (!chatRef.current) return;
      const chunkSize = 2 + Math.floor(Math.random() * 3);
      const chunk = STREAMING_TEXT.slice(idx, idx + chunkSize);
      if (chunk) {
        chatRef.current.appendAssistantChunk(assistantId, chunk);
        idx += chunkSize;
      } else {
        chatRef.current.completeAssistantMessage(assistantId);
        clearInterval(interval);
      }
    }, 30);

    return () => clearInterval(interval);
  }, []);

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[
        {
          id: "auto-stream-user-1",
          role: "user",
          content: "Explain the authors schema",
          status: "complete",
        },
      ]}
    />
  );
}

/**
 * Streaming with a stop control. The send button becomes a stop button for as
 * long as the assistant is talking — the two are never both available, and one
 * of them is always the thing you want.
 */
export const StreamingCancellable: Story = {
  render: () => <CancellableStreamingDemo />,
};

function CancellableStreamingDemo() {
  const chatRef = useRef<AIChatHandle>(null);
  // A ref, not state: making this a dependency re-ran the effect on stop, which
  // started a second assistant message and left an empty bubble streaming
  // forever — the opposite of what the story is meant to show.
  const stoppedRef = useRef(false);

  useEffect(() => {
    if (!chatRef.current) return;
    const assistantId = "cancellable-1";
    chatRef.current.startAssistantMessage(assistantId);
    let idx = 0;
    const interval = setInterval(() => {
      if (!chatRef.current || stoppedRef.current) return;
      const chunk = STREAMING_TEXT.slice(idx, idx + 3);
      if (chunk) {
        chatRef.current.appendAssistantChunk(assistantId, chunk);
        idx += 3;
      } else {
        chatRef.current.completeAssistantMessage(assistantId);
        clearInterval(interval);
      }
    }, 60);
    return () => clearInterval(interval);
  }, []);

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      onCancel={() => {
        stoppedRef.current = true;
        // What arriving `ai_cancelled` does: settle as complete, keeping the
        // partial text — a stop is not a failure.
        chatRef.current?.completeAssistantMessage("cancellable-1");
      }}
      initialMessages={[
        {
          id: "cancellable-user-1",
          role: "user",
          content: "Rewrite every page in a friendlier tone",
          status: "complete",
        },
      ]}
    />
  );
}

/**
 * An error the user can act on. The link comes from the server, which is the
 * only side that knows the admin URL for this org and project — so a new reason
 * to send someone to admin needs no Studio release.
 */
export const ErrorWithAction: Story = {
  args: {
    isConnected: true,
    authError: false,
    mode: "http",
    initialMessages: [
      {
        id: "action-user-1",
        role: "user",
        content: "Rewrite the hero heading",
        status: "complete",
      },
      {
        id: "action-assistant-1",
        role: "assistant",
        content: "",
        status: "error",
        error:
          "Claude Opus 5 is not available: no Anthropic key is set up. Add one in admin to use it — AI runs on your own key.",
        errorCode: "provider_not_configured",
        errorAction: {
          label: "Set up your own API key",
          url: "https://admin.val.build/~/acme/marketing-site?tab=ai#ai-keys",
        },
      },
    ],
  },
};

/**
 * The condition people hit most, with the details a developer needs to act on
 * it. Out of credit arrives as a 400 from Anthropic, so the message has to say
 * what it is — "waiting will not clear it" is the part that saves someone
 * refreshing for ten minutes.
 */
export const ErrorWithDetails: Story = {
  args: {
    isConnected: true,
    authError: false,
    mode: "http",
    initialMessages: [
      {
        id: "details-user-1",
        role: "user",
        content: "Summarise the changes",
        status: "complete",
      },
      {
        id: "details-assistant-1",
        role: "assistant",
        content: "",
        status: "error",
        error:
          'Your key for this project "Created by Fredrik Ekholdt at 1 Sep 2026": The Anthropic account behind this key is out of credit or over its quota. Top it up or raise the limit at Anthropic — waiting will not clear it.',
        errorCode: "byok_no_credit",
        errorAction: {
          label: "Set up your own API key",
          url: "https://admin.val.build/~/acme/marketing-site?tab=ai#ai-keys",
        },
        errorDetails: [
          "provider: anthropic",
          "status: 400",
          "type: invalid_request_error",
          "request id: req_011CecwMR1kih9QyaJ7ip8ji",
          "message: Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.",
        ].join("\n"),
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// 4. Error — assistant message failed, with retry button
// ---------------------------------------------------------------------------

export const Error: Story = {
  args: {
    initialMessages: [
      {
        id: "err-user-1",
        role: "user",
        content: "Generate a commit message for my changes",
        status: "complete",
      },
      {
        id: "err-assistant-1",
        role: "assistant",
        content: "",
        status: "error",
        error: "Connection lost — the server closed the WebSocket unexpectedly",
      },
    ],
    onSendMessage: (content) => {
      console.log("Retry send:", content);
      return true;
    },
  },
};

export const ErrorAfterPartialResponse: Story = {
  args: {
    initialMessages: [
      {
        id: "errp-user-1",
        role: "user",
        content: "Summarize the content changes",
        status: "complete",
      },
      {
        id: "errp-assistant-1",
        role: "assistant",
        content:
          "Here are the recent content changes:\n\n1. **Blog post updated** — The title was changed from",
        status: "error",
        error: "Stream interrupted — request timed out after 30s",
      },
    ],
    onSendMessage: (content) => {
      console.log("Retry send:", content);
      return true;
    },
  },
};

// ---------------------------------------------------------------------------
// 5. Long markdown — exercises prose rendering
// ---------------------------------------------------------------------------

const LONG_MARKDOWN =
  "# Content Migration Guide\n\n" +
  "## Overview\n\n" +
  "This guide walks through the steps to migrate your content from the legacy format to the new Val schema system.\n\n" +
  "## Prerequisites\n\n" +
  "- Node.js 18 or later\n" +
  "- Access to the Val dashboard\n" +
  "- Your project's `val.config.ts` file\n\n" +
  "## Steps\n\n" +
  "### 1. Install the CLI\n\n" +
  "```bash\nnpx @valbuild/cli init\n```\n\n" +
  "### 2. Define your schema\n\n" +
  "Create a `.val.ts` file for each content module:\n\n" +
  "```typescript\nimport { s, val } from '@valbuild/core';\n\n" +
  "export const blogPosts = val.content(\n" +
  '  "/content/blog",\n' +
  "  s.array(\n" +
  "    s.object({\n" +
  "      title: s.string().min(1).max(200),\n" +
  "      slug: s.string(),\n" +
  "      publishedAt: s.string(),\n" +
  "      excerpt: s.string().optional(),\n" +
  "      body: s.richtext(),\n" +
  "      tags: s.array(s.string()),\n" +
  "      coverImage: s.image().optional(),\n" +
  "    })\n" +
  "  )\n" +
  ");\n```\n\n" +
  "### 3. Run the migration\n\n" +
  "```bash\nnpx @valbuild/cli migrate --dry-run\n```\n\n" +
  "> **Note:** Always use `--dry-run` first to preview changes before applying them.\n\n" +
  "### 4. Verify\n\n" +
  "Check that all content validates against the new schema:\n\n" +
  "| Status | Count | Description |\n" +
  "|--------|-------|-------------|\n" +
  "| ✅ Valid | 42 | Content matches schema |\n" +
  "| ⚠️ Warning | 3 | Optional fields missing |\n" +
  "| ❌ Error | 0 | No errors found |\n\n" +
  "## Troubleshooting\n\n" +
  "If you encounter `SchemaError: unexpected field`, make sure your content files don't contain extra properties " +
  "not defined in the schema. You can use `s.record(s.unknown())` as a temporary escape hatch while migrating.\n\n" +
  "---\n\n" +
  "*Last updated: March 2026*";

export const LongMarkdown: Story = {
  args: {
    initialMessages: [
      {
        id: "md-user-1",
        role: "user",
        content: "Write a content migration guide",
        status: "complete",
      },
      {
        id: "md-assistant-1",
        role: "assistant",
        content: LONG_MARKDOWN,
        status: "complete",
      },
    ],
    onSendMessage: (content) => {
      console.log("Send:", content);
      return true;
    },
  },
};

// ---------------------------------------------------------------------------
// 6. Interactive — full send → stream → complete cycle
// ---------------------------------------------------------------------------

function InteractiveDemo() {
  const chatRef = useRef<AIChatHandle>(null);

  const handleSend = (): boolean => {
    if (!chatRef.current) return false;

    const assistantId = `interactive-${Date.now()}`;
    chatRef.current.startAssistantMessage(assistantId);

    const response =
      "Thanks for your message! I've processed your request.\n\n" +
      "Here's what I found:\n" +
      "- Your content is **up to date**\n" +
      "- No validation errors detected\n" +
      "- All patches have been applied successfully\n\n" +
      "Is there anything else I can help with?";

    let idx = 0;
    const interval = setInterval(() => {
      if (!chatRef.current) return;
      const chunkSize = 2 + Math.floor(Math.random() * 3);
      const chunk = response.slice(idx, idx + chunkSize);
      if (chunk) {
        chatRef.current.appendAssistantChunk(assistantId, chunk);
        idx += chunkSize;
      } else {
        chatRef.current.completeAssistantMessage(assistantId);
        clearInterval(interval);
      }
    }, 30);
    return true;
  };

  return (
    <AIChat
      ref={chatRef}
      onSendMessage={handleSend}
      isConnected={true}
      authError={false}
      mode="http"
    />
  );
}

export const Interactive: Story = {
  render: () => <InteractiveDemo />,
};

// ---------------------------------------------------------------------------
// 7. ask_user_question — interactive question card
// ---------------------------------------------------------------------------

type AskQuestionDemoProps = {
  userPrompt: string;
  questions: AskUserQuestionItem[];
};

function AskQuestionDemo({ userPrompt, questions }: AskQuestionDemoProps) {
  const chatRef = useRef<AIChatHandle>(null);
  const messageIdRef = useRef<string | null>(null);
  const toolCallIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!chatRef.current) return;
    const messageId = `ask-msg-${Date.now()}`;
    const toolCallId = `ask-tc-${Date.now()}`;
    messageIdRef.current = messageId;
    toolCallIdRef.current = toolCallId;
    chatRef.current.startAssistantMessage(messageId);
    chatRef.current.addToolCall(
      messageId,
      toolCallId,
      "ask_user_question",
      questions,
    );
  }, [questions]);

  const handleAnswer = (
    _toolCallId: string,
    answers: AskUserQuestionAnswer[],
  ) => {
    const messageId = messageIdRef.current;
    if (!messageId || !chatRef.current) return;
    const summary = answers
      .map((a, qi) => {
        const labels = a.selectedOptions
          .map((idx) => questions[qi]?.options[idx]?.label)
          .filter((l): l is string => Boolean(l));
        const parts = [...labels];
        if (a.customAnswer) parts.push(`"${a.customAnswer}"`);
        return `- ${a.question} → ${parts.join(", ") || "(no answer)"}`;
      })
      .join("\n");
    chatRef.current.appendAssistantChunk(
      messageId,
      `\nThanks! Here's what I'll do based on your answers:\n${summary}\n`,
    );
    chatRef.current.completeAssistantMessage(messageId);
  };

  const handleCancel = () => {
    const messageId = messageIdRef.current;
    if (!messageId || !chatRef.current) return;
    chatRef.current.appendAssistantChunk(
      messageId,
      `\nNo problem — let me know if you change your mind.\n`,
    );
    chatRef.current.completeAssistantMessage(messageId);
  };

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[
        {
          id: "ask-user-1",
          role: "user",
          content: userPrompt,
          status: "complete",
        },
      ]}
      onAnswerToolQuestions={handleAnswer}
      onCancelToolQuestion={handleCancel}
    />
  );
}

export const AskQuestionSingleSelect: Story = {
  render: () => (
    <AskQuestionDemo
      userPrompt="Update the title"
      questions={[
        {
          question: "Which page should I update?",
          header: "Which page?",
          options: [
            { label: "Home", description: "/" },
            { label: "About", description: "/about" },
            { label: "Contact", description: "/contact" },
          ],
        },
      ]}
    />
  ),
};

export const AskQuestionMultiSelect: Story = {
  render: () => (
    <AskQuestionDemo
      userPrompt="Update which sections of the homepage?"
      questions={[
        {
          question: "Which sections should I update?",
          header: "Sections",
          multiSelect: true,
          options: [
            { label: "Hero", description: "The top banner" },
            { label: "Features", description: "Three-column features grid" },
            { label: "Testimonials", description: "Customer quotes" },
            { label: "Footer" },
          ],
        },
      ]}
    />
  ),
};

export const AskQuestionMultipleQuestions: Story = {
  render: () => (
    <AskQuestionDemo
      userPrompt="Update the title and the publish date on the latest blog post"
      questions={[
        {
          question: "Which blog post?",
          header: "Post",
          options: [
            { label: "Welcome to our blog" },
            { label: "Shipping notes #42" },
            { label: "Q1 retrospective" },
          ],
        },
        {
          question: "What should the new title be?",
          header: "New title",
          options: [
            { label: "Keep current title" },
            { label: "Auto-generate from body" },
          ],
        },
        {
          question: "When should it be published?",
          header: "Publish date",
          options: [
            { label: "Today" },
            { label: "Tomorrow" },
            { label: "Next Monday" },
          ],
        },
      ]}
    />
  ),
};

export const AskQuestionWithDefaults: Story = {
  render: () => (
    <AskQuestionDemo
      userPrompt="Should I publish the draft?"
      questions={[
        {
          question: "Publish to which environment?",
          header: "Environment",
          options: [
            { label: "Preview", description: "Visible only to editors" },
            { label: "Production", description: "Visible to all visitors" },
          ],
          defaults: [0],
        },
      ]}
    />
  ),
};

export const AskQuestionAnswered: Story = {
  args: {
    initialMessages: [
      {
        id: "answered-user-1",
        role: "user",
        content: "Update the title",
        status: "complete",
      },
      {
        id: "answered-assistant-1",
        role: "assistant",
        content: "Got it — updating the About page title.",
        status: "complete",
        toolActivities: [
          {
            toolCallId: "answered-tc-1",
            name: "ask_user_question",
            status: "complete",
            questions: [
              {
                question: "Which page should I update?",
                header: "Which page?",
                options: [
                  { label: "Home" },
                  { label: "About" },
                  { label: "Contact" },
                ],
              },
            ],
            answers: [
              {
                question: "Which page should I update?",
                selectedOptions: [1],
                customAnswer: null,
              },
            ],
          },
        ],
      },
    ],
  },
};

export const AskQuestionCancelled: Story = {
  args: {
    initialMessages: [
      {
        id: "cancelled-user-1",
        role: "user",
        content: "Update the title",
        status: "complete",
      },
      {
        id: "cancelled-assistant-1",
        role: "assistant",
        content:
          "No problem — let me know which page you want to update and I'll get to it.",
        status: "complete",
        toolActivities: [
          {
            toolCallId: "cancelled-tc-1",
            name: "ask_user_question",
            status: "error",
            cancelled: true,
            questions: [
              {
                question: "Which page should I update?",
                header: "Which page?",
                options: [
                  { label: "Home" },
                  { label: "About" },
                  { label: "Contact" },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// 8. Tool calls — a row of their own, above the answer
// ---------------------------------------------------------------------------

const TOOL_RUN: ChatMessage["toolActivities"] = [
  {
    toolCallId: "tools-tc-1",
    name: "get_current_context",
    status: "complete",
  },
  { toolCallId: "tools-tc-2", name: "get_all_schema", status: "complete" },
  { toolCallId: "tools-tc-3", name: "search_content", status: "complete" },
  { toolCallId: "tools-tc-4", name: "get_source", status: "complete" },
  { toolCallId: "tools-tc-5", name: "create_patch", status: "complete" },
];

/** The turn is over: the row collapses to a count, openable if you care. */
export const ToolsCollapsed: Story = {
  args: {
    initialMessages: [
      {
        id: "tools-user-1",
        role: "user",
        content: "Change the hero title on the front page to something shorter",
        status: "complete",
      },
      {
        id: "tools-assistant-1",
        role: "assistant",
        content:
          "Done — the hero title on `/content/frontpage.val.ts` is now " +
          "**Build faster**, down from *Build your content faster than ever " +
          "before*.\n\nThe change is a draft; publish it when you are happy " +
          "with it.",
        status: "complete",
        toolActivities: TOOL_RUN,
      },
    ],
  },
};

/**
 * A long tool name, in a panel as narrow as the shell's own.
 *
 * The shape that caught the overflow: Radix sizes a scroll area's content as a
 * table, and a table is sized to its max-content — so `truncate`, which sets
 * `white-space: nowrap`, grew the row to the full untruncated width and pushed
 * it off to the right instead of clipping it. An unknown tool name is the
 * longest label the row can be given (the client falls back to the raw name),
 * and the assistant panel is the narrowest place it is drawn.
 */
export const ToolsWithALongName: Story = {
  decorators: [
    (Story) => (
      <div className="h-[600px] w-[320px] border border-border-primary rounded-lg overflow-hidden">
        <Story />
      </div>
    ),
  ],
  args: {
    initialMessages: [
      {
        id: "long-tool-user-1",
        role: "user",
        content: "Rewrite the pricing page",
        status: "complete",
      },
      {
        id: "long-tool-assistant-1",
        role: "assistant",
        content: "",
        status: "streaming",
        toolActivities: [
          {
            toolCallId: "long-tc-1",
            name: "get_current_context",
            status: "complete",
          },
          {
            toolCallId: "long-tc-2",
            name: "resolve_route_references_for_module_and_validate",
            status: "pending",
          },
        ],
      },
    ],
  },
};

/** Mid-turn: the row names the tool in flight and shimmers while it runs. */
export const ToolsRunning: Story = {
  args: {
    initialMessages: [
      {
        id: "running-user-1",
        role: "user",
        content: "Change the hero title on the front page to something shorter",
        status: "complete",
      },
      {
        id: "running-assistant-1",
        role: "assistant",
        content: "",
        status: "streaming",
        toolActivities: [
          ...(TOOL_RUN ?? []).slice(0, 3),
          {
            toolCallId: "running-tc-4",
            name: "get_source",
            status: "pending",
          },
        ],
      },
    ],
  },
};

/** Text has started arriving while a later tool call is still running. */
export const ToolsRunningWithText: Story = {
  args: {
    initialMessages: [
      {
        id: "running-text-user-1",
        role: "user",
        content: "Fix the validation errors on the blog posts",
        status: "complete",
      },
      {
        id: "running-text-assistant-1",
        role: "assistant",
        content:
          "I found three posts missing an `author`. Filling them in from the " +
          "editor list now",
        status: "streaming",
        toolActivities: [
          { toolCallId: "rt-tc-1", name: "search_content", status: "complete" },
          { toolCallId: "rt-tc-2", name: "get_source", status: "complete" },
          { toolCallId: "rt-tc-3", name: "create_patch", status: "pending" },
        ],
      },
    ],
  },
};

/** One call failed: the row says so without being opened. */
export const ToolsWithError: Story = {
  args: {
    initialMessages: [
      {
        id: "tool-error-user-1",
        role: "user",
        content: "Add an author to every blog post",
        status: "complete",
      },
      {
        id: "tool-error-assistant-1",
        role: "assistant",
        content:
          "I could not write the change: `/content/posts.val.ts` has no " +
          "`author` field in its schema yet. Add one and I will fill it in.",
        status: "complete",
        toolActivities: [
          { toolCallId: "te-tc-1", name: "get_all_schema", status: "complete" },
          { toolCallId: "te-tc-2", name: "get_source", status: "complete" },
          { toolCallId: "te-tc-3", name: "create_patch", status: "error" },
        ],
      },
    ],
  },
};

/**
 * A call that failed because the assistant got it wrong, and its retry that
 * worked: nothing in it for the person. The row does not count the failure
 * or turn red; opened, the call says it did not work, quietly, with the
 * tool's own words under it.
 */
export const ToolsFailedThenRetried: Story = {
  args: {
    initialMessages: [
      {
        id: "tool-retry-user",
        role: "user",
        content: "Fix the typo in the first blog post's title",
        status: "complete",
      },
      {
        id: "tool-retry-assistant",
        role: "assistant",
        content: 'Fixed: the title now reads "Getting started with Val".',
        status: "complete",
        toolActivities: [
          {
            toolCallId: "tr-1",
            name: "get_source",
            status: "complete",
            detail: "/content/posts.val.ts",
          },
          {
            toolCallId: "tr-2",
            name: "create_patch",
            status: "error",
            detail: "/content/posts.val.ts",
            error:
              'Path "/0/tittle" does not exist in /content/posts.val.ts. ' +
              "Known fields: title, slug, publishedAt, body.",
          },
          {
            toolCallId: "tr-3",
            name: "create_patch",
            status: "complete",
            detail: "/content/posts.val.ts",
          },
        ],
        turnStats: endTurn(startTurn(0), 6_400, { outputTokens: 610 }),
      },
    ],
  },
};

/** Several turns, each with its own tool row, as a session looks scrolled back. */
export const ToolsAcrossTurns: Story = {
  args: {
    initialMessages: [
      {
        id: "across-1",
        role: "user",
        content: "What is on the front page right now?",
        status: "complete",
      },
      {
        id: "across-2",
        role: "assistant",
        content:
          "The front page has a hero, a three-column feature grid and a " +
          "newsletter sign-up.",
        status: "complete",
        toolActivities: [
          { toolCallId: "a-tc-1", name: "get_all_schema", status: "complete" },
          { toolCallId: "a-tc-2", name: "get_source", status: "complete" },
        ],
      },
      {
        id: "across-3",
        role: "user",
        content: "Shorten the hero title",
        status: "complete",
      },
      {
        id: "across-4",
        role: "assistant",
        content: "Done — it now reads **Build faster**.",
        status: "complete",
        toolActivities: TOOL_RUN,
      },
    ],
  },
};

/**
 * A turn driven the way the real session drives it: tool calls arrive one at a
 * time, then the answer streams in under them.
 */
function ToolStreamDemo() {
  const chatRef = useRef<AIChatHandle>(null);

  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const messageId = "tool-stream-msg";
    const timers: ReturnType<typeof setTimeout>[] = [];
    const calls = [
      "get_current_context",
      "get_all_schema",
      "search_content",
      "get_source",
      "create_patch",
    ];
    chat.startAssistantMessage(messageId);
    calls.forEach((name, i) => {
      const toolCallId = `stream-tc-${i}`;
      timers.push(
        setTimeout(() => {
          chat.addToolCall(messageId, toolCallId, name);
        }, i * 1200),
      );
      timers.push(
        setTimeout(
          () => {
            chat.completeToolCall(messageId, toolCallId);
          },
          i * 1200 + 1100,
        ),
      );
    });
    const answer = [
      "Done — the hero title is now ",
      "**Build faster**",
      ", down from the previous six-word version.",
    ];
    const afterTools = calls.length * 1200;
    answer.forEach((chunk, i) => {
      timers.push(
        setTimeout(
          () => {
            chat.appendAssistantChunk(messageId, chunk);
          },
          afterTools + i * 500,
        ),
      );
    });
    timers.push(
      setTimeout(
        () => {
          chat.completeAssistantMessage(messageId);
        },
        afterTools + answer.length * 500,
      ),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[
        {
          id: "tool-stream-user",
          role: "user",
          content:
            "Change the hero title on the front page to something shorter",
          status: "complete",
        },
      ]}
    />
  );
}

export const ToolsStreaming: Story = {
  render: () => <ToolStreamDemo />,
};

// ---------------------------------------------------------------------------
// One turn, in the order it happened: text, tools, text, tools, text
// ---------------------------------------------------------------------------

const INTERLEAVED_ACTIVITIES: ChatMessage["toolActivities"] = [
  {
    toolCallId: "il-1",
    name: "search_code",
    status: "complete",
  },
  {
    toolCallId: "il-2",
    name: "read_file",
    status: "complete",
    detail: "src/components/Header.tsx",
  },
  {
    toolCallId: "il-3",
    name: "request_code_mode",
    status: "complete",
    codeModeRequest: {
      reason: "To make the header stick to the top of the page",
      where: { kind: "proposal", displayName: "Sticky header" },
      state: "on",
    },
  },
  {
    toolCallId: "il-4",
    name: "edit_file",
    status: "complete",
    detail: "src/components/Header.tsx",
  },
  {
    toolCallId: "il-5",
    name: "format_files",
    status: "complete",
  },
  {
    toolCallId: "il-6",
    name: "read_page",
    status: "complete",
  },
];

const INTERLEAVED_TEXT = [
  "Let me find where the header is drawn.",
  "It is in `Header.tsx`. Making it sticky is a change to its styles, so " +
    "I need code mode for this proposal.",
  "Done: the header now sticks to the top of the page as you scroll. " +
    "Have a look in the preview.",
];

/**
 * A turn as Claude Code shows one: the text and thinking as they came, then
 * the tools it ran, then more text, each where it happened. A run of tools is
 * one group, which collapses in place.
 */
export const InterleavedTurn: Story = {
  args: {
    initialMessages: [
      {
        id: "il-user",
        role: "user",
        content: "Make the header sticky",
        status: "complete",
      },
      {
        id: "il-assistant",
        role: "assistant",
        content: INTERLEAVED_TEXT.join(""),
        status: "complete",
        toolActivities: INTERLEAVED_ACTIVITIES,
        parts: [
          { kind: "thinking", text: "Where is the header defined?" },
          { kind: "text", text: INTERLEAVED_TEXT[0] },
          { kind: "tools", toolCallIds: ["il-1"] },
          { kind: "text", text: INTERLEAVED_TEXT[1] },
          { kind: "tools", toolCallIds: ["il-2", "il-3", "il-4", "il-5"] },
          {
            kind: "thinking",
            text: "The edit is formatted. Does the page still render?",
          },
          { kind: "tools", toolCallIds: ["il-6"] },
          { kind: "text", text: INTERLEAVED_TEXT[2] },
        ],
        turnStats: endTurn(startTurn(0), 14_200, { outputTokens: 1_840 }),
      },
    ],
  },
};

const THINKING_TURN: ChatMessage[] = [
  {
    id: "th-user",
    role: "user",
    content: "Make the header sticky",
    status: "complete",
  },
  {
    id: "th-assistant",
    role: "assistant",
    content: INTERLEAVED_TEXT.join(""),
    status: "complete",
    toolActivities: INTERLEAVED_ACTIVITIES,
    parts: [
      {
        kind: "thinking",
        text:
          "The person wants the header to stay at the top while they scroll. " +
          "That is a styling change, not content, so first I need to find where " +
          "the header is rendered. It is probably a component called Header, " +
          "imported from the root layout. I will search the code for it rather " +
          "than guess at the path.",
      },
      { kind: "text", text: INTERLEAVED_TEXT[0] },
      { kind: "tools", toolCallIds: ["il-1"] },
      { kind: "text", text: INTERLEAVED_TEXT[1] },
      { kind: "tools", toolCallIds: ["il-2", "il-3", "il-4", "il-5"] },
      {
        kind: "thinking",
        text:
          "The edit adds `sticky top-0 z-50` to the header's wrapper and a " +
          "background so content does not show through it as it scrolls " +
          "underneath. The file is formatted. Before I say it is done I should " +
          "read the page back and check it still renders, since a broken class " +
          "string or a missing import would only show up there.",
      },
      { kind: "tools", toolCallIds: ["il-6"] },
      { kind: "thinking", text: "It renders." },
      { kind: "text", text: INTERLEAVED_TEXT[2] },
    ],
    turnStats: endTurn(startTurn(0), 14_200, { outputTokens: 1_840 }),
  },
];

/**
 * A finished turn's thinking: each thought on one quiet line where it
 * happened, cut off where the line ends. The "…" is what says there is more,
 * and a click opens it in place. "It renders." fits, so it is not a button.
 */
export const Thinking: Story = {
  args: { initialMessages: THINKING_TURN },
};

/** The same turn with every thought that was cut off opened. */
export const ThinkingOpen: Story = {
  args: { initialMessages: THINKING_TURN },
  play: async ({ canvasElement }) => {
    for (const thought of canvasElement.querySelectorAll(
      'button[data-testid="ai-thought"][aria-expanded="false"]',
    )) {
      if (thought instanceof HTMLElement) thought.click();
    }
  },
};

/**
 * Thinking as it happens: open, streaming in, held to five lines with the
 * newest at the bottom. When the model starts to answer it closes to one line,
 * as in `Thinking`. Loops, so there is always something to look at.
 */
function ThinkingStreamDemo() {
  const chatRef = useRef<AIChatHandle>(null);
  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const thoughtOf = (part: ChatMessage["parts"]) =>
      part?.[0]?.kind === "thinking" ? part[0].text : "";
    const words = (
      thoughtOf(THINKING_TURN[1].parts) +
      "\n\nThe layout imports it once, so one change covers every page."
    ).split(/(?<= )/);
    const run = (round: number) => {
      const id = `th-live-${round}`;
      let at = 0;
      const step = (ms: number, fn: () => void) => {
        at += ms;
        timers.push(setTimeout(fn, at));
      };
      step(0, () => chat.startAssistantMessage(id));
      for (const word of words) {
        step(60, () => chat.appendThinking(id, word));
      }
      step(800, () => chat.appendAssistantChunk(id, INTERLEAVED_TEXT[0]));
      step(400, () => chat.addToolCall(id, `${id}-1`, "search_code"));
      step(900, () => chat.completeToolCall(id, `${id}-1`));
      step(200, () => chat.appendAssistantChunk(id, INTERLEAVED_TEXT[1]));
      step(300, () => chat.completeAssistantMessage(id, { outputTokens: 900 }));
      step(4000, () => run(round + 1));
    };
    run(0);
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[THINKING_TURN[0]]}
    />
  );
}

export const ThinkingStreaming: Story = {
  render: () => <ThinkingStreamDemo />,
};

/** The same turn as it arrives, driven the way `useAI` drives the chat. */
function InterleavedStreamDemo() {
  const chatRef = useRef<AIChatHandle>(null);
  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const id = "il-stream";
    const steps: (() => void)[] = [
      () => chat.startAssistantMessage(id),
      () => chat.appendThinking(id, "Where is the header defined?"),
      () => chat.appendAssistantChunk(id, INTERLEAVED_TEXT[0]),
      () => chat.addToolCall(id, "il-1", "search_code"),
      () => chat.completeToolCall(id, "il-1"),
      () => chat.appendAssistantChunk(id, INTERLEAVED_TEXT[1]),
      () =>
        chat.addToolCall(
          id,
          "il-2",
          "read_file",
          undefined,
          "src/components/Header.tsx",
        ),
      () => chat.completeToolCall(id, "il-2"),
      () =>
        chat.addToolCall(
          id,
          "il-4",
          "edit_file",
          undefined,
          "src/components/Header.tsx",
        ),
      () => chat.completeToolCall(id, "il-4"),
      () => chat.appendThinking(id, "Does the page still render?"),
      () => chat.addToolCall(id, "il-6", "read_page"),
      () => chat.completeToolCall(id, "il-6"),
      () => chat.appendAssistantChunk(id, INTERLEAVED_TEXT[2]),
      () => chat.completeAssistantMessage(id, { outputTokens: 1_840 }),
    ];
    const timers = steps.map((step, i) => setTimeout(step, i * 900));
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[
        {
          id: "il-stream-user",
          role: "user",
          content: "Make the header sticky",
          status: "complete",
        },
      ]}
    />
  );
}

export const InterleavedTurnStreaming: Story = {
  render: () => <InterleavedStreamDemo />,
};

/**
 * The same chat opened again (a reload, or History): built from the content
 * service's transcript by `transcriptToChatMessages`, as `useAI` does. It
 * reads as it did while it happened.
 */
export const InterleavedTurnRestored: Story = {
  args: {
    initialMessages: transcriptToChatMessages(
      "story",
      [
        {
          kind: "user",
          seq: 1,
          turnId: "t",
          from: "person",
          messageId: "m1",
          content: "Make the header sticky",
          authorId: null,
        },
        {
          kind: "thinking",
          seq: 2,
          turnId: "t",
          iteration: 1,
          text: "Where is the header defined?",
        },
        {
          kind: "text",
          seq: 2,
          turnId: "t",
          iteration: 1,
          text: INTERLEAVED_TEXT[0],
          partial: false,
        },
        {
          kind: "tool_call",
          seq: 3,
          turnId: "t",
          iteration: 1,
          toolCallId: "il-1",
          name: "search_code",
          arguments: { query: "Header" },
        },
        {
          kind: "tool_result",
          seq: 4,
          turnId: "t",
          iteration: 1,
          toolCallId: "il-1",
          name: "search_code",
          isError: false,
          output: "[]",
          truncated: false,
        },
        {
          kind: "text",
          seq: 5,
          turnId: "t",
          iteration: 2,
          text: INTERLEAVED_TEXT[1],
          partial: false,
        },
        {
          kind: "tool_call",
          seq: 6,
          turnId: "t",
          iteration: 2,
          toolCallId: "il-2",
          name: "read_file",
          arguments: { path: "src/components/Header.tsx" },
        },
        {
          kind: "tool_result",
          seq: 7,
          turnId: "t",
          iteration: 2,
          toolCallId: "il-2",
          name: "read_file",
          isError: false,
          output: '""',
          truncated: false,
        },
        {
          kind: "text",
          seq: 8,
          turnId: "t",
          iteration: 3,
          text: INTERLEAVED_TEXT[2],
          partial: false,
        },
        {
          kind: "turn_ended",
          seq: 9,
          turnId: "t",
          reason: "done",
          outputTokens: 1_840,
          elapsedMs: 14_200,
        },
      ],
      (id) => ({ id, name: id }),
    ),
  },
};

/**
 * The turn ran its tools and then said nothing.
 *
 * The tool row must NOT be the whole answer here: "Empty response" is the
 * message. Hiding the bubble for a finished turn made an empty model reply
 * look like a tidy row of ticks.
 */
export const ToolsThenEmptyResponse: Story = {
  args: {
    initialMessages: [
      {
        id: "empty-user-1",
        role: "user",
        content: "Shorten the hero title",
        status: "complete",
      },
      {
        id: "empty-assistant-1",
        role: "assistant",
        content: "",
        status: "complete",
        toolActivities: [
          { toolCallId: "em-tc-1", name: "get_source", status: "complete" },
          { toolCallId: "em-tc-2", name: "create_patch", status: "complete" },
        ],
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// 9. Turn stats — the timer and output tokens under a reply
// ---------------------------------------------------------------------------

/**
 * Finished turns: done with the server's exact count, stopped with only our
 * own estimate (hence the "~"), and failed with nothing produced, where the
 * count is left out rather than shown as 0.
 */
export const TurnStatsSettled: Story = {
  args: {
    isConnected: true,
    authError: false,
    mode: "http",
    initialMessages: [
      {
        id: "ts-user-1",
        role: "user",
        content: "Fix the validation errors on all blog posts",
        status: "complete",
      },
      {
        id: "ts-assistant-1",
        role: "assistant",
        content:
          "Done. I filled in `author` on 14 posts. They are in your unpublished changes for review.",
        status: "complete",
        toolActivities: TOOL_RUN,
        turnStats: endTurn(startTurn(0), 94_000, { outputTokens: 3_412 }),
      },
      {
        id: "ts-user-2",
        role: "user",
        content: "Translate every page to Norwegian",
        status: "complete",
      },
      {
        id: "ts-assistant-2",
        role: "assistant",
        content: "Starting with the front page. Forsiden heter",
        status: "complete",
        turnStats: endTurn(
          reportOutputTokens(startTurn(0), 812, false),
          18_000,
          { stopped: true },
        ),
      },
      {
        id: "ts-user-3",
        role: "user",
        content: "Just do the about page",
        status: "complete",
      },
      {
        id: "ts-assistant-3",
        role: "assistant",
        content: "",
        status: "error",
        error: "The model provider did not respond.",
        turnStats: endTurn(startTurn(0), 31_000),
      },
    ],
  },
};

/**
 * A long turn, live: thinking with no text while the count climbs from the
 * server's estimates, a tool round, then text — and the exact count at the end.
 */
export const TurnStatsLive: Story = {
  render: () => <LiveTurnStatsDemo />,
};

function LiveTurnStatsDemo() {
  const chatRef = useRef<AIChatHandle>(null);

  useEffect(() => {
    const id = "ts-live-1";
    const chat = () => chatRef.current;
    chat()?.startAssistantMessage(id);
    let tokens = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, run: () => void) =>
      timers.push(setTimeout(run, ms));
    for (let t = 500; t <= 6_000; t += 500) {
      at(t, () => {
        tokens += 90;
        chat()?.reportOutputTokens(id, tokens, false);
      });
    }
    at(6_500, () => chat()?.addToolCall(id, "ts-live-tc", "get_source"));
    at(8_000, () => {
      chat()?.completeToolCall(id, "ts-live-tc");
      chat()?.reportOutputTokens(id, 1_204, true);
    });
    STREAMING_TEXT.slice(0, 200)
      .match(/.{1,6}/g)
      ?.forEach((chunk, i) =>
        at(8_500 + i * 60, () => chat()?.appendAssistantChunk(id, chunk)),
      );
    at(12_000, () =>
      chat()?.completeAssistantMessage(id, { outputTokens: 1_268 }),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      initialMessages={[
        {
          id: "ts-live-user-1",
          role: "user",
          content: "Rewrite the about page intro",
          status: "complete",
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------------------
// Steering: a message sent into the person's own running turn
// ---------------------------------------------------------------------------

type SteerOutcome =
  | "accepted"
  | "delivered"
  | "too_late"
  | "rejected"
  | "fallback";

/**
 * A turn runs, the person writes "Only the blog posts, not the pages", and
 * the server answers the steer with `outcome` -- or, for `fallback`, says
 * nothing, as a server that predates steering would: after a few seconds it
 * waits in the queue instead.
 */
function SteerDemo({ outcome }: { outcome: SteerOutcome }) {
  const chatRef = useRef<AIChatHandle>(null);
  const steerIdRef = useRef<string | null>(null);

  useEffect(() => {
    const chat = chatRef.current;
    if (!chat) return;
    const turnId = `steer-turn-${outcome}`;
    chat.startAssistantMessage(turnId);
    chat.addToolCall(turnId, "call-1", "search_content");
    chat.completeToolCall(turnId, "call-1");
    chat.appendAssistantChunk(turnId, "Found 12 pages with typos. Fixing them");
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, run: () => void) =>
      timers.push(setTimeout(run, ms));
    const status = (
      value: "accepted" | "delivered" | "too_late" | "rejected",
      reason?: string,
    ) => {
      const steerId = steerIdRef.current;
      if (steerId) chatRef.current?.steerStatus(steerId, value, reason);
    };
    // Once the turn is on screen: written while it runs.
    later(100, () =>
      chatRef.current?.sendUserMessage("Only the blog posts, not the pages"),
    );
    if (outcome === "fallback") return () => timers.forEach(clearTimeout);
    later(300, () => status("accepted"));
    if (outcome === "delivered") {
      later(1200, () => {
        status("delivered");
        chatRef.current?.addToolCall(turnId, "call-2", "create_patch");
        chatRef.current?.appendAssistantChunk(
          turnId,
          "Fixed the typos in the 4 blog posts, and left the pages as they were.",
        );
        chatRef.current?.completeToolCall(turnId, "call-2");
        chatRef.current?.completeAssistantMessage(turnId);
      });
    } else if (outcome === "too_late") {
      later(1200, () => {
        chatRef.current?.appendAssistantChunk(turnId, ". Done.");
        chatRef.current?.completeAssistantMessage(turnId);
        status("too_late");
      });
    } else if (outcome === "rejected") {
      later(800, () =>
        status("rejected", "5 messages are already waiting for this answer."),
      );
    }
    return () => timers.forEach(clearTimeout);
  }, [outcome]);

  return (
    <AIChat
      ref={chatRef}
      isConnected={true}
      authError={false}
      mode="http"
      onCancel={() => {}}
      onSendMessage={() => true}
      onSteerMessage={(_content, _attachments, _context, steerId) => {
        steerIdRef.current = steerId;
        return true;
      }}
      initialMessages={[
        {
          id: `steer-user-${outcome}`,
          role: "user",
          content: "Fix the typos on the site",
          status: "complete",
        },
      ]}
    />
  );
}

/** Sent, and the server has it for the turn: it can no longer be edited. */
export const SteerAccepted: Story = {
  render: () => <SteerDemo outcome="accepted" />,
};

/** Read at the next step: shown between the assistant's steps. */
export const SteerDelivered: Story = {
  render: () => <SteerDemo outcome="delivered" />,
};

/** The turn ended first: sent as the next prompt, through the queue. */
export const SteerTooLate: Story = {
  render: () => <SteerDemo outcome="too_late" />,
};

/** Not taken now: queued instead, in order, with why. */
export const SteerRejected: Story = {
  render: () => <SteerDemo outcome="rejected" />,
};

/** No answer from the server (one that predates steering): queued instead. */
export const SteerFallback: Story = {
  render: () => <SteerDemo outcome="fallback" />,
};

/**
 * Free AI from Val (valbuild/home `docs/plans/free-ai-credits.md`): the person
 * has no key of their own, so the model is Val's choice ("Auto") and the
 * picker shows how much is left. Click it for what each phase spent.
 */
function freeAi(over: Partial<AICredits>): AICredits {
  return {
    active: true,
    available: true,
    percentLeft: 74,
    level: "plenty",
    spentByPhase: { setup: 0.3, code: 20.4, content: 5.3 },
    actions: {
      upgrade: {
        label: "Upgrade to Pro",
        url: "https://admin.val.build/~/acme?section=billing",
      },
      ownKey: {
        label: "Use your own OpenAI or Anthropic key",
        url: "https://admin.val.build/~/acme/marketing-site/ai?add=mine",
      },
    },
    ...over,
  };
}

const FREE_AI_CHAT: ChatMessage[] = [
  {
    id: "free-ai-user-1",
    role: "user",
    content: "Make the header sticky",
    status: "complete",
  },
  {
    id: "free-ai-assistant-1",
    role: "assistant",
    content: "Done: the header now stays at the top while you scroll.",
    status: "complete",
  },
];

export const FreeAi: Story = {
  args: {
    isConnected: true,
    authError: false,
    mode: "http",
    models: [{ ref: { provider: "openai", model: "auto" }, label: "Auto" }],
    selectedModel: { provider: "openai", model: "auto" },
    onSelectModel: () => {},
    initialMessages: FREE_AI_CHAT,
    credits: freeAi({}),
  },
};

/** Below 15%: a warning with the two ways on. The composer still works. */
export const FreeAiLow: Story = {
  args: {
    ...FreeAi.args,
    credits: freeAi({
      percentLeft: 12,
      level: "low",
      spentByPhase: { setup: 0.3, code: 70.1, content: 17.6 },
    }),
  },
};

/**
 * Used up: the composer is replaced by what is kept and the two ways on.
 * Nothing else in the Studio stops: editing and Publish work as before, and
 * the chat stays readable.
 */
export const FreeAiOut: Story = {
  args: {
    ...FreeAi.args,
    initialMessages: [
      ...FREE_AI_CHAT,
      {
        id: "free-ai-user-2",
        role: "user",
        content: "Add a testimonials section",
        status: "complete",
      },
      {
        id: "free-ai-assistant-2",
        role: "assistant",
        content: "",
        status: "error",
        error:
          "You've used your free AI. Your site and everything you made are kept — you can still edit and publish by hand.",
        errorCode: "credits_exhausted",
        errorAction: {
          label: "Use your own OpenAI or Anthropic key",
          url: "https://admin.val.build/~/acme/marketing-site/ai?add=mine",
        },
      },
    ],
    credits: freeAi({
      percentLeft: 0,
      level: "out",
      available: false,
      reason: "spent",
      spentByPhase: { setup: 0.3, code: 80.4, content: 19.3 },
    }),
  },
};

/** Free AI is one per person: an account that shares an inbox gets none. */
export const FreeAiAlreadyGranted: Story = {
  args: {
    ...FreeAi.args,
    initialMessages: [],
    credits: freeAi({
      percentLeft: 0,
      level: "out",
      available: false,
      reason: "already_granted",
      spentByPhase: { setup: 0, code: 0, content: 0 },
    }),
  },
};
