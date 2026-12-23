import type { Meta, StoryObj } from "@storybook/react";
import { AIChat, type AIChatProps, type ChatMessage } from "./AIChat";
import { threadView } from "../hooks/useThreadInChat";
import type {
  ConversationThread,
  ProposalFacts,
  SetupForStudio,
  StudioPhase,
} from "../hooks/conversationThread";
import type { ChatThreadItem } from "./AIChatThread";
import { SetupNotOpenedNotice } from "./proposals/SetupNotOpenedNotice";

/**
 * One conversation, several sessions (`docs/plans/onboarding-one-conversation.md`):
 * a site made from one prompt on val.build arrives in the Studio, in code
 * mode, with that prompt as the person's first message and the setup's
 * background choices under it as progress lines. The Studio sends the
 * prompt for them, and the assistant's own answer is the first thing it
 * says. Each state as the chat shows it, built by the same `threadView` the
 * chat uses.
 */
const meta: Meta<typeof AIChat> = {
  title: "Components/AIChat/One conversation",
  component: AIChat,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="mx-auto h-[720px] w-full max-w-2xl overflow-hidden rounded-lg border border-border-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof AIChat>;

const CODE = "11111111-1111-4111-8111-111111111111";
const CONTENT = "22222222-2222-4222-8222-222222222222";

const BRIEF =
  "A site for my bakery in Bergen: our menu, opening hours and how to find us. Warm colours, like the photo.";

/** A small warm square, as the picture the person gave. */
const PICTURE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

function setup({
  failed = false,
  picture = true,
  lookApplied = true,
}: {
  failed?: boolean;
  picture?: boolean;
  lookApplied?: boolean;
} = {}): SetupForStudio {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: picture ? { name: "bakery.png", dataUrl: PICTURE } : null,
    summary: "A bakery in Bergen: menu, opening hours, warm colours.",
    features: ["Menu", "Opening hours", "Contact"],
    progress: [
      {
        kind: "preset",
        text: "Starting from Shop: a menu, opening hours and a contact page",
        change: null,
        preset: { id: "shop", name: "Shop" },
      },
      {
        kind: "name",
        text: "Calling it Bergen Bakery",
        change: { label: "Rename", say: "Call the site " },
        name: "Bergen Bakery",
        applied: true,
        reason: null,
      },
      {
        kind: "removed",
        text: "Leaving out the blog and the newsletter",
        change: null,
        features: [
          { id: "blog", label: "Blog" },
          { id: "newsletter", label: "Newsletter" },
        ],
      },
      {
        kind: "look",
        text: "Warm colours from your photo, light, soft corners",
        change: { label: "Change", say: "Change the colours to " },
        swatches: ["#fff8f0", "#b5542c", "#e0a458"],
        applied: lookApplied,
        reason: lookApplied
          ? null
          : "This site has no theme to set colours in.",
      },
      failed
        ? {
            kind: "building",
            text: "Putting the changes in a proposal",
            change: null,
            proposal: null,
            status: "failed",
            reason: "Code mode is off for this site.",
          }
        : {
            kind: "building",
            text: "Building the first version",
            change: null,
            proposal: "a1b2c3d4e5f6a7b8c9d0",
            status: "building",
            reason: null,
          },
    ],
    proposal: failed
      ? {
          name: null,
          status: "failed",
          reason: "Code mode is off for this site.",
          removing: ["Blog", "Newsletter"],
        }
      : {
          name: "a1b2c3d4e5f6a7b8c9d0",
          status: "building",
          reason: null,
          removing: ["Blog", "Newsletter"],
        },
    card: null,
    firstVersion: null,
  };
}

const briefMessage: ChatMessage = {
  id: "brief",
  role: "user",
  content: BRIEF,
  status: "complete",
};

const firstAnswer: ChatMessage = {
  id: "first-answer",
  role: "assistant",
  content:
    "Your site is up in the preview: **Bergen Bakery**, from the Shop site, with the menu, the opening hours and a map on the contact page. I took the colours from your photo and left out the blog and the newsletter.\n\nNothing is live yet. Ask me for anything you'd like different, or press **Publish** when you're happy.",
  status: "complete",
};

