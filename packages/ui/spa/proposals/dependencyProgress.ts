import { useSyncExternalStore } from "react";
import type { ProposalCodeState } from "../components/proposals/types";
import type { ProposalPreparation } from "./proposalsClient";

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

/**
 * Val Build's account of the install while it runs, from the proposal's
 * preparation (`installDetailOf`): what is known, and nothing more.
 */
export type InstallDetail = {
  /** Jobs ahead of this one, while it waits for a builder. */
  queued?: number;
  packages?: { done: number; expected: number };
  /** What the install downloaded: packages the store did not have. */
  downloaded?: { packages: number; bytes: number };
  /** The layer builder's own stage, once it says one. */
  builder?: { label: string; index: number; of: number };
  /** How long pnpm has run, and how long it usually takes here. */
  pnpm?: { elapsedMs: number; typicalMs: number };
};

export type DependencyProgress =
  | { state: "idle" }
  | { state: "versions"; since: number }
  | { state: "installing"; since: number; adept?: InstallDetail }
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
    case "installing": {
      const adept = progress.adept;
      const elapsed = now - progress.since;
      if (adept?.queued !== undefined && adept.queued > 0) {
        return {
          title: "Waiting for a builder",
          line: `Val Build is installing packages for other changes first: ${adept.queued} ${adept.queued === 1 ? "job" : "jobs"} ahead of this one.`,
        };
      }
      if (adept?.builder !== undefined) {
        const { label, index, of } = adept.builder;
        return {
          title: "Building the dependencies",
          line: `${label} (step ${index} of ${of}). ${howLong(TYPICAL_INSTALL_MS, elapsed)}`,
        };
      }
      if (adept?.packages !== undefined) {
        const { done, expected } = adept.packages;
        const downloaded =
          adept.downloaded !== undefined
            ? `, ${adept.downloaded.packages} new (${megabytes(adept.downloaded.bytes)} downloaded)`
            : "";
        return {
          title: "Installing packages",
          line: `${done} of ${expected} packages${downloaded}. ${howLong(
            adept.pnpm?.typicalMs ?? TYPICAL_INSTALL_MS,
            adept.pnpm?.elapsedMs ?? elapsed,
          )}`,
        };
      }
      return {
        title: "Installing packages",
        line: `Val Build is installing the site's packages and building them for the preview. ${howLong(TYPICAL_INSTALL_MS, elapsed)}`,
      };
    }
    case "failed":
      return {
        title: "The packages could not be installed",
        line: progress.fixable
          ? "The versions the change asks for could not be worked out. The assistant can fix the change."
          : "Val Build could not install them.",
      };
  }
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** What the proposal's preparation says of the install, or `null` when nothing. */
export function installDetailOf(
  preparation: ProposalPreparation,
): InstallDetail | null {
  const adept = preparation.adept;
  if (adept === null) return null;
  const detail: InstallDetail = {
    ...(adept.queued !== null && adept.queued !== undefined
      ? { queued: adept.queued }
      : {}),
    ...(adept.packages ? { packages: adept.packages } : {}),
    ...(adept.downloaded ? { downloaded: adept.downloaded } : {}),
    ...(adept.builder ? { builder: adept.builder } : {}),
    ...(adept.pnpm ? { pnpm: adept.pnpm } : {}),
  };
  return detail;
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
