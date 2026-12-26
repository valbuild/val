import { z } from "zod";
import type { AITool } from "./useAIWebSocket";
import { EDITING_TOUR_STEPS } from "../components/shell/editingTour";

/**
 * Two things the assistant may offer someone new (`docs/plans/onboarding-tour.md`):
 *
 * - **The editing tour**, `start_tour`. Its steps are the Studio's and
 *   fixed (`editingTour.ts`): the assistant decides only when, and where to
 *   start. Asked how something works, it starts the tour, or the one step
 *   that answers; unasked, it offers it with Show me / Not now.
 * - **Sketching a page together first**, `offer_sketchpad`: Sketch it
 *   together / Just build it, before a page or a big section is written.
 *   The Sketchpad's own tools do the rest.
 *
 * The Studio's own offer of the tour, once a new site's first version is
 * ready, is not the assistant's: it is drawn by the chat (`SetupBuildInChat`).
 */

export const StartTourArgs = z.object({
  step: z.enum(EDITING_TOUR_STEPS).optional(),
  offer: z.boolean().optional(),
});

export const START_TOUR_TOOL: AITool = {
  name: "start_tour",
  description:
    "Show the person the Studio's one-minute tour of how editing works: the preview, the fields, the proposal, the assistant, Publish. Its steps are fixed; you choose only where it starts. " +
    "When the person asked how something works, start it straight away, at the step that answers them (`step`), or from the start. " +
    "To offer it when they did not ask, set `offer: true`: they see Show me / Not now, and the call answers with what they chose.",
  parameters: {
    type: "object",
    properties: {
      step: {
        type: "string",
        enum: [...EDITING_TOUR_STEPS],
        description:
          "Where to start: preview (editing on the page), fields (the same content as a form), proposal (where changes wait: safe, and not live yet), assistant (asking for changes), publish (making it live), sketch (writing a page together). Leave out for the whole tour.",
      },
      offer: {
        type: "boolean",
        description:
          "Ask first, with Show me / Not now. Only for a tour the person did not ask for.",
      },
    },
  },
  // An offer waits on the person, as a question does.
  timeoutMs: null,
};

export const OfferSketchpadArgs = z.object({
  about: z.string().min(1),
});

export const OFFER_SKETCHPAD_TOOL: AITool = {
  name: "offer_sketchpad",
  description:
    "Before writing a page or a big section with the person, offer to sketch it together first: they see Sketch it together / Just build it, and the call answers with what they chose. " +
    "Not for small edits. After Just build it, do not offer it again in this chat.",
  parameters: {
    type: "object",
    properties: {
      about: {
        type: "string",
        description:
          "What would be sketched, in a few words: 'the About page', 'the menu section'.",
      },
    },
    required: ["about"],
  },
  timeoutMs: null,
};

/** What the assistant is told about the tour, where it can be shown. */
export const TOUR_PROMPT_SECTION = `

## The editing tour
The Studio has a fixed one-minute tour of how editing works: the preview (click text or images on the page to edit them), the fields, where changes wait (in the proposal, or as drafts: safe, and not live yet), the assistant, and Publish. You never write its steps or explain them all in words: start it with start_tour.
- When someone asks how the Studio works, how to edit, or how to publish, call start_tour without offer: the whole tour, or with \`step\` the one step that answers them ("how do I publish?" is step publish).
- To offer it when nobody asked, call start_tour with offer: true. Offer it at most once in a conversation, and never: to someone who has finished or turned it down (the tool says so), in the middle of a task, while the preview is being updated, or to someone who clearly knows the Studio already.
- While the tour is open the person can still write to you: answer them, and they carry on with it.`;

/** What replaces the Sketchpad's offer rule, where sketchpads are on. */
export const SKETCHPAD_OFFER_RULES = `- When the person wants to work on content together -- "let's write the About page", "help me with the menu", a new page or a big section -- call offer_sketchpad first. Not for small edits ("change the heading"), and never again in a conversation where they said Just build it.
- When they choose Sketch it together: create_sketchpad with your first draft, then highlight_sketchpad_blocks on the blocks you most want their input on (opening hours, prices, names you made up), and tell them to change what they like and press Build. Build sends you a message: then read the sketchpad and build it.
- When they choose Just build it: build it now, without a sketch.`;
