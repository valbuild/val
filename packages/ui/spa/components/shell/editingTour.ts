import { useSyncExternalStore } from "react";
import { Internal, type ModuleFilePath, type SourcePath } from "@valbuild/core";
import { EDITING_TOUR_COPY } from "./tourCopy";
import type { TourRun, TourStep, TourStepsSource } from "./tourSteps";
import { valueAtPath } from "../../hooks/sourceAtPath";
import { markTour } from "../../hooks/tourSeen";

/**
 * The editing tour (`docs/plans/onboarding-tour.md`): a minute on how
 * editing works, for someone whose site was just made on val.build, or who
 * asks how it works.
 *
 * The steps are FIXED and live here; the assistant never writes them. It
 * only decides when to offer the tour and which step to open at
 * (`start_tour`). Each step is a highlight on the real control and one
 * sentence:
 *
 * 1. The preview, naming the person's own heading where the page has one.
 * 2. The fields: the same content, as a form.
 * 3. Where changes wait: in a proposal, its frame (purple unless the project
 *    themes it) means safe, and not live yet; elsewhere, Review (`TourPlace`).
 * 4. The assistant: ask in plain words (and the Sketchpad, when it is open).
 * 5. Publish.
 *
 * and a closing card that points at the Sketchpad.
 */

/** The steps, by id, in order: what `start_tour`'s `step` names. */
export const EDITING_TOUR_STEPS = [
  "preview",
  "fields",
  "proposal",
  "assistant",
  "publish",
  "sketch",
] as const;

export type EditingTourStep = (typeof EDITING_TOUR_STEPS)[number];

export function isEditingTourStep(value: unknown): value is EditingTourStep {
  return (
    typeof value === "string" &&
    (EDITING_TOUR_STEPS as readonly string[]).includes(value)
  );
}

/** A heading on the page in the preview: its words and where it is. */
export type TourHeading = { path: SourcePath; text: string };

/**
 * Which Studio this is: a proposal's, the site's own, or one on a
 * developer's machine. Only a proposal has the frame, and only the first two
 * have a Publish -- locally it is Save.
 */
export type TourPlace = "proposal" | "site" | "local";

export function tourPlaceOf(
  mode: "http" | "fs" | "unknown",
  proposal: object | null,
): TourPlace {
  if (proposal !== null) return "proposal";
  return mode === "fs" ? "local" : "site";
}

/** The step about changes being safe, true to where it is shown. */
const SAFE_STEP: Record<
  TourPlace,
  Pick<TourStep, "title" | "body" | "target">
> = {
  proposal: { ...EDITING_TOUR_COPY.proposal, target: "proposal" },
  site: { ...EDITING_TOUR_COPY.draftsOnSite, target: "review" },
  local: { ...EDITING_TOUR_COPY.draftsLocally, target: "review" },
};

/**
 * The editing tour, for what is on screen: which Studio it is, the heading
 * the preview shows, if one was found, and whether the Sketchpad is open.
 */
export function editingTourSteps({
  place,
  heading,
  sketchpadOpen,
}: {
  place: TourPlace;
  heading: TourHeading | null;
  sketchpadOpen: boolean;
}): TourStep[] {
  return [
    {
      id: "preview",
      ...(heading === null
        ? EDITING_TOUR_COPY.preview
        : EDITING_TOUR_COPY.previewWithHeading(heading.text)),
      target: "canvas",
      // The page outlines its own heading: it is a frame, only it can.
      ...(heading !== null ? { page: heading.path } : {}),
    },
    {
      id: "fields",
      ...EDITING_TOUR_COPY.fields,
      // The same heading as a field, opened in the editor and ringed; the
      // Content switch where there is no heading, or it is not on screen.
      target: "content",
      ...(heading !== null ? { field: heading.path } : {}),
    },
    { id: "proposal", ...SAFE_STEP[place] },
    {
      id: "assistant",
      ...(sketchpadOpen
        ? EDITING_TOUR_COPY.assistantWithSketchpad
        : EDITING_TOUR_COPY.assistant),
      target: "ai",
      panel: "ai",
    },
    {
      id: "publish",
      ...(place === "local"
        ? EDITING_TOUR_COPY.save
        : EDITING_TOUR_COPY.publish),
      target: "publish",
    },
    { id: "sketch", ...EDITING_TOUR_COPY.sketch },
  ];
}

/** Where a step is in the tour; the first step for one it does not have. */
export function editingTourIndex(step: EditingTourStep | undefined): number {
  return step === undefined ? 0 : Math.max(0, EDITING_TOUR_STEPS.indexOf(step));
}

/** Reads a module's source as it is now, `undefined` when not loaded. */
export type ReadModuleSource = (moduleFilePath: ModuleFilePath) => unknown;

/**
 * The editing tour as a run for the shell (`ShellTour.start`): drawn as the
 * assistant's (a ring, so the Studio -- and the chat -- stay usable under
 * it), with End tour, opening at `step`. Finished, it is not offered again;
 * ended part way from the start, it counts as turned down. A tour opened at
 * one step to answer a question is an answer, not a refusal, when ended.
 *
 * Its steps follow the preview (`liveSteps`): asked from a Studio with no
 * page open, the tour opens the preview at step one, and the heading is
 * named once the page has reported where its content is.
 */
export function editingTourRun({
  place,
  readSource,
  sketchpadOpen,
  step,
}: {
  place: TourPlace;
  readSource: ReadModuleSource;
  sketchpadOpen: boolean;
  step?: EditingTourStep;
}): TourRun {
  const startAt = editingTourIndex(step);
  let finished = false;
  const liveSteps = liveEditingTourSteps({
    place,
    readSource,
    sketchpadOpen,
  });
  return {
    steps: liveSteps.get(),
    liveSteps,
    from: "assistant",
    startAt,
    endButton: true,
    onFinish: () => {
      finished = true;
      markTour("completed");
    },
    onClose: () => {
      if (!finished && startAt === 0) markTour("dismissed");
    },
  };
}

