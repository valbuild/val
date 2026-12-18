import { useSyncExternalStore } from "react";
import { ProposalsApiError, type ProposalJson } from "./proposalsClient";

/**
 * A proposal that is merged or closed: finished. Nothing more is made in it
 * -- valbuild/home gives its builds back to the platform when it finishes
 * (the `release` step), so what is still made there would be lost or serve
 * something broken -- and the Studio there is read-only and says what
 * happened, with the way on (`FinishedProposalDialog`).
 *
 * Learned two ways, whichever comes first: the proposal as content last
 * answered it (`useProposalsBar`, which re-reads it on focus and every few
 * seconds), and content's typed refusal of a write there (409,
 * `details.code: "proposal-finished"`), which every write path reports here
 * (`reportFinishedRefusal`) so the next action is not tried at all.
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
 * Whether `proposal` is finished, and how. A merge still running is not: it
 * can fail, and the proposal is open again.
 */
export function finishedProposalOf(
  proposal: ProposalJson | null | undefined,
): FinishedProposal | null {
  if (!proposal) return null;
  if (proposal.status === "merged") {
    return {
      status: "merged",
      at: proposal.mergedAt ?? null,
      continuedIn: proposal.continuedIn ?? null,
    };
  }
  if (proposal.status === "closed") {
    return { status: "closed", at: proposal.closedAt ?? null };
  }
  return null;
}

/** `details` of content's refusal, read; null when it is not that refusal. */
export function finishedDetailsOf(details: unknown): FinishedProposal | null {
  if (typeof details !== "object" || details === null) return null;
  if (Reflect.get(details, "code") !== "proposal-finished") return null;
  const status: unknown = Reflect.get(details, "status");
  const at: unknown = Reflect.get(details, "at");
  const when = typeof at === "string" ? at : null;
  if (status === "closed") return { status: "closed", at: when };
  if (status === "merged") {
    const continuedIn: unknown = Reflect.get(details, "continuedIn");
    return {
      status: "merged",
      at: when,
      continuedIn: typeof continuedIn === "string" ? continuedIn : null,
    };
  }
  return null;
}

/**
 * Content's refusal of a write to a finished proposal (409,
 * `details.code: "proposal-finished"`), read; null for any other error --
 * which is not a conflict to retry, but the end of writing there.
 */
export function finishedRefusalOf(error: unknown): FinishedProposal | null {
  if (!(error instanceof ProposalsApiError) || error.status !== 409) {
    return null;
  }
  return finishedDetailsOf(Reflect.get(Object(error.body), "details"));
}

/** The day, as a person reads it: "1 December 2026". */
export function finishedOn(at: string | null): string | null {
  if (at === null) return null;
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

/** What happened, in a sentence: the dialog's, and a refused tool's. */
export function describeFinished(finished: FinishedProposal): string {
  const on = finishedOn(finished.at);
  const when = on === null ? "" : ` on ${on}`;
  return finished.status === "merged"
    ? `This proposal was merged${when}: its changes are on the site. Nothing more can be changed in it.`
    : `This proposal was closed${when}. Nothing more can be changed in it unless it is reopened.`;
}

// ------------------------------------------------------------ this tab's

/**
 * `name` null: the proposal this Studio is at, named by nobody -- a patch
 * save refused by Val's server, which knows the proposal by its address
 * (`reportFinishedAtThisAddress`).
 */
let here: { name: string | null; finished: FinishedProposal } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot() {
  return here;
}

/**
 * Proposal `name` as content last answered it: finished, or (`null`) not --
 * a reopened proposal is writable again.
 */
export function reportFinished(
  name: string,
  finished: FinishedProposal | null,
): void {
  const next = finished === null ? null : { name, finished };
  if (
    here?.name === next?.name &&
    here?.finished.status === next?.finished.status &&
    here?.finished.at === next?.finished.at
  ) {
    return;
  }
  if (finished === null && here !== null && here.name !== name) {
    // A re-read saying open does not clear what a write here was refused for.
    return;
  }
  here = next;
  for (const listener of listeners) listener();
}

/**
 * A write refused because proposal `name` is finished: this tab is told at
 * once, rather than at the next re-read. True when `error` was that refusal.
 */
export function reportFinishedRefusal(name: string, error: unknown): boolean {
  const finished = finishedRefusalOf(error);
  if (finished === null) return false;
  reportFinished(name, finished);
  return true;
}

/**
 * A patch save refused because the proposal this Studio is at is finished
 * (`PatchSync`'s `finished` result): Val's server answers for its address.
 */
export function reportFinishedAtThisAddress(finished: FinishedProposal): void {
  if (here !== null && here.finished.status === finished.status) return;
  here = { name: here?.name ?? null, finished };
  for (const listener of listeners) listener();
}

/** Whether proposal `name` is finished, as this tab knows: for code outside React. */
export function finishedHere(name: string): FinishedProposal | null {
  return here !== null && (here.name === name || here.name === null)
    ? here.finished
    : null;
}

/** The finished proposal this tab is in, if it is: for the shell. */
export function useFinishedProposal(): {
  name: string | null;
  finished: FinishedProposal;
} | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** For tests: forget what this tab heard. */
export function resetFinished(): void {
  here = null;
  for (const listener of listeners) listener();
}
