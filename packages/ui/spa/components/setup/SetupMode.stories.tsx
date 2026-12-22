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
  type SetupTabState,
} from "../../hooks/setupMode";
import { reportCodeMode } from "../../proposals/codeMode";
import {
  BeingBuiltNote,
  PromptCard,
  SetupBuildInChat,
  SetupBuildPill,
  SetupPromptCard,
  SetupStatusNotice,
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
 * - Closed: the pill in the preview's header, the status bar's words, the
 *   note over the fields, and the build in the chat -- as it goes, and
 *   folded into one row once ready.
 *
 * The stores are set as the Studio sets them: the thread from content, code
 * mode from the top bar, and the steps through `report_build_steps`.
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

/** The stores, as the Studio has them at this point of the build. */
function SetupState({
  done = 0,
  planned = true,
  closed = false,
  ready = false,
  arriving = false,
  tab = {},
  children,
}: {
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
    resetSetupTab(
      arriving ? tab : { located: true, setupAnswered: true, ...tab },
    );
    setArrivalSetupId(arriving ? "setup-1" : null);
    reportCodeMode({ name: PROPOSAL, displayName: "First version", on: true });
    reportProposalFacts(
      new Map([[PROPOSAL, { built: ready, published: false }]]),
      { url: "https://bergen-bakery.valstart.dev", domainsUrl: null },
    );
    if (planned) {
      reportBuildSteps(PLAN);
      for (const step of PLAN.steps.slice(0, done)) {
        reportBuildSteps({ done: step.id, detail: step.detail });
      }
    }
    setConversationThread({
      setup: setup({
        card: { closed },
        firstVersion: {
          status: ready ? "ready" : "building",
          proposal: PROPOSAL,
        },
      }),
      segments: [],
    });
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

function OverThePreview({
  stayWhenReady = false,
}: {
  stayWhenReady?: boolean;
}) {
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
      <SetupPromptCard stayWhenReady={stayWhenReady} />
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

/** Arrived: the assistant is reading the prompt, and has not planned yet. */
export const CardReadingThePrompt: Story = {
  render: () => (
    <SetupState planned={false}>
      <OverThePreview />
    </SetupState>
  ),
};

/** The plan is made, and the second step is being worked on (frame 06/07). */
export const CardBuilding: Story = {
  render: () => (
    <SetupState done={1}>
      <OverThePreview />
    </SetupState>
  ),
};

/**
 * Built while the card was still open, as it looks for the moment before it
 * goes into the assistant by itself (held here to be seen).
 */
export const CardReady: Story = {
  render: () => (
    <SetupState done={6} ready>
      <OverThePreview stayWhenReady />
    </SetupState>
  ),
};

/** The first turn failed: what was built is kept, and Try again carries on. */
export const CardStopped: Story = {
  render: () => (
    <SetupState
      done={2}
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

/**
 * Closed: what the Studio says around the preview while it builds -- the
 * pill in the preview's header, the status bar, and the note over the
 * fields (frames 08–12).
 */
export const WhileItBuilds: Story = {
  render: () => (
    <SetupState done={2} closed>
      <div
        className="flex min-h-[100svh] flex-col gap-6 bg-bg-canvas p-6 font-sans text-fg-primary"
        data-mode="dark"
      >
        <div className="flex justify-center">
          <SetupBuildPill />
        </div>
        <div className="flex h-9 items-center rounded-lg border border-border-float bg-bg-float px-3">
          <span className="ml-auto">
            <SetupStatusNotice />
          </span>
        </div>
        <div className="max-w-sm rounded-lg border border-border-float bg-bg-float p-4">
          <BeingBuiltNote />
          <div className="h-8 rounded bg-bg-float-raised opacity-60" />
        </div>
      </div>
    </SetupState>
  ),
};

/** The build in the chat, as the assistant's first message follows it. */
function Chat() {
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
      <SetupBuildInChat mode={mode} />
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

/** In the chat, once ready: the steps fold into one row (frame 13). */
export const ChatReady: Story = {
  render: () => (
    <SetupState done={6} closed ready>
      <Chat />
    </SetupState>
  ),
};
