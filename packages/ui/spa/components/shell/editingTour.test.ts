import type { SourcePath } from "@valbuild/core";
import {
  editingTourIndex,
  editingTourSteps,
  isEditingTourStep,
  liveEditingTourSteps,
  pickHeading,
  reportPreviewLocation,
  reportPreviewPaths,
  resetPreviewReports,
  tourPlaceOf,
} from "./editingTour";

const at = (path: string) => path as SourcePath;
const PAGE = "/app/page.val.ts";

function valuesOf(values: Record<string, unknown>) {
  return (path: SourcePath) => values[path];
}

describe("the editing tour", () => {
  test("is five steps and a closing card, in a fixed order", () => {
    const steps = editingTourSteps({
      place: "proposal",
      heading: null,
      sketchpadOpen: false,
    });
    expect(steps.map((step) => step.id)).toEqual([
      "preview",
      "fields",
      "proposal",
      "assistant",
      "publish",
      "sketch",
    ]);
    expect(steps.map((step) => step.target)).toEqual([
      "canvas",
      // The Content switch, where the heading's field is not on screen.
      "content",
      "proposal",
      "ai",
      "publish",
      undefined,
    ]);
  });

  test("names the person's own heading on the page, and points at it twice", () => {
    const heading = {
      path: at(`${PAGE}?p="hero"."title"`),
      text: "Fresh bread daily",
    };
    const [preview, fields] = editingTourSteps({
      place: "proposal",
      heading,
      sketchpadOpen: false,
    });
    expect(preview.body).toContain("“Fresh bread daily”");
    expect(preview.page).toBe(heading.path);
    expect(fields.field).toBe(heading.path);
  });

  test("says it plainly when there is no heading", () => {
    const [preview, fields] = editingTourSteps({
      place: "proposal",
      heading: null,
      sketchpadOpen: false,
    });
    expect(preview.body).toBe(
      "Click any text or image on the page to edit it.",
    );
    expect(preview.page).toBeUndefined();
    expect(fields.field).toBeUndefined();
  });

  test("speaks of a proposal only in one, and of Save where Publish is Save", () => {
    const proposal = { name: "spring", branch: "val/p/spring" };
    const at = (place: ReturnType<typeof tourPlaceOf>) =>
      editingTourSteps({ place, heading: null, sketchpadOpen: false });

    const inProposal = at(tourPlaceOf("http", proposal));
    expect(inProposal[2].body).toContain("proposal");
    expect(inProposal[2].target).toBe("proposal");

    const onSite = at(tourPlaceOf("http", null));
    expect(onSite[2].body).not.toMatch(/proposal|frame/i);
    expect(onSite[2].target).toBe("review");
    expect(onSite[4].title).toContain("Publish");

    const local = at(tourPlaceOf("fs", null));
    expect(local[2].body).not.toMatch(/proposal|frame|publish/i);
    expect(local[2].target).toBe("review");
    expect(local[4].title).toContain("Save");
    expect(local[4].body).not.toMatch(/publish|on the site/i);
    // Same steps everywhere, so a step the assistant names is there.
    expect(local.map((step) => step.id)).toEqual(
      inProposal.map((step) => step.id),
    );
  });

  test("mentions the Sketchpad at the assistant's step when it is open", () => {
    const closed = editingTourSteps({
      place: "proposal",
      heading: null,
      sketchpadOpen: false,
    })[3];
    const open = editingTourSteps({
      place: "proposal",
      heading: null,
      sketchpadOpen: true,
    })[3];
    expect(closed.body).not.toContain("Sketchpad");
    expect(open.body).toContain("Sketchpad");
  });

  test("opens at a step by id, and at the first for one it does not know", () => {
    expect(editingTourIndex("publish")).toBe(4);
    expect(editingTourIndex(undefined)).toBe(0);
    expect(isEditingTourStep("publish")).toBe(true);
    expect(isEditingTourStep("pages")).toBe(false);
  });
});

describe("the page's heading", () => {
  test("is the hero's title, before a heading further down", () => {
    const paths = [
      at(`${PAGE}?p="nav"."title"`),
      at(`${PAGE}?p="hero"."title"`),
      at(`${PAGE}?p="sections".0."heading"`),
    ];
    expect(
      pickHeading(
        paths,
        valuesOf({
          [paths[0]]: "Menu",
          [paths[1]]: "Fresh bread daily",
          [paths[2]]: "Our cakes",
        }),
      ),
    ).toEqual({ path: paths[1], text: "Fresh bread daily" });
  });

  test("is the first heading on the page when there is no hero", () => {
    const paths = [
      at(`${PAGE}?p="sections".0."heading"`),
      at(`${PAGE}?p="sections".1."heading"`),
    ];
    expect(
      pickHeading(
        paths,
        valuesOf({ [paths[0]]: "About us", [paths[1]]: "Contact" }),
      )?.text,
    ).toBe("About us");
  });

  test("is never a long text, a link or something that is not a heading", () => {
    const paths = [
      at(`${PAGE}?p="hero"."body"`),
      at(`${PAGE}?p="hero"."title"`),
      at(`${PAGE}?p="link"."title"`),
    ];
    expect(
      pickHeading(
        paths,
        valuesOf({
          [paths[0]]: "Short",
          [paths[1]]: "x".repeat(120),
          [paths[2]]: "https://example.com",
        }),
      ),
    ).toBe(null);
    expect(pickHeading([], () => undefined)).toBe(null);
  });
});

