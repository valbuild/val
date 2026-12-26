import type { Meta, StoryObj } from "@storybook/react";
import {
  CloudUpload,
  GitCompareArrows,
  Globe,
  Rocket,
  SquareDashedMousePointer,
} from "lucide-react";
import { Button } from "../../designSystem/button";
import {
  PublishHandoffCard,
  StudioPublishPage,
  type HandoffState,
  type PublishPageResult,
  type PublishStep,
} from "../PublishHandoff";
import { HostPage } from "./HostPage";
import { OverlayCard, OverlayMenuButton } from "../OverlayMenu";
import { PublishSummaryView } from "../../PublishSummaryView";

/**
 * Publishing from the overlay, which cannot build: the site commits, and a
 * Studio tab builds and reports back.
 *
 * - **Overlay** — the card over the customer's site, in each state it passes
 *   through. Under it is the overlay's own Publish, icon only as it is there,
 *   in flight for as long as the tab is working. The message is asked for as it
 *   is today; confirming it is what opens the tab.
 * - **Studio tab** — the page the overlay opened, for one commit.
 *
 * The Studio's own status bar is in `Shell/PublishIndicator`.
 */
const meta: Meta = {
  title: "Shell/PublishHandoff",
  parameters: { layout: "fullscreen", backgrounds: { disable: true } },
};
export default meta;

type Theme = "dark" | "light";

function OverlayScene({
  state,
  theme = "dark",
  prompt = false,
}: {
  state: HandoffState;
  theme?: Theme;
  /** The message prompt, as today, before anything is handed off. */
  prompt?: boolean;
}) {
  const working =
    !prompt &&
    (state.kind === "opening" ||
      state.kind === "running" ||
      state.kind === "publishing");
  return (
    <div
      className="relative w-full overflow-hidden"
      style={{ height: "100svh" }}
    >
      <HostPage />
      <div
        data-mode={theme}
        className="absolute left-1/2 -translate-x-1/2 bottom-6 z-50 flex flex-col items-center gap-2"
      >
        {prompt ? (
          <OverlayCard className="w-[340px] text-sm">
            <PublishSummaryView
              value="Update the product 1 description"
              onChange={() => undefined}
              ai={{ status: "off" }}
              onUseAiSummary={() => undefined}
              onPublish={() => undefined}
              onClose={() => undefined}
              publishDisabled={false}
              isPublishing={false}
            />
          </OverlayCard>
        ) : (
          <PublishHandoffCard
            state={state}
            onShowTab={() => undefined}
            onReload={() => undefined}
            onOpenStudio={() => undefined}
            onBuildInTab={() => undefined}
            onDismiss={working ? undefined : () => undefined}
          />
        )}
        {/*
         * The overlay's own Publish, as it renders there: `PublishButton
         * compact`, icon only. In flight while the tab works on the commit, the
         * same icon as any publish in flight.
         */}
        <div className="inline-flex items-center gap-1 rounded-full bg-bg-float border border-border-float shadow-lg px-2 py-1.5">
          <OverlayMenuButton
            label="Select content to edit"
            icon={<SquareDashedMousePointer size={16} />}
          />
          <OverlayMenuButton
            label="Review changes in Studio"
            icon={<GitCompareArrows size={16} />}
          />
          <Button
            className="h-8 w-8 p-0 rounded-full"
            aria-label={working ? "Publishing" : "Publish"}
          >
            <span className="grid size-4 shrink-0 place-items-center">
              {working ? (
                <CloudUpload size={16} className="animate-pulse" />
              ) : (
                <Rocket size={16} />
              )}
            </span>
          </Button>
          <OverlayMenuButton
            label="Open Val Studio"
            icon={<Globe size={16} />}
          />
        </div>
      </div>
    </div>
  );
}

type OverlayStory = StoryObj<typeof OverlayScene>;

/**
 * Publish, pressed in the overlay: the message is asked for exactly as today.
 * Pressing Publish in here is what opens the Studio tab, in the same click, so
 * the browser lets it open.
 */
export const OverlayMessage: OverlayStory = {
  render: () => <OverlayScene prompt state={{ kind: "opening" }} />,
};

/** The moment after the message: the tab is open and the save is running. */
export const OverlayOpening: OverlayStory = {
  render: () => <OverlayScene state={{ kind: "opening" }} />,
};

/** The tab reports each step as it goes, with the time so far. */
export const OverlayBuilding: OverlayStory = {
  render: () => (
    <OverlayScene
      state={{ kind: "running", step: "Building", elapsedMs: 12_000 }}
    />
  ),
};

export const OverlayUploading: OverlayStory = {
  render: () => (
    <OverlayScene
      state={{ kind: "running", step: "Uploading 3 of 7", elapsedMs: 19_000 }}
    />
  ),
};

/** Live and served here. The page itself is still the one it loaded with. */
export const OverlayLive: OverlayStory = {
  render: () => <OverlayScene state={{ kind: "live", ms: 42_000 }} />,
};

/** The browser blocked the tab. Nothing is lost; one click finishes it. */
export const OverlayTabBlocked: OverlayStory = {
  render: () => <OverlayScene state={{ kind: "blocked" }} />,
};

/**
 * Publish of content alone: it needs no build, so no tab opens and the page
 * publishes it itself. Then Live, as above (`ownPublishCard`).
 */
export const OverlayPublishingContent: OverlayStory = {
  render: () => <OverlayScene state={{ kind: "publishing" }} />,
};