const codeSession: ChatMessage[] = [
  briefMessage,
  firstAnswer,
  {
    id: "c3",
    role: "user",
    content: "Can the header be a bit taller, with the logo centred?",
    status: "complete",
  },
  {
    id: "c4",
    role: "assistant",
    content:
      "Done: the header is taller and the logo is centred. The preview has it.",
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
  facts: ProposalFacts | null,
  earlier: Extract<ChatThreadItem, { kind: "part" }>["messages"] = {
    kind: "ready",
    list: codeSession,
  },
) {
  return threadView(thread, phase, () => earlier, facts, {
    url: "https://f3a9c21.valstart.dev",
    domainsUrl: "https://admin.val.build/~/acme/bakery/domains",
  });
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

const building: ProposalFacts = { built: false, published: false };
const built: ProposalFacts = { built: true, published: false };
const published: ProposalFacts = { built: true, published: true };

/**
 * Arrived: the brief, sent for the person, and the first version still
 * building. The assistant is working on the brief.
 */
export const WhileBuilding: Story = {
  args: {
    ...base,
    initialMessages: [
      briefMessage,
      {
        id: "working",
        role: "assistant",
        content: "",
        status: "streaming",
      },
    ],
    thread: view(
      { setup: setup(), segments: [{ phase: "code", sessionId: CODE }] },
      "code",
      building,
    ),
  },
};

/** The first version built, and the assistant's own summary of it. */
export const AfterTheFirstAnswer: Story = {
  args: {
    ...base,
    initialMessages: [briefMessage, firstAnswer],
    thread: view(
      { setup: setup(), segments: [{ phase: "code", sessionId: CODE }] },
      "code",
      built,
    ),
  },
};

/** No picture with the brief, and a look that could not be applied. */
export const LookNotApplied: Story = {
  args: {
    ...base,
    initialMessages: [briefMessage, firstAnswer],
    thread: view(
      {
        setup: setup({ picture: false, lookApplied: false }),
        segments: [{ phase: "code", sessionId: CODE }],
      },
      "code",
      built,
    ),
  },
};

/**
 * The setup could not open its proposal: the site opened as it was made,
 * with the notice; the building line says why.
 */
export const ProposalNotOpened: Story = {
  args: {
    ...base,
    thread: view(
      { setup: setup({ failed: true }), segments: [] },
      "content",
      null,
    ),
  },
};

/** Published from code mode: the line with the live address. */
export const Published: Story = {
  args: {
    ...base,
    initialMessages: codeSession,
    thread: view(
      { setup: setup(), segments: [{ phase: "code", sessionId: CODE }] },
      "code",
      published,
    ),
  },
};

/** Code mode just turned off: the code session above, and Published. */
export const CodeModeTurnedOff: Story = {
  args: {
    ...base,
    thread: view(
      { setup: setup(), segments: [{ phase: "code", sessionId: CODE }] },
      "content",
      published,
    ),
  },
};

/** Talking about content, after code mode. */
export const InContent: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      {
        setup: setup(),
        segments: [
          { phase: "code", sessionId: CODE },
          { phase: "content", sessionId: CONTENT },
        ],
      },
      "content",
      published,
    ),
  },
};

/** The code session is still being read. */
export const EarlierPartLoading: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      {
        setup: setup(),
        segments: [
          { phase: "code", sessionId: CODE },
          { phase: "content", sessionId: CONTENT },
        ],
      },
      "content",
      built,
      { kind: "loading" },
    ),
  },
};

/** The code session could not be read: Try again. */
export const EarlierPartFailed: Story = {
  args: {
    ...base,
    initialMessages: contentMessages,
    thread: view(
      {
        setup: setup(),
        segments: [
          { phase: "code", sessionId: CODE },
          { phase: "content", sessionId: CONTENT },
        ],
      },
      "content",
      built,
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
    const proposal = setup({ failed: true }).proposal;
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