describe("the editing tour's steps follow the preview", () => {
  afterEach(() => resetPreviewReports());

  it("names the heading once the page reports it, and keeps it", () => {
    const source = { hero: { title: "Fresh bread daily" } };
    const steps = liveEditingTourSteps({
      place: "proposal",
      readSource: (moduleFilePath) =>
        moduleFilePath === PAGE ? source : undefined,
      sketchpadOpen: false,
    });
    const before = steps.get();
    expect(before[0].body).toBe(
      "Click any text or image on the page to edit it.",
    );
    // Nothing reported: the same steps, so the tour does not render.
    expect(steps.get()).toBe(before);

    const heard = jest.fn();
    const stop = steps.subscribe(heard);
    const title = at(`${PAGE}?p="hero"."title"`);
    reportPreviewPaths([title]);
    expect(heard).toHaveBeenCalled();
    const after = steps.get();
    expect(after[0].body).toContain("“Fresh bread daily”");
    expect(after[0].page).toBe(title);
    expect(after[1].field).toBe(title);
    expect(steps.get()).toBe(after);

    // A page reloading reports nothing for a moment: the heading stays.
    reportPreviewPaths([]);
    expect(steps.get()).toBe(after);
    stop();
  });

  it("drops the heading on a page that has none, and names the next page's", () => {
    const OTHER = "/app/about/page.val.ts";
    const steps = liveEditingTourSteps({
      place: "proposal",
      readSource: (moduleFilePath) =>
        moduleFilePath === PAGE
          ? { hero: { title: "Fresh bread daily" } }
          : { text: "Baking since 1984.", title: "About the bakery" },
      sketchpadOpen: false,
    });
    reportPreviewPaths([at(`${PAGE}?p="hero"."title"`)]);
    expect(steps.get()[0].body).toContain("“Fresh bread daily”");

    // Another page, with nothing that reads as a heading.
    reportPreviewPaths([at(`${OTHER}?p="text"`)]);
    const without = steps.get();
    expect(without[0].body).toBe(
      "Click any text or image on the page to edit it.",
    );
    expect(without[0].page).toBeUndefined();
    // Or step two would open the other page's field, and leave this one.
    expect(without[1].field).toBeUndefined();
    expect(steps.get()).toBe(without);

    reportPreviewPaths([at(`${OTHER}?p="text"`), at(`${OTHER}?p="title"`)]);
    expect(steps.get()[0].body).toContain("“About the bakery”");
  });

  describe("an empty report", () => {
    const start = () =>
      liveEditingTourSteps({
        place: "proposal",
        readSource: () => ({ hero: { title: "Fresh bread daily" } }),
        sketchpadOpen: false,
      });
    const title = at(`${PAGE}?p="hero"."title"`);

    it("of the same page reloading keeps the heading, scrolled or not", () => {
      reportPreviewLocation({ path: "/" });
      reportPreviewPaths([title]);
      const steps = start();
      const named = steps.get();
      expect(named[0].page).toBe(title);

      const heard = jest.fn();
      const stop = steps.subscribe(heard);
      // Scrolling is reported too, and is no news.
      reportPreviewLocation({ path: "/" });
      reportPreviewLocation({ path: "/#menu" });
      expect(heard).not.toHaveBeenCalled();
      reportPreviewPaths([]);
      expect(steps.get()).toBe(named);
      stop();
    });

    it.each([
      ["the address first", ["location", "paths"]],
      ["the paths first", ["paths", "location"]],
    ])("of a page with no Val content drops it, %s", (_, order) => {
      reportPreviewLocation({ path: "/" });
      reportPreviewPaths([title]);
      const steps = start();
      expect(steps.get()[0].page).toBe(title);

      const heard = jest.fn();
      const stop = steps.subscribe(heard);
      for (const what of order) {
        if (what === "location") reportPreviewLocation({ path: "/login" });
        else reportPreviewPaths([]);
        steps.get();
      }
      // Whichever came last was told, so the card is drawn again.
      expect(heard).toHaveBeenCalledTimes(2);
      expect(steps.get()[0].page).toBeUndefined();
      expect(steps.get()[1].field).toBeUndefined();

      // Back again: named again.
      reportPreviewLocation({ path: "/" });
      reportPreviewPaths([title]);
      expect(steps.get()[0].page).toBe(title);
      stop();
    });

    it("keeps the heading of a page that said where it is only afterwards", () => {
      reportPreviewPaths([title]);
      const steps = start();
      reportPreviewLocation({ path: "/late" });
      steps.get();
      reportPreviewPaths([]);
      expect(steps.get()[0].page).toBeDefined();
    });
  });
});
