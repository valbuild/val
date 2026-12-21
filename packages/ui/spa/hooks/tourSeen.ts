import { useSyncExternalStore } from "react";
import type { StoredTour } from "./conversationThread";

/**
 * Whether the person has finished or turned down the editing tour
 * (`components/shell/editingTour.ts`): kept on their account by content,
 * so it holds across sites and devices.
 *
 * A browser's own storage is not enough for that: the Studio of a new
 * site's proposal runs at `<proposal>--<id>.valstart.dev`, a different
 * origin from the site's Studio and from every other proposal's, and
 * `localStorage` is per origin. It is still the fallback, for content that
 * does not keep the tour (`ai_get_tour` refused or unanswered), where it holds for
 * this browser at this address.
 *
 * Whether the tour is offered at all is the project's (`studio.tour`).
 */

/**
 * `unknown` until content has answered or not; `none` for never finished
 * or turned down.
 */
export type TourSeen = "unknown" | "none" | "completed" | "dismissed";

/** What the socket can do for this: see `useAIWebSocket`. */
export type TourRequester = (
  state: "completed" | "dismissed" | null,
  timeoutMs: number,
) => Promise<{ tour: StoredTour } | null>;

const COMPLETED_KEY = "val:tour:completed";
const DISMISSED_KEY = "val:tour:dismissed";
/**
 * Content that does not know the tour's messages says so at once (an
 * id-less `error`); this is for one that says nothing. Short, because the
 * ready-time offer waits on it.
 */
const TIMEOUT_MS = 4_000;

let seen: TourSeen = "unknown";
let requester: TourRequester | null = null;
let asked = false;
const listeners = new Set<() => void>();

function set(next: TourSeen): void {
  if (next === seen) return;
  seen = next;
  for (const listener of listeners) listener();
}

function fromStorage(): TourSeen {
  try {
    if (localStorage.getItem(COMPLETED_KEY) === "true") return "completed";
    if (localStorage.getItem(DISMISSED_KEY) === "true") return "dismissed";
  } catch {
    // Storage off: nothing remembered here.
  }
  return "none";
}

function toStorage(state: "completed" | "dismissed"): void {
  try {
    localStorage.setItem(
      state === "completed" ? COMPLETED_KEY : DISMISSED_KEY,
      "true",
    );
  } catch {
    // Storage off: content's copy, if any, is the one that holds.
  }
}

function fromStored(tour: StoredTour): TourSeen {
  return tour === null ? "none" : tour.state;
}

/** Forward only: none, then dismissed, then completed. */
function further(a: TourSeen, b: TourSeen): TourSeen {
  const rank = { unknown: 0, none: 1, dismissed: 2, completed: 3 } as const;
  return rank[b] > rank[a] ? b : a;
}

/**
 * The socket is up (or down): asks content once what it keeps, and falls
 * back to this browser's storage when it does not answer.
 */
export function registerTourRequester(impl: TourRequester | null): void {
  requester = impl;
  if (impl === null || asked) return;
  asked = true;
  void impl(null, TIMEOUT_MS).then((answer) => {
    set(
      further(seen, answer === null ? fromStorage() : fromStored(answer.tour)),
    );
  });
}

/**
 * The tour was finished, or turned down: here at once, in this browser, and
 * on the person's account.
 */
export function markTour(state: "completed" | "dismissed"): void {
  set(further(seen, state));
  toStorage(state);
  void requester?.(state, TIMEOUT_MS).then((answer) => {
    if (answer !== null) set(further(seen, fromStored(answer.tour)));
  });
}

/** What is known now, for code outside React. */
export function tourSeenNow(): TourSeen {
  return seen;
}

/** Whether the tour may be offered: known, and neither done nor declined. */
export function mayOfferTour(state: TourSeen): boolean {
  return state === "none";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useTourSeen(): TourSeen {
  return useSyncExternalStore(subscribe, tourSeenNow, tourSeenNow);
}

/** For tests and stories. */
export function resetTourSeen(state: TourSeen = "unknown"): void {
  asked = false;
  requester = null;
  set(state);
}