/**
 * The editing tour's steps, following the preview. A page reloading reports
 * no paths for a moment, and its heading is kept through that, so the card
 * does not flicker. On another page the heading goes unless that page has one
 * of its own -- whether it reports paths with no heading among them or, with
 * no Val content at all, none ever: step one would name something that is not
 * on screen, and step two would open it, away from this page. Which of the
 * two an empty report is, the page's own address says.
 */
export function liveEditingTourSteps({
  place,
  readSource,
  sketchpadOpen,
}: {
  place: TourPlace;
  readSource: ReadModuleSource;
  sketchpadOpen: boolean;
}): TourStepsSource {
  let heading = headingOnPreview(readSource);
  /** The page `heading` was found on; `null` where it has not said. */
  let headingPage = previewPage;
  let steps = editingTourSteps({ place, heading, sketchpadOpen });
  let lookedAt = previewPathsNow();
  const show = (next: TourHeading | null) => {
    if (next?.path === heading?.path && next?.text === heading?.text) return;
    heading = next;
    steps = editingTourSteps({ place, heading, sketchpadOpen });
  };
  return {
    subscribe,
    get: () => {
      const paths = previewPathsNow();
      if (paths.length === 0) {
        lookedAt = paths;
        const elsewhere =
          headingPage !== null &&
          previewPage !== null &&
          headingPage !== previewPage;
        if (elsewhere) show(null);
        return steps;
      }
      // Looked again while none is found: the page may have reported
      // before its module's source had loaded.
      if (paths !== lookedAt || heading === null) {
        lookedAt = paths;
        show(headingOnPreview(readSource));
        headingPage = previewPage;
      } else {
        // Reported before the page said where it is.
        headingPage ??= previewPage;
      }
      return steps;
    },
  };
}

/**
 * The heading on the page in the preview, read from the content as it is
 * now (`readSource` gives a module's source).
 */
export function headingOnPreview(
  readSource: ReadModuleSource,
): TourHeading | null {
  return pickHeading(previewPathsNow(), (path) => {
    const [moduleFilePath, modulePath] =
      Internal.splitModuleFilePathAndModulePath(path);
    const source = readSource(moduleFilePath);
    if (source === undefined) return undefined;
    const at = valueAtPath(
      source,
      modulePath === "" ? undefined : Internal.splitModulePath(modulePath),
    );
    return at.status === "found" ? at.value : undefined;
  });
}

/** A key that names a heading, best first. */
const HEADING_KEYS = /^(title|heading|headline|h1|header|tagline)$/i;
/** Where a page's main heading usually is. */
const HERO_KEYS = /hero|banner|intro|masthead|header|top/i;

/**
 * The page's main heading, from the paths the preview shows (in the order
 * the page has them) and what each holds: a short text under a key that
 * names a heading, the one in the hero first, the first on the page after
 * that. `null` when there is none, and the tour says it plainly.
 */
export function pickHeading(
  paths: readonly SourcePath[],
  valueAt: (path: SourcePath) => unknown,
): TourHeading | null {
  let best: { heading: TourHeading; score: number; order: number } | null =
    null;
  paths.forEach((path, order) => {
    const keys = keysOf(path);
    const last = keys[keys.length - 1];
    if (last === undefined || !HEADING_KEYS.test(last)) return;
    const value = valueAt(path);
    if (typeof value !== "string") return;
    const text = value.trim().replace(/\s+/g, " ");
    if (text.length < 2 || text.length > 80 || /^https?:\/\//.test(text)) {
      return;
    }
    const inHero = keys.slice(0, -1).some((key) => HERO_KEYS.test(key));
    const score = (inHero ? 4 : 0) + (/^(title|heading)$/i.test(last) ? 1 : 0);
    if (
      best === null ||
      score > best.score ||
      (score === best.score && order < best.order)
    ) {
      best = { heading: { path, text }, score, order };
    }
  });
  return best === null ? null : (best as { heading: TourHeading }).heading;
}

/** The keys of a source path, below its module. */
function keysOf(path: SourcePath): string[] {
  const [, modulePath] = Internal.splitModuleFilePathAndModulePath(path);
  return modulePath === "" ? [] : Internal.splitModulePath(modulePath);
}

/*
 * The paths the preview shows, as `ValShell` hears them from the page:
 * what the tour finds the heading in. Moves when the page does, never with
 * a field write.
 */
let previewPaths: readonly SourcePath[] = [];
const listeners = new Set<() => void>();

export function reportPreviewPaths(paths: readonly SourcePath[]): void {
  if (paths === previewPaths) return;
  previewPaths = paths;
  for (const listener of listeners) listener();
}

/** The path of the page in the preview, as the page says it. */
let previewPage: string | null = null;

/**
 * The page says where it is: on loading, when it goes to another page, and
 * as it is scrolled, which is nothing to anyone here.
 */
export function reportPreviewLocation({ path }: { path: string }): void {
  const page = path.split(/[?#]/, 1)[0];
  if (page === previewPage) return;
  previewPage = page;
  for (const listener of listeners) listener();
}

/** For tests: as before any page was shown. */
export function resetPreviewReports(): void {
  previewPaths = [];
  previewPage = null;
}

/** The paths the preview shows now, for code outside React. */
export function previewPathsNow(): readonly SourcePath[] {
  return previewPaths;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePreviewPaths(): readonly SourcePath[] {
  return useSyncExternalStore(subscribe, previewPathsNow, previewPathsNow);
}
