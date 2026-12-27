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
 * What the person chose that their account has not confirmed: the socket was
 * down, or content does not keep the tour yet. Sent again on every
 * connection until it does -- by the person who chose it, whose id the key
 * ends in: someone else signing in at this address must not have it put on
 * their account. Its own key, not the two above: the Studio's other tour
 * writes `val:tour:completed` too (`tourSteps.ts`), and having taken that
 * one is not something to put on the account.
 */
const UNSENT_KEY = "val:tour:unsent:";
/**
 * Content that does not know the tour's messages says so at once (an
 * id-less `error`); this is for one that says nothing. Short, because the
 * ready-time offer waits on it.
 */
const TIMEOUT_MS = 4_000;

let seen: TourSeen = "unknown";
let requester: TourRequester | null = null;
/** Whether the account has answered: until then every connection asks. */
let answered = false;
let unsent: "completed" | "dismissed" | null = null;
/** Who is signed in; `null` until known, and always locally. */
let person: string | null = null;
/** Moves when someone else signs in: an answer to the last one is not theirs. */
let turn = 0;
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
const RANK: Record<TourSeen, number> = {
  unknown: 0,
  none: 1,
  dismissed: 2,
  completed: 3,
};
function further<T extends TourSeen>(a: T, b: T): T {
  return RANK[b] > RANK[a] ? b : a;
}

function readUnsent(): "completed" | "dismissed" | null {
  if (unsent !== null || person === null) return unsent;
  try {
    const stored = localStorage.getItem(UNSENT_KEY + person);
    return stored === "completed" || stored === "dismissed" ? stored : null;
  } catch {
    return null;
  }
}

function writeUnsent(state: "completed" | "dismissed" | null): void {
  unsent = state;
  // Nobody's yet: held by this page, and kept once it is known whose it is.
  if (person === null) return;
  try {
    if (state === null) localStorage.removeItem(UNSENT_KEY + person);
    else localStorage.setItem(UNSENT_KEY + person, state);
  } catch {
    // Storage off: held for as long as this page is open.
  }
}

/** The account has the tour at `tour`: anything it covers is delivered. */
function accountHas(tour: StoredTour): void {
  answered = true;
  const waiting = readUnsent();
  if (waiting !== null && RANK[fromStored(tour)] >= RANK[waiting]) {
    writeUnsent(null);
  }
  set(further(seen, fromStored(tour)));
}

/**
 * Who is signed in, as the Studio learns it. `null` is not knowing, not
 * signing out, and changes nothing.
 */
export function setTourPerson(id: string | null): void {
  if (id === null || id === person) return;
  const before = person;
  person = id;
  if (before !== null) {
    // Someone else, in the same page: nothing known of the last one holds.
    turn += 1;
    unsent = null;
    answered = false;
    set("unknown");
    // Nor the connection: it was opened as the last one, and content puts
    // what it is told on that account. The next one is this person's; until
    // then a choice waits, and nothing is offered.
    requester = null;
    return;
  }
  if (unsent !== null) writeUnsent(unsent);
  registerTourRequester(requester);
}

/**
 * The socket is up (or down). Up, a choice the account has not confirmed is
 * sent again (the answer says what the account has, as asking does);
 * otherwise the account is asked, until it has answered once. No answer
 * falls back to this browser's storage, and so does not knowing who this is
 * (local development), where a choice could not be kept to be sent.
 */
export function registerTourRequester(impl: TourRequester | null): void {
  requester = impl;
  if (impl === null) return;
  const waiting = readUnsent();
  // Known here at once: the person chose it, whatever the account says.
  if (waiting !== null) set(further(seen, waiting));
  if (waiting === null && answered) return;
  const asked = turn;
  void impl(waiting, TIMEOUT_MS).then((answer) => {
    if (asked !== turn) return;
    if (answer !== null) accountHas(answer.tour);
    if (answer === null || person === null) set(further(seen, fromStorage()));
  });
}

/**
 * The tour was finished, or turned down: here at once, in this browser, and
 * on the person's account -- now if it can be reached, and otherwise on the
 * next connection that can (`UNSENT_KEY`).
 */
export function markTour(state: "completed" | "dismissed"): void {
  set(further(seen, state));
  toStorage(state);
  const waiting = readUnsent();
  writeUnsent(waiting === null ? state : further(waiting, state));
  const asked = turn;
  void requester?.(state, TIMEOUT_MS).then((answer) => {
    if (answer !== null && asked === turn) accountHas(answer.tour);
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
  answered = false;
  unsent = null;
  person = null;
  turn += 1;
  requester = null;
  set(state);
}
