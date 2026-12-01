import { pageLocationOf } from "@valbuild/shared/internal";

/**
 * Where the canvas's frame really is, as its address bar shows it.
 *
 * Not where the Studio asked it to be: a link on the page, a redirect, a form
 * or the page's own router can each take the frame somewhere else, and an
 * address bar that keeps showing the asked-for route is an address bar that
 * lies.
 *
 * - `site`: a page on this site, Val's or not. `path` is the path, query and
 *   hash, without the canvas's own parameters (`pageLocationOf`).
 *   `redirected` says the frame never showed the page it was asked for: it
 *   was sent on from there before it said anything, which a browser treats as
 *   the same entry rather than a new one, and which nobody chose.
 * - `external`: another site. Its address cannot be read across origins, so
 *   `href` is the link that was followed to get there, and `null` when it was
 *   not a link (a script, a form, a redirect).
 */
export type CanvasAddress =
  | { kind: "site"; path: string; redirected: boolean }
  | { kind: "external"; href: string | null };

/**
 * Where `win` is, read from the Studio.
 *
 * The frame is the Studio's own origin while it is on the site, so its
 * location can simply be read, Val's page or not. Once it leaves, reading
 * throws: that IS the answer, not an error. `null` while there is nothing to
 * say yet (the `about:blank` a frame starts at).
 */
export function readFrameLocation(
  win: Window | null | undefined,
): { kind: "site"; path: string } | { kind: "external" } | null {
  if (!win) return null;
  try {
    const href = win.location.href;
    if (href === "about:blank" || href === "") return null;
    return { kind: "site", path: pageLocationOf(win).path };
  } catch {
    return { kind: "external" };
  }
}

/**
 * The address a click is about to take the frame to, when that is another
 * site; `null` otherwise.
 *
 * Read on the click because it cannot be read afterwards: once the frame has
 * left, its location belongs to another origin. Only a plain, primary click
 * on a link that opens in the same frame: one that opens a new tab, or that
 * a modifier sends there, does not move the frame at all.
 */
export function externalLinkOfClick(
  event: Pick<
    MouseEvent,
    "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target"
  >,
  siteOrigin: string,
): string | null {
  if (event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null;
  }
  const target = event.target;
  // Duck-typed rather than `instanceof Element`: the element belongs to the
  // frame's window, whose `Element` is not this one.
  if (
    target === null ||
    typeof target !== "object" ||
    !("closest" in target) ||
    typeof target.closest !== "function"
  ) {
    return null;
  }
  const anchor: unknown = target.closest("a[href]");
  if (!isAnchorLike(anchor)) return null;
  const opensIn = (anchor.getAttribute("target") ?? "").toLowerCase();
  if (opensIn !== "" && opensIn !== "_self") return null;
  let url: URL;
  try {
    url = new URL(anchor.href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.origin === siteOrigin) return null;
  return url.toString();
}

function isAnchorLike(
  value: unknown,
): value is { href: string; getAttribute(name: string): string | null } {
  return (
    value !== null &&
    typeof value === "object" &&
    "href" in value &&
    typeof value.href === "string" &&
    "getAttribute" in value &&
    typeof value.getAttribute === "function"
  );
}
