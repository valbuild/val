import type { Meta, StoryObj } from "@storybook/react";
import { useState, type ReactNode } from "react";
import {
  reportProposalFacts,
  setConversationThread,
  type SetupForStudio,
} from "../../hooks/conversationThread";
import {
  reportBuildSteps,
  resetSetupTab,
  setArrivalSetupId,
  useSetupMode,
  type SetupMode,
  type SetupTabState,
  reportAssistantUnavailable,
  type AssistantUnavailable,
} from "../../hooks/setupMode";
import {
  noteSetupEvent,
  noteSetupMessage,
  previewBuildNow,
  reportAssistantConnected,
  resetSetupLog,
  setupBarNow,
} from "../../hooks/setupLog";
import { reportCodeMode } from "../../proposals/codeMode";
import {
  resetProposalBuild,
  setProposalBuildState,
} from "../../proposals/proposalBuildStore";
import { useSetupWindowLines } from "./SetupWindow";
import { SetupStopped, type SetupStop } from "./SetupStopped";
import {
  PromptCard,
  SetupBuildInChat,
  SetupBuildPill,
  SetupPromptCard,
  SetupTopBar,
} from "./SetupMode";

/**
 * Setup mode (`hooks/setupMode.ts`): the Studio at the proposal a setup on
 * val.build opened, while the assistant builds the first version from the
 * person's prompt. Drawn after valbuild/home's prototype
 * (`prototypes/onboarding-flow`, "Prompt follows", frames 06–13).
 *
 * - The prompt card over the preview, under a minimal top bar: reading the
 *   prompt, a step of the plan, ready, and stopped with Try again.
 * - In the card, the window of what is going on (`hooks/setupLog.ts`): at
 *   each point of the build, without a connection, and stopped, for each of
 *   the reasons it can stop.
 * - Closed: the pill in the preview's header, the status bar's words, the
 *   note over the fields, and the build in the chat -- as it goes, and
 *   folded into one row once ready.
 *
 * The stores are set as the Studio sets them: the thread from content, code
 * mode from the top bar, the steps through `report_build_steps`, and what
 * the assistant does through its socket's messages.
 */
const meta: Meta = {
  title: "Components/Setup mode",
  parameters: { layout: "fullscreen" },
};
export default meta;

const PROPOSAL = "p1";
const BRIEF =
  "A site for my bakery in Bergen: the menu, opening hours, and a page for wedding cakes.";
const PICTURE = {
  name: "nordnes-shopfront.jpg",
  dataUrl:
    "data:image/svg+xml;base64," +
    btoa(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 34"><rect width="48" height="34" fill="#c9a27a"/><rect x="6" y="12" width="36" height="22" fill="#7a4b2a"/><rect x="10" y="17" width="12" height="10" fill="#f3dfc1"/><rect x="26" y="17" width="12" height="17" fill="#3d2414"/><rect x="4" y="8" width="40" height="5" fill="#b5542c"/></svg>',
    ),
};

const PLAN = {
  steps: [
    {
      id: "plan",
      doing: "Planning the pages",
      done: "Planned 3 pages",
      detail: "Home, Menu, Wedding cakes",
    },
    {
      id: "hero",
      doing: "Writing the hero",
      done: "Hero",
      detail: "Your shop photo, warm colours",
    },
    { id: "menu", doing: "Adding the menu", done: "Menu" },
    { id: "hours", doing: "Adding the opening hours", done: "Opening hours" },
    { id: "about", doing: "Writing about the bakery", done: "About" },
    {
      id: "cakes",
      doing: "Writing the wedding cakes page",
      done: "Wedding cakes page",
    },
  ],
};

function setup(over: Partial<SetupForStudio> = {}): SetupForStudio {
  return {
    id: "setup-1",
    brief: BRIEF,
    picture: PICTURE,
    summary: "",
    features: [],
    progress: [],
    proposal: {
      name: PROPOSAL,
      status: "building",
      reason: null,
      removing: [],
    },
    card: { closed: false },
    firstVersion: { status: "building", proposal: PROPOSAL },
    ...over,
  };
}

