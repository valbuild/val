import type { ProposalJson } from "./proposalsClient";

/**
 * A proposal that is merged or closed: finished. Nothing more is made in it
 * -- its builds are given back to the platform (valbuild/home, the `release`
 * step) -- so the Studio there is read-only and says what happened and the
 * way on.
 */
export type FinishedProposal =
  | {
      status: "merged";
      /** When the merge landed; null from a content service that does not say. */
      at: string | null;
      /** The proposal what was written during the merge went to, if any. */
      continuedIn: string | null;
    }
  | {
      status: "closed";
      at: string | null;
    };

/**
 * Whether `proposal` is finished, and how. Not written yet: the tests in
 * `finishedProposal.test.ts` say what it must answer.
 */
export function finishedProposalOf(
  proposal: ProposalJson | null | undefined,
): FinishedProposal | null {
  void proposal;
  return null;
}

/**
 * Content's refusal of a write to a finished proposal (409,
 * `details.code: "proposal-finished"`), read; null for any other error. Not
 * written yet.
 */
export function finishedRefusalOf(error: unknown): FinishedProposal | null {
  void error;
  return null;
}
