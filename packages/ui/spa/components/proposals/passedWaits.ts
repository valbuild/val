/**
 * "Publish when checks pass" publishes once per time it was set, whichever
 * tab, or visit, reads that the checks passed. Kept in this browser: a
 * publish that did not go through is not pressed again by a reload.
 */
const KEY = "val:checks-waits-published";
/** Enough for any one person's proposals; the oldest go first. */
const KEPT = 100;

const here = new Set<string>();

/** True the first time for this wait, named by its proposal and when it was set. */
export function takePassedWait(proposal: string, since: string): boolean {
  const id = `${proposal} ${since}`;
  if (here.has(id)) return false;
  here.add(id);
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    const kept = Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
    if (kept.includes(id)) return false;
    localStorage.setItem(KEY, JSON.stringify([...kept, id].slice(-KEPT)));
  } catch {
    // Storage off: once in this tab.
  }
  return true;
}

/** For tests: another visit, with what this browser kept. */
export function forgetPassedWaitsInMemory(): void {
  here.clear();
}
