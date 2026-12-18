/**
 * The preview's own Back and Forward: the routes it has shown, in order.
 *
 * Kept here rather than handed to the browser, because the browser's history
 * is one list for the whole tab: the frame's navigations and the Studio's own
 * are interleaved in it, so `history.back()` from the preview could just as
 * well take the Studio somewhere. And the canvas loads a route by giving its
 * frame a new document, which the browser does not record as the frame going
 * anywhere at all.
 *
 * Only routes on the site. Another site a link went to is shown in the
 * address bar but is not an entry: the canvas cannot load it again itself,
 * so there is nothing for Forward to take it back to.
 */
export type PreviewHistory = {
  readonly entries: readonly string[];
  readonly index: number;
};

/**
 * How the preview came to be on a route.
 *
 * - `push`: somewhere new -- a link on the page, a route picked or typed.
 *   Whatever was ahead of it is gone, as in a browser.
 * - `replace`: a redirect. The route that was asked for was never shown,
 *   so Back must not lead to it: it would only redirect again.
 * - `traverse`: Back or Forward, to the entry at `index`.
 */
export type HistoryMove =
  | { type: "push" }
  | { type: "replace" }
  | { type: "traverse"; index: number };

/** More than anyone goes back through; enough that nobody notices the end. */
export const MAX_PREVIEW_HISTORY = 50;

export function startHistory(route: string): PreviewHistory {
  return { entries: [route], index: 0 };
}

export function moveHistory(
  history: PreviewHistory,
  route: string,
  move: HistoryMove,
): PreviewHistory {
  if (move.type === "traverse") {
    // Only to the entry it was asked for: anything else is somewhere new.
    if (history.entries[move.index] === route) {
      return { entries: history.entries, index: move.index };
    }
    return moveHistory(history, route, { type: "push" });
  }
  if (history.entries[history.index] === route) return history;
  if (move.type === "replace") {
    const entries = history.entries.slice();
    entries[history.index] = route;
    return collapse({ entries, index: history.index });
  }
  const entries = history.entries.slice(0, history.index + 1).concat(route);
  const dropped = Math.max(0, entries.length - MAX_PREVIEW_HISTORY);
  return {
    entries: entries.slice(dropped),
    index: entries.length - 1 - dropped,
  };
}

export function canGoBack(history: PreviewHistory): boolean {
  return history.index > 0;
}

export function canGoForward(history: PreviewHistory): boolean {
  return history.index < history.entries.length - 1;
}

/**
 * The same route twice in a row is one entry: a redirect can land where the
 * entry before already is, and Back would then appear to do nothing.
 */
function collapse(history: PreviewHistory): PreviewHistory {
  const entries: string[] = [];
  let index = 0;
  history.entries.forEach((entry, at) => {
    if (entries[entries.length - 1] !== entry) entries.push(entry);
    if (at === history.index) index = entries.length - 1;
  });
  return { entries, index };
}