/** What val.build chose, as content keeps it with the setup. */
const CHOICES: SetupForStudio["progress"] = [
  {
    kind: "preset",
    preset: { id: "bakery", name: "Bakery" },
    text: "Started from a pre-made site: Bakery",
    change: null,
  },
  {
    kind: "name",
    name: "Nordnes Bakeri",
    applied: true,
    reason: null,
    text: "Named it Nordnes Bakeri",
    change: null,
  },
  {
    kind: "look",
    swatches: ["#f3dfc1", "#b5542c", "#3d2414"],
    applied: true,
    reason: null,
    text: "Colours from nordnes-shopfront.jpg",
    change: null,
  },
];

/** What the assistant did: a call answered, one that runs, or a sentence. */
type Did =
  | { call: string; args?: unknown; running?: boolean }
  | { say: string }
  | { step: string };

/** The assistant's turn so far, as its messages arrive in `useAI`. */
function play(did: readonly Did[]): void {
  did.forEach((one, index) => {
    if ("say" in one) {
      noteSetupMessage(
        { type: "ai_streaming", id: "t", chunk: `${one.say} ` },
        null,
      );
      return;
    }
    const name = "step" in one ? "report_build_steps" : one.call;
    const args =
      "call" in one
        ? (one.args ?? {})
        : one.step === "plan-made"
          ? PLAN
          : { done: one.step };
    const toolCallId = `call-${index}`;
    noteSetupMessage(
      { type: "ai_tool_call", id: "t", toolCallId, name, arguments: args },
      null,
    );
    if ("step" in one) reportBuildSteps(args);
    if ("call" in one && one.running === true) return;
    noteSetupEvent({ type: "call-ended", id: toolCallId, ok: true }, null);
  });
}

const LOOKED: Did[] = [
  { call: "get_all_schema" },
  { call: "read_file", args: { path: "/src/routes/index.tsx" } },
  { call: "read_file", args: { path: "/src/styles.css" } },
];
const PLANNED: Did[] = [
  ...LOOKED,
  { step: "plan-made" },
  { step: "plan" },
  { say: "I'll start with the front page." },
];
const HERO_DONE: Did[] = [
  ...PLANNED,
  { call: "read_file", args: { path: "/src/components/Hero.tsx" } },
  {
    call: "write_files",
    args: { files: [{ path: "/src/components/Hero.tsx" }] },
  },
  { call: "typecheck" },
  { step: "hero" },
  ...["menu.tsx", "menu.val.ts", "index.tsx", "index.val.ts", "_site.tsx"].map(
    (file): Did => ({
      call: "read_file",
      args: { path: `/src/routes/${file}` },
    }),
  ),
  { call: "read_file", args: { path: "/content/prices.val.ts" } },
];
const WRITING_THE_MENU: Did[] = [
  ...HERO_DONE,
  {
    call: "write_files",
    args: { files: [{ path: "/src/routes/menu.tsx" }] },
    running: true,
  },
];
const ALL_DONE: Did[] = [
  ...HERO_DONE,
  { call: "write_files", args: { files: [{ path: "/src/routes/menu.tsx" }] } },
  { step: "menu" },
  { step: "hours" },
  { step: "about" },
  { step: "cakes" },
  { say: "Bergen Bakery is ready." },
];

/** Val Build's build of the preview, at a step of its four. */
function previewBuilds(steps: readonly string[]): void {
  steps.forEach((label, index) => {
    setProposalBuildState({
      building: true,
      startedAt: 1,
      step: {
        kind: "on-server",
        since: 1,
        progress: {
          queued: null,
          step: { label, index: index + 1, of: 4 },
          built: false,
        },
      },
    });
    previewBuildNow();
    setupBarNow();
  });
}

