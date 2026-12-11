import type { Meta, StoryObj } from "@storybook/react";
import { AIChat, type AIChatProps, type ChatMessage } from "./AIChat";
import { threadView } from "../hooks/useThreadInChat";
import type {
  ConversationThread,
  StudioPhase,
} from "../hooks/conversationThread";
import type { ChatThreadPart } from "./AIChatThread";
import { SetupNotOpenedNotice } from "./proposals/SetupNotOpenedNotice";

/**
 * One conversation, three sessions (`docs/plans/onboarding-one-conversation.md`):
 * a site made on val.build arrives in the Studio with the setup's
 * conversation above, read-only, and the assistant carries it on, in code
 * mode first and in content after. Each state as the chat shows it, built by
 * the same `threadView` the chat uses.
 */
const meta: Meta<typeof AIChat> = {
  title: "Components/AIChat/One conversation",
  component: AIChat,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="mx-auto h-[640px] w-full max-w-2xl overflow-hidden rounded-lg border border-border-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof AIChat>;

const CODE = "11111111-1111-4111-8111-111111111111";
const CONTENT = "22222222-2222-4222-8222-222222222222";

function setupThread(
  status: "building" | "failed" | "other" | null,
  segments: ConversationThread["segments"] = [],
): ConversationThread {
  return {
    setup: {
      id: "setup-1",
      summary:
        "A bakery in Bergen: menu, opening hours and contact, warm colours.",
      features: ["Menu", "Opening hours", "Contact"],
      messages: [
        {
          role: "user",
          text: "I run a small bakery in Bergen and want a site with our menu and opening hours.",
        },
        {
          role: "assistant",
          text: "Lovely. I'd start from the **Shop** site: it has a menu, opening hours and a contact page. Should I leave out the blog?",
        },
        { role: "user", text: "Yes, no blog. And warm colours, please." },
        {
          role: "assistant",
          text: "Done: Shop, without the blog, in warm colours. I'm building it now, and you'll land in the Studio when it's ready.",
        },
      ],
      proposal:
        status === null
          ? null
          : status === "failed"
            ? {
                name: null,
                status,
                reason:
                  "Code mode is off for this site, so the changes could not be put in a proposal.",
                removing: ["Blog", "Newsletter"],
              }
            : {
                name: "a1b2c3d4e5f6a7b8c9d0",
                status,
                reason: null,
                removing: ["Blog"],
              },
    },
    segments,
  };
}

const codeTranscript: ChatThreadPart["messages"] = {
  kind: "ready",
  list: [
    {
      id: "user-1",
      role: "user",
      text: "Can the header be a bit taller, with the logo centred?",
      tools: 0,
    },
    {
      id: "assistant-2",
      role: "assistant",
      text: "Done: the header is 96px tall and the logo is centred. The preview has it.",
      tools: 3,
    },
  ],
};

const codeMessages: ChatMessage[] = [
  {
    id: "c1",
    role: "user",
    content: "Can the header be a bit taller, with the logo centred?",
    status: "complete",
  },
  {
    id: "c2",
    role: "assistant",
    content:
      "Done: the header is 96px tall and the logo is centred. The preview has it.",
    status: "complete",
  },
];

const contentMessages: ChatMessage[] = [
  {
    id: "k1",
    role: "user",
    content: "Change the opening hours on Sundays to 10–14.",
    status: "complete",
  },
  {
    id: "k2",
    role: "assistant",
    content: "Sundays now read 10:00–14:00. Save to keep it.",
    status: "complete",
  },
];

function view(
  thread: ConversationThread,
  phase: StudioPhase,
  earlier: ChatThreadPart["messages"] = codeTranscript,
) {
  return threadView(thread, phase, () => earlier);
}

const base: Pick<
  AIChatProps,
  "isConnected" | "authError" | "mode" | "onSendMessage"
> = {
  isConnected: true,
  authError: false,
  mode: "http",
  onSendMessage: () => true,
};

/** Arrived from the setup; its proposal still building. */
export const ArrivedWhileBuilding: Story = {
  args: { ...base, thread: view(setupThread("building"), "code") },
};

/** Arrived from the setup; its proposal built. */
export const ArrivedBuilt: Story = {
  args: { ...base, thread: view(setupThread("other"), "code") },
};

/** Arrived from a setup that needed no build: the site's own code mode. */
export const ArrivedNoBuildNeeded: Story = {
  args: { ...base, thread: view(setupThread(null), "code") },
};

/**
 * The setup could not open its proposal: the site opened as it was made,
 * with the notice, and the assistant says the same.
 */
export const ArrivedProposalNotOpened: Story = {
  args: { ...base, thread: view(setupThread("failed"), "content") },
};

/** Talking in code mode: the setup above, this session live. */
export const InCodeMode: Story = {
  args: {
    ...base,
    initialMessages: codeMessages,
    thread: view(
      setupThread("other", [{ phase: "code", sessionId: CODE }]),
      "code",
    ),
  },
};

/** Code mode just turned off: the code session above, compact. */
export const CodeModeTurnedOff: Story = {
  args: {
    ...base,
    thread: view(
      setupThread("other", [{ phase: "code", sessionId: CODE }]),
      "content",
    ),
  },
};

/** Talking about content, after code mode. */
export const InContent: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      setupThread("other", [
        { phase: "code", sessionId: CODE },
        { phase: "content", sessionId: CONTENT },
      ]),
      "content",
    ),
  },
};

