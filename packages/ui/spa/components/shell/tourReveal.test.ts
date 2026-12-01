import type { SourcePath } from "@valbuild/core";
import { isSourcePath } from "../../utils/sourcePath";
import { GUIDE_CONTROLS, type GuideControl } from "./assistantGuide";
import { revealFor, withoutTheLesson, type TourReveal } from "./tourReveal";
import type { ShellBreakpoint } from "./types";

function sourcePath(value: string): SourcePath {
  if (!isSourcePath(value)) throw new Error(`not a source path: ${value}`);
  return value;
}

const MODULES = {
  media: new Set(["/content/media.val.ts"]),
  data: new Set(["/content/footer.val.ts"]),
};
const SIZES: ShellBreakpoint[] = ["mobile", "tablet", "desktop"];

/**
 * What each control needs opened, at each size. Written out whole so a change
 * to where something lives is a change here that someone has to read.
 */
const EXPECTED: Record<GuideControl, Record<ShellBreakpoint, TourReveal>> = {
  pages: { mobile: {}, tablet: {}, desktop: {} },
  media: { mobile: {}, tablet: {}, desktop: {} },
  data: { mobile: {}, tablet: {}, desktop: {} },
  settings: { mobile: {}, tablet: {}, desktop: {} },
  "new-page": {
    mobile: { panel: "pages" },
    tablet: { panel: "pages" },
    desktop: { panel: "pages" },
  },
  review: { mobile: { panel: "changes" }, tablet: {}, desktop: {} },
  preview: { mobile: {}, tablet: {}, desktop: {} },
  publish: { mobile: {}, tablet: {}, desktop: {} },
  locale: { mobile: { pane: "content" }, tablet: {}, desktop: {} },
  canvas: {
    mobile: { pane: "preview", canvas: true },
    tablet: { canvas: true },
    desktop: { canvas: true },
  },
};

describe("revealFor", () => {
  test("every control the assistant can name, at every size", () => {
    // `EXPECTED` is a Record over every control, so none is left out.
    expect(Object.keys(EXPECTED).sort()).toEqual(
      Object.keys(GUIDE_CONTROLS).sort(),
    );
    for (const [control, bySize] of Object.entries(EXPECTED)) {
      for (const size of SIZES) {
        expect([
          control,
          size,
          revealFor({ target: control }, size, MODULES),
        ]).toEqual([control, size, bySize[size]]);
      }
    }
  });

  test("a page row opens Pages and the folders it is in", () => {
    expect(revealFor({ target: "page:/blog/a" }, "mobile", MODULES)).toEqual({
      panel: "pages",
      pageRow: "/blog/a",
    });
  });

  test("a module row opens the panel that lists it", () => {
    expect(
      revealFor(
        { target: "module:/content/footer.val.ts" },
        "desktop",
        MODULES,
      ),
    ).toEqual({ panel: "data", moduleRow: "/content/footer.val.ts" });
    // A gallery is in Media, which has no folders to open.
    expect(
      revealFor({ target: "module:/content/media.val.ts" }, "desktop", MODULES),
    ).toEqual({ panel: "media" });
    // A page router, the settings module, a hidden one: listed nowhere, so
    // no panel is opened that would only cover the screen.
    expect(
      revealFor(
        { target: "module:/app/blog/[slug]/page.val.ts" },
        "mobile",
        MODULES,
      ),
    ).toEqual({});
  });

  test("a field opens its page", () => {
    const field = sourcePath('/content/footer.val.ts?p="title"');
    expect(revealFor({ field }, "tablet", MODULES)).toEqual({ field });
  });

  test("the Studio's own targets need nothing", () => {
    for (const target of ["ai", "utility"]) {
      expect(revealFor({ target }, "mobile", MODULES)).toEqual({});
    }
    expect(revealFor({}, "mobile", MODULES)).toEqual({});
  });
});

describe("withoutTheLesson", () => {
  test("a step waiting for Pages does not open Pages", () => {
    expect(
      withoutTheLesson(
        { panel: "pages", pageRow: "/blog" },
        {
          type: "panel",
          panel: "pages",
        },
      ),
    ).toEqual({ pageRow: "/blog" });
  });

  test("a step waiting for a field to be opened does not open it", () => {
    const page = sourcePath('/app/blog/[slug]/page.val.ts?p="/blog/a"');
    const title = sourcePath(
      '/app/blog/[slug]/page.val.ts?p="/blog/a"."title"',
    );
    expect(
      withoutTheLesson({ field: title }, { type: "open", path: page }),
    ).toEqual({});
  });

  test("anything else is opened", () => {
    expect(
      withoutTheLesson(
        { panel: "pages" },
        {
          type: "newPage",
          path: sourcePath('/app/blog/[slug]/page.val.ts?p="/blog/b"'),
        },
      ),
    ).toEqual({ panel: "pages" });
    expect(withoutTheLesson({ panel: "changes" }, undefined)).toEqual({
      panel: "changes",
    });
  });
});
