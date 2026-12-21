import type { SourcePath } from "@valbuild/core";
import {
  editingTourIndex,
  editingTourSteps,
  isEditingTourStep,
  pickHeading,
} from "./editingTour";

const at = (path: string) => path as SourcePath;
const PAGE = "/app/page.val.ts";

function valuesOf(values: Record<string, unknown>) {
  return (path: SourcePath) => values[path];
}

describe("the editing tour", () => {
  test("is five steps and a closing card, in a fixed order", () => {
    const steps = editingTourSteps({ heading: null, sketchpadOpen: false });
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
      undefined,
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
      heading,
      sketchpadOpen: false,
    });
    expect(preview.body).toContain("“Fresh bread daily”");
    expect(preview.page).toBe(heading.path);
    expect(fields.field).toBe(heading.path);
  });

  test("says it plainly when there is no heading", () => {
    const [preview, fields] = editingTourSteps({
      heading: null,
      sketchpadOpen: false,
    });
    expect(preview.body).toBe(
      "Click any text or image on the page to edit it.",
    );
    expect(preview.page).toBeUndefined();
    expect(fields.field).toBeUndefined();
  });

  test("mentions the Sketchpad at the assistant's step when it is open", () => {
    const closed = editingTourSteps({ heading: null, sketchpadOpen: false })[3];
    const open = editingTourSteps({ heading: null, sketchpadOpen: true })[3];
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
