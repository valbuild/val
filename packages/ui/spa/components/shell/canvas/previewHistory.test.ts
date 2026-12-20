import {
  canGoBack,
  canGoForward,
  MAX_PREVIEW_HISTORY,
  moveHistory,
  PreviewHistory,
  startHistory,
} from "./previewHistory";

function visit(routes: string[]): PreviewHistory {
  let history = startHistory(routes[0]);
  for (const route of routes.slice(1)) {
    history = moveHistory(history, route, { type: "push" });
  }
  return history;
}

describe("the preview's history", () => {
  test("starts with nowhere to go", () => {
    const history = startHistory("/");
    expect(canGoBack(history)).toBe(false);
    expect(canGoForward(history)).toBe(false);
  });

  test("Back and Forward step through the routes shown, in order", () => {
    let history = visit(["/", "/a", "/b"]);
    expect(history).toEqual({ entries: ["/", "/a", "/b"], index: 2 });

    history = moveHistory(history, "/a", { type: "traverse", index: 1 });
    expect(history.index).toBe(1);
    expect(canGoBack(history)).toBe(true);
    expect(canGoForward(history)).toBe(true);

    history = moveHistory(history, "/b", { type: "traverse", index: 2 });
    expect(history).toEqual({ entries: ["/", "/a", "/b"], index: 2 });
  });

  test("somewhere new drops whatever was ahead, as in a browser", () => {
    let history = visit(["/", "/a", "/b"]);
    history = moveHistory(history, "/", { type: "traverse", index: 0 });
    history = moveHistory(history, "/c", { type: "push" });
    expect(history).toEqual({ entries: ["/", "/c"], index: 1 });
    expect(canGoForward(history)).toBe(false);
  });

  test("the route already shown is not a second entry", () => {
    const history = visit(["/", "/a"]);
    expect(moveHistory(history, "/a", { type: "push" })).toBe(history);
  });

  /**
   * Back to a route that redirects would only redirect again: Back would
   * appear to do nothing, forever.
   */
  test("a redirect replaces the route that was asked for", () => {
    let history = visit(["/blog"]);
    history = moveHistory(history, "/", { type: "push" });
    history = moveHistory(history, "/en", { type: "replace" });
    expect(history).toEqual({ entries: ["/blog", "/en"], index: 1 });
  });

  test("a redirect onto the entry before it leaves one entry, not two", () => {
    let history = visit(["/en", "/blog"]);
    history = moveHistory(history, "/", { type: "push" });
    history = moveHistory(history, "/blog", { type: "replace" });
    expect(history).toEqual({ entries: ["/en", "/blog"], index: 1 });
  });

  test("a traverse that lands somewhere else is somewhere new", () => {
    let history = visit(["/", "/a"]);
    history = moveHistory(history, "/x", { type: "traverse", index: 0 });
    expect(history).toEqual({ entries: ["/", "/a", "/x"], index: 2 });
  });

  test("keeps the most recent routes once it is long", () => {
    const routes = Array.from(
      { length: MAX_PREVIEW_HISTORY + 10 },
      (_, i) => `/${i}`,
    );
    const history = visit(routes);
    expect(history.entries).toHaveLength(MAX_PREVIEW_HISTORY);
    expect(history.entries[history.index]).toBe(routes[routes.length - 1]);
    expect(history.entries[0]).toBe("/10");
  });
});