/** The code session's transcript is still being read. */
export const EarlierPartLoading: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      setupThread("other", [
        { phase: "code", sessionId: CODE },
        { phase: "content", sessionId: CONTENT },
      ]),
      "content",
      { kind: "loading" },
    ),
  },
};

/** The code session's transcript could not be read: Try again. */
export const EarlierPartFailed: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      setupThread("other", [
        { phase: "code", sessionId: CODE },
        { phase: "content", sessionId: CONTENT },
      ]),
      "content",
      { kind: "failed", onRetry: () => {} },
    ),
  },
};

/**
 * The setup is gone, or content is older than threads: an ordinary chat,
 * with nothing said about it.
 */
export const SetupGone: Story = {
  args: { ...base, thread: null },
};

const OWNERS = [
  { name: "Kari Nordmann", email: "kari@example.com" },
  { name: "Ola Hansen", email: "ola@example.com" },
];

/**
 * The notice on the site when the setup could not open its proposal: why,
 * what is still on the site, and who can change it.
 */
export const ProposalNotOpenedNotice: StoryObj<typeof SetupNotOpenedNotice> = {
  render: () => {
    const proposal = setupThread("failed").setup.proposal;
    return (
      <div className="p-4">
        <SetupNotOpenedNotice
          reason={proposal?.reason ?? null}
          removing={proposal?.removing ?? []}
          owners={OWNERS}
          projectUrl="https://admin.val.build/~/acme/bakery"
          onDismiss={() => {}}
        />
      </div>
    );
  },
};

/** One owner, and no reason given. */
export const ProposalNotOpenedOneOwner: StoryObj<typeof SetupNotOpenedNotice> =
  {
    render: () => (
      <div className="p-4">
        <SetupNotOpenedNotice
          reason={null}
          removing={[]}
          owners={OWNERS.slice(0, 1)}
          projectUrl="https://admin.val.build/~/acme/bakery"
          onDismiss={() => {}}
        />
      </div>
    ),
  };

/** Nobody known: the words say who can help, and nothing to click but Dismiss. */
export const ProposalNotOpenedNobodyKnown: StoryObj<
  typeof SetupNotOpenedNotice
> = {
  render: () => (
    <div className="p-4">
      <SetupNotOpenedNotice
        reason="Code mode is off for this site."
        removing={["Blog"]}
        owners={[]}
        projectUrl={null}
        onDismiss={() => {}}
      />
    </div>
  ),
};