/**
 * Pressed as content alone, and the server builds it after all -- a file
 * the page did not know about, or a live build too old to show new content.
 * One tap opens the tab that builds it.
 */
export const OverlayNeedsBuilder: OverlayStory = {
  render: () => <OverlayScene state={{ kind: "needs-builder" }} />,
};

export const OverlayFailed: OverlayStory = {
  render: () => (
    <OverlayScene
      state={{
        kind: "failed",
        message:
          "The new version could not be uploaded. Nothing on the live site changed. Publish again to retry.",
        details: "PUT /publish/9d74a699/files answered 502 Bad Gateway",
      }}
    />
  ),
};

/**
 * Blocked, not broken: a developer's push to the content files is not live
 * yet, so Val did not publish on top of it. The changes are kept.
 */
export const OverlayBlockedByADevelopersPush: OverlayStory = {
  render: () => (
    <OverlayScene
      state={{
        kind: "failed",
        message:
          "A developer changed src/content/deck.val.ts, and the site is not built from their change yet. Your changes are kept: publish again once the Studio has updated with theirs.",
        followed: true,
        waiting: true,
      }}
    />
  ),
};

export const OverlayBuildingLight: OverlayStory = {
  render: () => (
    <OverlayScene
      theme="light"
      state={{ kind: "running", step: "Building", elapsedMs: 12_000 }}
    />
  ),
};

export const OverlayLiveLight: OverlayStory = {
  render: () => (
    <OverlayScene theme="light" state={{ kind: "live", ms: 42_000 }} />
  ),
};

const STEPS = [
  "Loading the builder",
  "Reading the site",
  "Building",
  "Uploading",
  "Checking the site renders",
  "Going live",
  "Waiting for the site to show it",
];

/** The step list at a point in the publish: done up to `current`. */
function stepsAt(current: number, times: number[]): PublishStep[] {
  return STEPS.map((label, i) => ({
    label,
    status: i < current ? "done" : i === current ? "current" : "todo",
    ms: times[i],
  }));
}

function StudioTab({
  steps,
  elapsedMs,
  result,
  theme = "dark",
}: {
  steps: PublishStep[];
  elapsedMs: number;
  result?: PublishPageResult;
  theme?: Theme;
}) {
  return (
    <div data-mode={theme} style={{ height: "100svh" }}>
      <StudioPublishPage
        jobId="j_7c41e09a"
        steps={steps}
        elapsedMs={elapsedMs}
        result={result}
        onViewSite={() => undefined}
        onOpenStudio={() => undefined}
        onClose={() => undefined}
      />
    </div>
  );
}

type TabStory = StoryObj<typeof StudioTab>;

export const StudioTabBuilding: TabStory = {
  render: () => (
    <StudioTab steps={stepsAt(2, [900, 200, 6_100])} elapsedMs={7_200} />
  ),
};

export const StudioTabGoingLive: TabStory = {
  render: () => (
    <StudioTab
      steps={stepsAt(5, [900, 200, 6_200, 3_100, 18_000, 2_400])}
      elapsedMs={30_800}
    />
  ),
};

/** Done: every step with its time, and the tab closes itself. */
export const StudioTabLive: TabStory = {
  render: () => (
    <StudioTab
      steps={stepsAt(7, [900, 200, 6_200, 3_100, 18_000, 2_400, 11_200])}
      elapsedMs={42_000}
      result={{ kind: "live", ms: 42_000, closingInS: 5 }}
    />
  ),
};

export const StudioTabFailed: TabStory = {
  render: () => (
    <StudioTab
      steps={[
        ...stepsAt(3, [900, 200, 6_200]).slice(0, 3),
        { label: "Uploading", status: "failed", ms: 2_100 },
        ...STEPS.slice(4).map(
          (label): PublishStep => ({ label, status: "todo" }),
        ),
      ]}
      elapsedMs={9_400}
      result={{
        kind: "failed",
        message:
          "The new version could not be uploaded. Nothing on the live site changed. Publish again to retry.",
        details: "PUT /publish/9d74a699/files answered 502 Bad Gateway",
      }}
    />
  ),
};

/**
 * The failure an iPhone met: a browser that cannot build.
 *
 * It used to lead with two HTTP headers and a SharedArrayBuffer. The sentence
 * now says what happened and where it does work; the technical text is folded
 * under Details, open here to show it.
 */
export const StudioTabBrowserCannotBuild: TabStory = {
  render: () => (
    <StudioTab
      steps={[
        { label: "Saving your change", status: "done", ms: 400 },
        { label: "Loading the builder", status: "failed", ms: 0 },
        ...STEPS.slice(1).map(
          (label): PublishStep => ({ label, status: "todo" }),
        ),
      ]}
      elapsedMs={400}
      result={{
        kind: "failed",
        message:
          "This browser cannot build the site, so it could not be published from here. Publish from Chrome, Edge or Firefox on a computer.",
        details:
          "The bundler needs a cross-origin isolated page: it runs WebAssembly on worker threads that share memory, and a browser will not hand a SharedArrayBuffer to a worker without it. Serve the page Val is mounted in with 'Cross-Origin-Opener-Policy: same-origin' and 'Cross-Origin-Embedder-Policy: require-corp'.",
      }}
    />
  ),
};

export const StudioTabLiveLight: TabStory = {
  render: () => (
    <StudioTab
      theme="light"
      steps={stepsAt(7, [900, 200, 6_200, 3_100, 18_000, 2_400, 11_200])}
      elapsedMs={42_000}
      result={{ kind: "live", ms: 42_000, closingInS: 5 }}
    />
  ),
};
