import type { SourcePath } from "@valbuild/core";
import { isPathWithin } from "../../utils/sourcePath";
import type { GuideControl } from "./assistantGuide";
import type { TourMoveOn, TourStep } from "./tourSteps";
import type { ShellBreakpoint, ShellPanel } from "./types";

/**
 * What has to be opened for a tour step's target to be seen: the menu, panel,
 * phone pane or folder it is inside, or the page a field is on.
 *
 * A target is a marker in the DOM (`data-val-tour`), and a marker inside a
 * closed panel or a collapsed folder is not drawn, so the tour had nothing to
 * outline. Review on a phone is a row in the sheet behind the arrow; + New is
 * in the Pages panel; a page is in a folder; a field is on a page nobody has
 * opened. Each step now opens what its target is inside before it is
 * measured, the same way at every screen size the Studio has.
 *
 * The opening is said nowhere: the person sees the target appear, outlined.
 */
export type TourReveal = {
  /** A panel or sheet to open. */
  panel?: ShellPanel;
  /** On a phone, the pane to put in front. */
  pane?: "content" | "preview";
  /** Above a phone, open the page's preview. */
  canvas?: boolean;
  /** A row in Pages, by URL: its folders are expanded. */
  pageRow?: string;
  /** A row in Data, by module file path: its folders are expanded. */
  moduleRow?: string;
  /** A field: its page is opened in the editor. */
  field?: SourcePath;
};

/**
 * Where each of the Studio's controls is, per screen size. A control that is
 * on screen wherever the Studio is drawn needs nothing.
 *
 * A `Record` over `GuideControl`, so a control the assistant can point at
 * cannot be added without saying where it is. `e2e/http/tourReveal.spec.ts`
 * shows every one of them, at every size.
 */
const CONTROLS: Record<
  GuideControl,
  (breakpoint: ShellBreakpoint) => TourReveal
> = {
  // The rail above a tablet; below it the menu button stands in for all
  // four, and is always in the top bar.
  pages: () => ({}),
  media: () => ({}),
  data: () => ({}),
  settings: () => ({}),
  "new-page": () => ({ panel: "pages" }),
  // On a phone the top bar has no Review button: it is a row of the sheet
  // behind the arrow beside the primary button.
  review: (breakpoint) => (breakpoint === "mobile" ? { panel: "changes" } : {}),
  preview: () => ({}),
  publish: () => ({}),
  // On a phone the language filter is in the heading of the page that is
  // open, on the Content pane.
  locale: (breakpoint) => (breakpoint === "mobile" ? { pane: "content" } : {}),
  // On a phone the preview is a pane, and putting it in front is not enough
  // until it is open -- as the bottom bar's Preview does both.
  canvas: (breakpoint) =>
    breakpoint === "mobile"
      ? { pane: "preview", canvas: true }
      : { canvas: true },
};

function isGuideControl(name: string): name is GuideControl {
  return Object.prototype.hasOwnProperty.call(CONTROLS, name);
}

/** Which panel lists a module: Data for content, Media for a gallery. */
export type ModulePanels = {
  media: ReadonlySet<string>;
  /**
   * The modules Data lists. Not every module that is not a gallery: a page
   * router, the settings module and a hidden one are listed nowhere.
   */
  data: ReadonlySet<string>;
};

/** What to open for `step`'s target to be seen, at `breakpoint`. */
export function revealFor(
  step: Pick<TourStep, "target" | "field" | "page">,
  breakpoint: ShellBreakpoint,
  modules: ModulePanels,
): TourReveal {
  if (step.field !== undefined) {
    return { field: step.field };
  }
  const target = step.target;
  if (target === undefined) return {};
  if (target.startsWith("page:")) {
    return { panel: "pages", pageRow: target.slice("page:".length) };
  }
  if (target.startsWith("module:")) {
    const module = target.slice("module:".length);
    if (modules.media.has(module)) return { panel: "media" };
    // A panel that does not list it would only cover the screen.
    return modules.data.has(module) ? { panel: "data", moduleRow: module } : {};
  }
  // The Studio's own tour has targets the assistant cannot name -- `ai`,
  // `utility` -- and each is on screen where its step is shown.
  return isGuideControl(target) ? CONTROLS[target](breakpoint) : {};
}

/**
 * The reveal, without whatever the step is asking the person to do.
 *
 * A step that waits for Pages to be opened must not open Pages for them,
 * and one that waits for a field to be opened must not open it: that would
 * finish the step before anyone has read it, and teach nothing.
 */
export function withoutTheLesson(
  reveal: TourReveal,
  moveOn: TourMoveOn | undefined,
): TourReveal {
  if (moveOn === undefined) return reveal;
  const kept: TourReveal = { ...reveal };
  if (moveOn.type === "panel" && kept.panel === moveOn.panel) {
    delete kept.panel;
  }
  if (
    moveOn.type === "open" &&
    kept.field !== undefined &&
    isPathWithin(kept.field, moveOn.path)
  ) {
    delete kept.field;
  }
  return kept;
}
