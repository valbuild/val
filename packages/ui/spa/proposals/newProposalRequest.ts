import { useSyncExternalStore } from "react";

/**
 * "Start a proposal" from anywhere: the proposals bar registers how it opens
 * its New proposal dialog, and anything else asks for it here.
 *
 * Module state rather than a context, like `codeMode.ts`: the one who asks
 * (a note above a read-only page) and the one who opens (the bar, in the
 * shell) are far apart, and there is only one bar.
 */
let open: (() => void) | null = null;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

/** Registers the bar's opener; the return unregisters it. */
export function registerNewProposal(opener: () => void): () => void {
  open = opener;
  notify();
  return () => {
    if (open === opener) {
      open = null;
      notify();
    }
  };
}

/** `false` when there is no bar to open it in. */
export function requestNewProposal(): boolean {
  if (open === null) return false;
  open();
  return true;
}

/** Whether "Start a proposal" can be offered: a bar is there to open it. */
export function useCanStartProposal(): boolean {
  return useSyncExternalStore(subscribe, isOpenable, isOpenable);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function isOpenable(): boolean {
  return open !== null;
}
