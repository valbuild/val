/**
 * "Write checks for this site" (step 7 of the checks plan in valbuild/home):
 * offered once, to a project with no checks. The assistant offers to write
 * checks; it never adds them unasked -- this is the asking.
 */

/** Whether the project has checks: a `*.check.ts`, or `checks` in `val.config`. */
export function projectHasChecks(project: Record<string, string>): boolean {
  for (const [path, text] of Object.entries(project)) {
    if (/\.check\.(ts|tsx|js|mjs)$/.test(path)) return true;
    if (
      /(^|\/)val\.config\.(ts|js|mjs)$/.test(path) &&
      /\bchecks\s*:/.test(text)
    ) {
      return true;
    }
  }
  return false;
}

/** What the offer sends as the person. */
export const WRITE_CHECKS_MESSAGE = [
  "Write checks for this site.",
  "Look at its routes first, and pick the few pages that matter most: the front page, a page of each kind, and any page behind a sign-in. For each, write a short *.check.ts with @valbuild/checks beside the route it checks: open the page, and assert what would be broken if it broke -- the main navigation, the heading, the content that is the page's reason to exist -- by role and visible text, not by classes.",
  "Two or three checks to start with is right. Then run them with run_checks.",
].join("\n\n");

const OFFERED_KEY = "val:write-checks-offered";

/** Whether the offer was taken or put away in this browser: it is made once. */
export function writeChecksOffered(): boolean {
  try {
    return localStorage.getItem(OFFERED_KEY) !== null;
  } catch {
    return false;
  }
}

export function markWriteChecksOffered(): void {
  try {
    localStorage.setItem(OFFERED_KEY, new Date().toISOString());
  } catch {
    // Storage off: it is offered again next time, which is all that is lost.
  }
}
