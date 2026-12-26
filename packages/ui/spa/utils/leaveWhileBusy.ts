/**
 * What an editor component said is under way (`setBusy`), and that leaving
 * the page would stop: an upload runs in the component's own frame, which
 * goes when the page it is on does.
 *
 * Outside React and one per tab, because who asks is not under what is busy:
 * the router before it moves, and the browser before it closes the tab.
 */
const busy = new Map<symbol, string>();

/** Say what is under way, or `null` when it is done. */
export function setLeaveBusy(owner: symbol, what: string | null): void {
  if (what === null) busy.delete(owner);
  else busy.set(owner, what);
}

export function isLeaveBusy(): boolean {
  return busy.size > 0;
}

/** Ask before leaving, if something would be stopped. `true`: go on. */
export function confirmLeave(): boolean {
  if (busy.size === 0) return true;
  return window.confirm(
    `Still going: ${[...busy.values()].join(", ")}. Leaving this page stops it. Leave anyway?`,
  );
}