/** The stores, as the Studio has them at this point of the build. */
function SetupState({
  done = 0,
  planned = true,
  closed = false,
  ready = false,
  arriving = false,
  tab = {},
  did,
  after,
  children,
}: {
  /** What the assistant did so far; the plan is then in it. */
  did?: readonly Did[];
  /** What happened after that, before the story is drawn. */
  after?: () => void;
  /** Arrived with `?setup=`, and content has not answered yet. */
  arriving?: boolean;
  /** How many steps of the plan are done. */
  done?: number;
  planned?: boolean;
  closed?: boolean;
  ready?: boolean;
  tab?: Partial<SetupTabState>;
  children: ReactNode;
}) {
  useState(() => {
    resetSetupLog();
    resetProposalBuild();
    resetSetupTab(
      arriving
        ? tab
        : { located: true, setupAnswered: true, readyHere: ready, ...tab },
    );
    setArrivalSetupId(arriving ? "setup-1" : null);
    reportCodeMode({ name: PROPOSAL, displayName: "First version", on: true });
    reportProposalFacts(
      new Map([[PROPOSAL, { built: ready, published: false }]]),
      { url: "https://bergen-bakery.valstart.dev", domainsUrl: null },
    );
    if (planned && did === undefined) {
      reportBuildSteps(PLAN);
      for (const step of PLAN.steps.slice(0, done)) {
        reportBuildSteps({ done: step.id, detail: step.detail });
      }
    }
    setConversationThread({
      setup: setup({
        card: { closed },
        progress: did === undefined ? [] : CHOICES,
        firstVersion: {
          status: ready ? "ready" : "building",
          proposal: PROPOSAL,
        },
      }),
      segments: [],
    });
    // In setup mode from here: what happens is told of.
    if (did !== undefined) play(did);
    after?.();
    return null;
  });
  return <>{children}</>;
}

/** A stand-in for the site's preview, behind the card. */
function FakePreview() {
  return (
    <div className="absolute inset-x-3 bottom-3 top-[4.25rem] overflow-hidden rounded-xl border border-border-float bg-white">
      <div className="h-16 bg-[#b5542c]" />
      <div className="mx-auto mt-16 h-8 w-2/3 rounded bg-[#e8dccb]" />
      <div className="mx-auto mt-4 h-4 w-1/2 rounded bg-[#efe6da]" />
      <div className="mx-auto mt-12 grid w-2/3 grid-cols-3 gap-4">
        <div className="h-32 rounded bg-[#efe6da]" />
        <div className="h-32 rounded bg-[#efe6da]" />
        <div className="h-32 rounded bg-[#efe6da]" />
      </div>
    </div>
  );
}

function OverThePreview({ tour }: { tour?: () => void }) {
  return (
    <div
      className="relative h-[100svh] w-full overflow-hidden bg-bg-canvas font-sans text-fg-primary"
      data-mode="dark"
    >
      <SetupTopBar
        projectName="valbuild/bergen-bakery"
        user={{ name: "Ada Lovelace" }}
      />
      <FakePreview />
      <SetupPromptCard tour={tour} />
    </div>
  );
}

type Story = StoryObj;

/**
 * Arrived with `?setup=`, before content has answered for the setup: the
 * setup's frame and the card waiting, never the Studio's own chrome.
 */
export const Arriving: Story = {
  render: () => (
    <SetupState arriving planned={false}>
      <OverThePreview />
    </SetupState>
  ),
};

const RUNNING: Partial<SetupTabState> = { turnRunning: true };

/** Arrived: the assistant is reading the prompt, and has not planned yet. */
export const CardReadingThePrompt: Story = {
  render: () => (
    <SetupState did={[]} tab={RUNNING}>
      <OverThePreview />
    </SetupState>
  ),
};

