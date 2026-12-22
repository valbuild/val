import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { OFFER_COPY, OfferCard, type OfferRequest } from "./OfferCard";

/**
 * The assistant's two onboarding offers, in the chat: the editing tour
 * (`start_tour` with `offer`, or the setup card's ready-time offer) and
 * sketching a page together first (`offer_sketchpad`).
 *
 * Each asks once, with two buttons, and folds to a line saying what was
 * chosen. The whole tour, in the Studio, is `Shell/EditingTour`.
 */
const meta: Meta<typeof Interactive> = {
  title: "Components/AIChat/Offers",
  component: Interactive,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-[420px] bg-bg-primary p-4">
        <Story />
      </div>
    ),
  ],
};
export default meta;

/** Pressable: either button folds the card to what was chosen. */
function Interactive({
  kind,
  text,
  state: initial = "asking",
}: {
  kind: OfferRequest["kind"];
  text: string;
  state?: OfferRequest["state"];
}) {
  const [state, setState] = useState<OfferRequest["state"]>(initial);
  return (
    <OfferCard
      request={{ kind, text, state }}
      onAccept={() => setState("accepted")}
      onDecline={() => setState("declined")}
    />
  );
}

/** Right after a new site's first version is ready. */
export const TourWhenReady: StoryObj<typeof Interactive> = {
  args: { kind: "tour", text: OFFER_COPY.tour.ready },
};

/** Asked how the Studio works. */
export const TourWhenAsked: StoryObj<typeof Interactive> = {
  args: { kind: "tour", text: OFFER_COPY.tour.asked },
};

export const TourAccepted: StoryObj<typeof Interactive> = {
  args: { kind: "tour", text: OFFER_COPY.tour.asked, state: "accepted" },
};

export const TourDeclined: StoryObj<typeof Interactive> = {
  args: { kind: "tour", text: OFFER_COPY.tour.asked, state: "declined" },
};

/** Asked to write a page together. */
export const Sketchpad: StoryObj<typeof Interactive> = {
  args: { kind: "sketchpad", text: OFFER_COPY.sketchpad.asked },
};

export const SketchpadAccepted: StoryObj<typeof Interactive> = {
  args: {
    kind: "sketchpad",
    text: OFFER_COPY.sketchpad.asked,
    state: "accepted",
  },
};

/** Just build it: not offered again in this chat. */
export const SketchpadDeclined: StoryObj<typeof Interactive> = {
  args: {
    kind: "sketchpad",
    text: OFFER_COPY.sketchpad.asked,
    state: "declined",
  },
};
