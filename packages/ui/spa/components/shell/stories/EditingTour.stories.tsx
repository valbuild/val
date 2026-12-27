import type { Meta, StoryObj } from "@storybook/react";
import { useEffect } from "react";
import { initVal, Internal } from "@valbuild/core";
import { sourcePathOfChild } from "../../../utils/sourcePath";
import { Shell } from "../Shell";
import { mockSelectionIds, mockShellData } from "../mockShellData";
import { mockCanvasPage } from "../canvas/mockCanvasPage";
import { useShellTour } from "../shellTour";
import {
  EDITING_TOUR_STEPS,
  editingTourRun,
  reportPreviewPaths,
  type EditingTourStep,
  type TourPlace,
} from "../editingTour";

/**
 * The editing tour (`docs/plans/onboarding-tour.md`): a minute on how
 * editing works, offered by the assistant when a new site is ready or when
 * someone asks how the Studio works.
 *
 * The steps are fixed; the assistant only picks when to offer it and which
 * step to open at. Drawn as the assistant's (a ring, so the Studio and the
 * chat stay usable), with Next, Back and End tour. Set the viewport to a
 * phone to see every step as a card above the bottom bar.
 *
 * The page's heading is read from what the preview shows; here it is
 * handed in, since the mock canvas reports nothing.
 */
const meta: Meta<typeof TouredStudio> = {
  title: "Shell/EditingTour",
  component: TouredStudio,
  parameters: { layout: "fullscreen" },
  argTypes: {
    step: { control: "select", options: EDITING_TOUR_STEPS },
  },
};
export default meta;

const { s, c } = initVal();
const pageVal = c.define(
  "/app/page.val.ts",
  s.object({ hero: s.object({ title: s.string() }) }),
  { hero: { title: "Fresh bread daily" } },
);
const pagePath = Internal.getValPath(pageVal);
if (pagePath === undefined) throw new Error("A module always has a path");
const HEADING_PATH = sourcePathOfChild(
  sourcePathOfChild(pagePath, "hero"),
  "title",
);

function StartTour({
  step,
  heading,
  sketchpadOpen,
  place = "proposal",
}: {
  step: EditingTourStep;
  heading: string | null;
  sketchpadOpen: boolean;
  place?: TourPlace;
}) {
  const tour = useShellTour();
  useEffect(() => {
    if (tour === null) return;
    reportPreviewPaths(heading === null ? [] : [HEADING_PATH]);
    tour.start(
      editingTourRun({
        place,
        readSource: () =>
          heading === null ? undefined : { hero: { title: heading } },
        sketchpadOpen,
        step,
      }),
    );
    return () => reportPreviewPaths([]);
  }, [tour, step, heading, sketchpadOpen, place]);
  return (
    <div className="p-4 text-sm text-fg-secondary">
      The assistant&apos;s chat would be here.
    </div>
  );
}

function TouredStudio(props: {
  step: EditingTourStep;
  heading: string | null;
  sketchpadOpen: boolean;
  place?: TourPlace;
}) {
  return (
    <Shell
      data={mockShellData}
      theme="dark"
      onThemeChange={() => undefined}
      initialSelectionId={mockSelectionIds.home}
      initialPanel="ai"
      aiEnabled
      aiSlot={<StartTour {...props} />}
      canvasPage={mockCanvasPage}
      onNewPage={() => undefined}
      pendingChanges={1}
      onCompare={() => undefined}
      mode="http"
    />
  );
}

/** Step one names their own heading. */
export const Preview: StoryObj<typeof TouredStudio> = {
  args: { step: "preview", heading: "Fresh bread daily", sketchpadOpen: false },
};

/** No heading found on the page: the plain words. */
export const PreviewWithoutHeading: StoryObj<typeof TouredStudio> = {
  args: { step: "preview", heading: null, sketchpadOpen: false },
};

export const Fields: StoryObj<typeof TouredStudio> = {
  args: { step: "fields", heading: "Fresh bread daily", sketchpadOpen: false },
};

export const Proposal: StoryObj<typeof TouredStudio> = {
  args: { step: "proposal", heading: null, sketchpadOpen: false },
};

/** The same step on the site itself: no frame, so it points at Review. */
export const DraftsOnTheSite: StoryObj<typeof TouredStudio> = {
  args: {
    step: "proposal",
    heading: null,
    sketchpadOpen: false,
    place: "site",
  },
};

export const Assistant: StoryObj<typeof TouredStudio> = {
  args: { step: "assistant", heading: null, sketchpadOpen: false },
};

/** With the Sketchpad open, the assistant's step mentions it. */
export const AssistantWithSketchpad: StoryObj<typeof TouredStudio> = {
  args: { step: "assistant", heading: null, sketchpadOpen: true },
};

/** "How do I publish?" opens the tour here. */
export const Publish: StoryObj<typeof TouredStudio> = {
  args: { step: "publish", heading: null, sketchpadOpen: false },
};

export const Sketch: StoryObj<typeof TouredStudio> = {
  args: { step: "sketch", heading: null, sketchpadOpen: false },
};

export const OnAPhone: StoryObj<typeof TouredStudio> = {
  args: { step: "preview", heading: "Fresh bread daily", sketchpadOpen: false },
  parameters: { viewport: { defaultViewport: "mobile1" } },
};