/** It has looked at the site, and thinks: there is no plan yet. */
export const CardPlanning: Story = {
  render: () => (
    <SetupState did={LOOKED} tab={RUNNING}>
      <OverThePreview />
    </SetupState>
  ),
};

/**
 * The plan is made, and the third step is being worked on (frame 06/07):
 * the bar is part way into its segment, and the window says what is being
 * written, for how long. "Show all" opens it.
 */
export const CardBuilding: Story = {
  render: () => (
    <SetupState did={WRITING_THE_MENU} tab={RUNNING}>
      <OverThePreview />
    </SetupState>
  ),
};

/** The assistant's connection is lost: it comes back by itself. */
export const CardReconnecting: Story = {
  render: () => (
    <SetupState
      did={WRITING_THE_MENU}
      tab={RUNNING}
      after={() => reportAssistantConnected(false)}
    >
      <OverThePreview />
    </SetupState>
  ),
};

/** Every step is done, and Val Build builds the preview: the last part. */
export const CardBuildingThePreview: Story = {
  render: () => (
    <SetupState
      did={ALL_DONE}
      after={() =>
        previewBuilds([
          "Reading the site",
          "Generating the routes",
          "Building the site",
        ])
      }
    >
      <OverThePreview />
    </SetupState>
  ),
};

/**
 * Built while the card was still open: it waits for what the person goes on
 * with. "Use your own coding agent" opens the four of them.
 */
export const CardReady: Story = {
  render: () => (
    <SetupState done={6} ready>
      <OverThePreview />
    </SetupState>
  ),
};

/** With the tour, where it is offered (`useSetupTour`). */
export const CardReadyWithTour: Story = {
  render: () => (
    <SetupState done={6} ready>
      <OverThePreview tour={() => {}} />
    </SetupState>
  ),
};

/** The first turn failed: what was built is kept, and Try again carries on. */
export const CardStopped: Story = {
  render: () => (
    <SetupState
      did={WRITING_THE_MENU}
      after={() =>
        noteSetupMessage(
          {
            type: "ai_error",
            id: "t",
            code: "internal_error",
            message: "The model is overloaded right now.",
          },
          null,
        )
      }
      tab={{
        firstTurn: {
          status: "failed",
          reason: "The model is overloaded right now.",
        },
      }}
    >
      <OverThePreview />
    </SetupState>
  ),
};

const nothing = () => {};

/** The card where it stopped, for a reason of its own. */
function Stopped({
  stop,
  did,
  after,
}: {
  stop: SetupStop;
  did: readonly Did[];
  after?: () => void;
}) {
  return (
    <SetupState did={did} after={after}>
      <div
        className="grid min-h-[100svh] place-items-center bg-bg-canvas p-4 font-sans text-fg-primary"
        data-mode="dark"
      >
        <StoppedCard stop={stop} />
      </div>
    </SetupState>
  );
}

function StoppedCard({ stop }: { stop: SetupStop }) {
  const mode = useSetupMode();
  if (mode.kind !== "on") return null;
  return <StoppedCardOf stop={stop} mode={{ ...mode, status: "failed" }} />;
}

function StoppedCardOf({
  stop,
  mode,
}: {
  stop: SetupStop;
  mode: Extract<SetupMode, { kind: "on" }>;
}) {
  const lines = useSetupWindowLines(mode);
  return (
    <PromptCard
      size="lg"
      brief={BRIEF}
      picture={PICTURE}
      meta="from val.build"
      className="w-full max-w-[30rem]"
      footer={<SetupStopped stop={stop} lines={lines} onClose={nothing} />}
    />
  );
}

/** Written, and the preview could not be built: the assistant can fix it. */
export const CardPreviewFailed: Story = {
  render: () => (
    <Stopped
      did={ALL_DONE}
      after={() => {
        previewBuilds([
          "Reading the site",
          "Generating the routes",
          "Building the site",
        ]);
        setProposalBuildState({ building: false, error: "It failed" });
      }}
      stop={{
        kind: "preview-failed",
        error:
          'src/routes/menu.tsx:14:9: "Price" is not exported by "src/components/Price.tsx".',
        onTryAgain: nothing,
      }}
    />
  ),
};

