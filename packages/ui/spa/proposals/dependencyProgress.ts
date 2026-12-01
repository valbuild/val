import { useSyncExternalStore } from "react";
import type { ProposalCodeState } from "../components/proposals/types";

/**
 * What a person is told while a change's dependencies are worked on: Val
 * Build works out the versions (a lockfile), then installs them and builds
 * them for the site (the proposal's own layer), and only then builds the
 * change. Rare, and minutes long the first time, so it says what is
 * happening, what for, and roughly how long
 * (`docs/handoff/code-mode-auto-build-plan.md`).
 *
 * The estimates are admin's for an upgrade's same steps
 * (`web-components/src/admin-upgrade/timeline.ts` in valbuild/home,
 * `TYPICAL_MS`), measured on the loop and production.
 */

/** How long working out the versions usually takes. */
export const TYPICAL_VERSIONS_MS = 15_000;
/** How long installing and building the dependencies usually takes. */
export const TYPICAL_INSTALL_MS = 75_000;

export type DependencyProgress =
  | { state: "idle" }
  | { state: "versions"; since: number }
  | { state: "installing"; since: number }
  /**
   * `details`: what Val Build said, for Details. `fixable`: the change is
   * what is wrong (versions that do not exist, packages that do not build),
   * so the assistant can fix it.
   */
  | { state: "failed"; details: string | null; fixable: boolean };

/** Where the dependencies are, from the proposal's code state: `since` is now, when a step starts. */
export function dependencyProgressOf(
  code: ProposalCodeState | null,
  since: number,
): DependencyProgress {
  if (code === null) return { state: "idle" };
  switch (code.state) {
    case "lockfile":
      if (code.computing) return { state: "versions", since };
      if (code.error !== null) {
        return { state: "failed", details: code.error, fixable: true };
      }
      return { state: "idle" };
    case "dependencies-building":
      return { state: "installing", since };
    case "dependencies-failed":
      return { state: "failed", details: code.error, fixable: true };
    case "required":
    case "building":
    case "blocked":
    case "failed":
      return { state: "idle" };
  }
}

/** The title and the line the person reads, at `now`. */
export function dependencyProgressText(
  progress: Exclude<DependencyProgress, { state: "idle" }>,
  now: number,
): { title: string; line: string } {
  switch (progress.state) {
    case "versions":
      return {
        title: "Working out package versions",
        line: `Val Build is resolving which versions to install. ${howLong(TYPICAL_VERSIONS_MS, now - progress.since)}`,
      };
    case "installing":
      return {
        title: "Installing packages",
        line: `Val Build is installing the site's packages and building them for the preview. ${howLong(TYPICAL_INSTALL_MS, now - progress.since)}`,
      };
    case "failed":
      return {
        title: "The packages could not be installed",
        line: progress.fixable
          ? "The versions the change asks for could not be worked out. The assistant can fix the change."
          : "Val Build could not install them.",
      };
  }
}

function howLong(typicalMs: number, elapsedMs: number): string {
  const elapsed = duration(elapsedMs);
  if (elapsedMs <= typicalMs) {
    return `Usually about ${duration(typicalMs)}; ${elapsed} so far.`;
  }
  return `This is taking longer than usual (${elapsed} so far); a first install of new packages can.`;
}

function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const m = `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return rest === 0 ? m : `${m} ${rest} seconds`;
}

/*
 * Where the proposals bar last said the dependencies are: it reads the
 * proposal, and the chat, where the person is looking while they wait,
 * shows it (`DependencyProgressBar`).
 */
let current: DependencyProgress = { state: "idle" };
const listeners = new Set<() => void>();

/** The proposals bar says where they are. The same state twice is not news. */
export function reportDependencyProgress(next: DependencyProgress): void {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const listener of listeners) listener();
}

export function useDependencyProgress(): DependencyProgress {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => current,
  );
}
