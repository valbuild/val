import type { ProposalCodeState } from "../components/proposals/types";

/**
 * Code mode builds the proposal by itself once a change has settled
 * (`docs/handoff/code-mode-auto-build-plan.md`): the page check then reads
 * the BUILT page, server and browser both of the change, rather than a quick
 * preview it would have to guess about. This is when; `useProposalsBar`
 * does it, through the Build a press makes.
 */

/** How long the staging has to stay as it is, once the turn has ended. */
export const AUTO_BUILD_QUIET_MS = 1_500;

/**
 * How long, after the quiet time, the Build waits for the quick preview of
 * the same files to answer: Val Build keeps that build, and a Build of the
 * same files takes it (~1.4 s less). A quick preview that does not answer
 * -- no page in the canvas to show it in -- does not hold the Build back.
 */
export const AUTO_BUILD_PREVIEW_WAIT_MS = 10_000;

/** What decides it, as the Studio knows it now. */
export type AutoBuildFacts = {
  /** Code mode is on in this proposal. */
  codeMode: boolean;
  /** The assistant is working on a turn. */
  working: boolean;
  /** Val Build does not build this project (`serverKnownOff("build")`). */
  serverBuildsOff: boolean;
  /** Where the proposal's code is: `null` when the build has what is staged. */
  code: ProposalCodeState | null;
  /** What is staged, or `null` for nothing. */
  stagedInputs: string | null;
  /** How long the staging has been as it is. */
  stagedForMs: number;
  /** The quick preview of these staged files answered (shown, failed or off). */
  previewAnswered: boolean;
  /** The staged files this already built, or asked a lockfile for. */
  tried: string | null;
};

export type AutoBuildNext =
  | { action: "none" }
  /** Ask again in `ms`. */
  | { action: "wait"; ms: number }
  | { action: "build" }
  /** The dependencies changed: the lockfile first, then content builds them. */
  | { action: "lockfile" };

export function autoBuildNext(facts: AutoBuildFacts): AutoBuildNext {
  const { code, stagedInputs } = facts;
  if (!facts.codeMode || facts.working || facts.serverBuildsOff) {
    return { action: "none" };
  }
  if (stagedInputs === null || code === null) return { action: "none" };
  // Once per staged files: a Build that failed is the change's, and the next
  // change is what builds again.
  if (facts.tried === stagedInputs) return { action: "none" };
  const quiet = AUTO_BUILD_QUIET_MS - facts.stagedForMs;
  switch (code.state) {
    case "required": {
      if (quiet > 0) return { action: "wait", ms: quiet };
      const previewLeft =
        AUTO_BUILD_QUIET_MS + AUTO_BUILD_PREVIEW_WAIT_MS - facts.stagedForMs;
      if (!facts.previewAnswered && previewLeft > 0) {
        return { action: "wait", ms: previewLeft };
      }
      return { action: "build" };
    }
    case "lockfile":
      if (code.computing || code.error !== null) return { action: "none" };
      return quiet > 0 ? { action: "wait", ms: quiet } : { action: "lockfile" };
    // Running, failed, waiting on a tab, or on the dependencies: content
    // builds the dependencies by itself, and the proposal is read again
    // while it does, which moves this to `required` once they are built.
    case "building":
    case "failed":
    case "blocked":
    case "dependencies-building":
    case "dependencies-failed":
      return { action: "none" };
  }
}