/** The assistant cannot build now, as the chat reports it. */
function Unavailable({ why }: { why: AssistantUnavailable }) {
  return (
    <SetupState did={[]} after={() => reportAssistantUnavailable(why, nothing)}>
      <OverThePreview />
    </SetupState>
  );
}

export const CardAssistantUnreachable: Story = {
  render: () => (
    <Unavailable
      why={{
        kind: "assistant-unreachable",
        message: "The assistant did not answer.",
      }}
    />
  ),
};

export const CardSignedOut: Story = {
  render: () => <Unavailable why={{ kind: "signed-out" }} />,
};

export const CardNoModel: Story = {
  render: () => <Unavailable why={{ kind: "no-model" }} />,
};

/** The free AI from Val is used up: the ways to get more, as in the chat. */
export const CardOutOfCredits: Story = {
  render: () => (
    <Unavailable
      why={{
        kind: "out-of-credits",
        credits: {
          active: true,
          available: false,
          percentLeft: 0,
          level: "out",
          reason: "spent",
          spentByPhase: { setup: 4, code: 96, content: 0 },
          actions: {
            upgrade: {
              label: "Upgrade to Pro",
              url: "https://admin.val.build/~/acme?section=billing",
            },
            ownKey: {
              label: "Use your own OpenAI or Anthropic key",
              url: "https://admin.val.build/~/acme/bakery/ai?add=mine",
            },
          },
        },
      }}
    />
  ),
};

/** The pill in the preview's header. */
function Pill() {
  return (
    <div
      className="flex min-h-[100svh] justify-center bg-bg-canvas p-6 font-sans text-fg-primary"
      data-mode="dark"
    >
      <SetupBuildPill />
    </div>
  );
}

/** Closed: what the Studio says over the preview while it builds. */
export const WhileItBuilds: Story = {
  render: () => (
    <SetupState done={2} closed>
      <Pill />
    </SetupState>
  ),
};

/** Closed where it stopped: nothing is held back, and Try again stays. */
export const PillStopped: Story = {
  render: () => (
    <SetupState
      done={2}
      closed
      tab={{
        firstTurn: {
          status: "failed",
          reason: "The model is overloaded right now.",
        },
      }}
    >
      <Pill />
    </SetupState>
  ),
};

/** The build in the chat, as the assistant's first message follows it. */
function Chat({ tour }: { tour?: () => void }) {
  const mode = useSetupMode();
  return (
    <div
      className="mx-auto flex min-h-[100svh] w-full max-w-[392px] flex-col gap-4 bg-bg-primary p-4 font-sans text-fg-primary"
      data-mode="dark"
    >
      <div className="flex justify-end">
        <PromptCard
          size="sm"
          brief={BRIEF}
          picture={PICTURE}
          className="w-[88%]"
        />
      </div>
      <SetupBuildInChat mode={mode} tour={tour} />
    </div>
  );
}

/** In the chat, while it builds (frames 09–11). */
export const ChatWhileItBuilds: Story = {
  render: () => (
    <SetupState done={3} closed>
      <Chat />
    </SetupState>
  ),
};

/**
 * In the chat, once ready: the steps fold into one row (frame 13), and what
 * the card would have offered, had it not been closed before.
 */
export const ChatReady: Story = {
  render: () => (
    <SetupState done={6} closed ready>
      <Chat />
    </SetupState>
  ),
};

/** With the tour, where it is offered (`useSetupTour`). */
export const ChatReadyWithTour: Story = {
  render: () => (
    <SetupState done={6} closed ready>
      <Chat tour={() => {}} />
    </SetupState>
  ),
};
