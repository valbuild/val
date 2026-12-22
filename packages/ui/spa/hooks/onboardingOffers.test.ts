import { assistantSystemPrompt } from "./assistantSystemPrompt";
import { NO_ASSISTANT_SETTINGS } from "./assistantSettings";
import { assistantTools } from "./assistantTools";
import { OfferSketchpadArgs, StartTourArgs } from "./onboardingOffers";

/**
 * The editing tour and the Sketchpad offer, as the assistant is given them:
 * `start_tour` where the tour can be shown, `offer_sketchpad` where
 * sketchpads are on, and the rules for when to offer either.
 */
const tools = (over: Partial<Parameters<typeof assistantTools>[0]>) =>
  assistantTools({
    guides: false,
    sketchpads: false,
    page: false,
    hosted: false,
    inProposal: false,
    pageCheck: false,
    webSearch: false,
    webSearchSetting: false,
    ...over,
  }).map((tool) => tool.name);

const prompt = (over: Partial<Parameters<typeof assistantSystemPrompt>[0]>) =>
  assistantSystemPrompt({
    codeMode: false,
    sketchpads: false,
    settings: NO_ASSISTANT_SETTINGS,
    webSearchSetting: false,
    page: false,
    code: null,
    pageCheck: false,
    projectInstructions: null,
    projectMap: null,
    ...over,
  });

describe("the editing tour, for the assistant", () => {
  test("start_tour is offered only where the tour can be shown", () => {
    expect(tools({})).not.toContain("start_tour");
    expect(tools({ tour: true })).toContain("start_tour");
  });

  test("its rules: start it when asked, offer it at most once, and when not to", () => {
    expect(prompt({})).not.toContain("## The editing tour");
    const withTour = prompt({ tour: true });
    expect(withTour).toContain("## The editing tour");
    expect(withTour).toContain('"how do I publish?" is step publish');
    expect(withTour).toContain("Offer it at most once in a conversation");
    expect(withTour).toContain("while the preview is being updated");
  });

  test("takes a step by its id, and nothing else", () => {
    expect(StartTourArgs.safeParse({ step: "publish" }).success).toBe(true);
    expect(StartTourArgs.safeParse({ offer: true }).success).toBe(true);
    expect(StartTourArgs.safeParse({ step: "pages" }).success).toBe(false);
  });
});

describe("the Sketchpad offer, for the assistant", () => {
  test("offer_sketchpad comes with the sketchpad tools", () => {
    expect(tools({})).not.toContain("offer_sketchpad");
    expect(tools({ sketchpads: true })).toContain("offer_sketchpad");
  });

  test("its rules replace the old question, and stop after Just build it", () => {
    const withSketchpads = prompt({ sketchpads: true });
    expect(withSketchpads).toContain("call offer_sketchpad first");
    expect(withSketchpads).toContain(
      "never again in a conversation where they said Just build it",
    );
    expect(withSketchpads).not.toContain('"Sketch it first" and "Just do it"');
    expect(OfferSketchpadArgs.safeParse({ about: "" }).success).toBe(false);
  });
});
