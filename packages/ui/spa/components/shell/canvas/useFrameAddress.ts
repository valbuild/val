import { RefObject, useCallback, useEffect, useRef, useState } from "react";
import {
  CanvasAddress,
  externalLinkOfClick,
  readFrameLocation,
} from "./frameAddress";

/**
 * How often the frame's location is looked at.
 *
 * A page with Val's bridge says where it is (`location`), but a page without
 * one -- a route Val does not render, a page on another site -- says nothing,
 * and a client-side router moves without an event the Studio can hear. So it
 * is also read, now and then: one property read, cheap enough to do often.
 */
const LOOK_MS = 400;

/**
 * Follow where the canvas's frame really is, and say so as it moves.
 *
 * `askedPath` is where the Studio last loaded the frame: an address that
 * differs from it before the page has said anything else is a redirect
 * (`CanvasAddress.redirected`), which nobody chose.
 *
 * Returns `observe`, for what the page's bridge reports, `onFrameLoad`, for
 * the frame's own `load`, and `observedPath`: the path the frame is on, or
 * `null` while that is not known -- off the site, or a frame just loaded
 * that has not been read yet.
 */
export function useFrameAddress({
  frameRef,
  frameKey,
  askedPath,
  onAddress,
}: {
  frameRef: RefObject<HTMLIFrameElement | null>;
  /** Changes whenever the Studio puts a new document in the frame. */
  frameKey: string;
  askedPath: string;
  onAddress?: (address: CanvasAddress) => void;
}): {
  observe: (path: string) => void;
  onFrameLoad: () => void;
  observedPath: string | null;
} {
  const [observedPath, setObservedPath] = useState<string | null>(null);
  const onAddressRef = useRef(onAddress);
  onAddressRef.current = onAddress;
  const askedRef = useRef(askedPath);
  askedRef.current = askedPath;
  /** What was last said, so each place is said once. */
  const lastSaid = useRef<string | null>(null);
  /** Whether nothing has been read since the Studio loaded the frame. */
  const fresh = useRef(true);
  /** The other site a link on the page was just followed to. */
  const leavingTo = useRef<string | null>(null);
  /** The documents the click listener is on: one each. */
  const listenedTo = useRef(new WeakSet<Document>());
  /**
   * Takes the click listeners off again: they are on the frame's documents,
   * which this hook does not own, so they are removed rather than left for
   * the documents to take with them.
   */
  const listening = useRef(new AbortController());

  // The Studio loaded the frame: what it said about the last one is gone,
  // and so are the listeners on its documents.
  useEffect(() => {
    fresh.current = true;
    lastSaid.current = null;
    leavingTo.current = null;
    setObservedPath(null);
    return () => {
      listening.current.abort();
      listening.current = new AbortController();
      listenedTo.current = new WeakSet();
    };
  }, [frameKey]);

  const sayAt = useCallback(
    (location: { kind: "site"; path: string } | { kind: "external" }) => {
      const redirected =
        fresh.current && location.kind === "site"
          ? location.path !== askedRef.current
          : false;
      fresh.current = false;
      const address: CanvasAddress =
        location.kind === "site"
          ? { kind: "site", path: location.path, redirected }
          : { kind: "external", href: leavingTo.current };
      if (address.kind === "site") leavingTo.current = null;
      const said =
        address.kind === "site"
          ? `site:${address.path}`
          : `external:${address.href ?? ""}`;
      if (said === lastSaid.current) return;
      lastSaid.current = said;
      setObservedPath(address.kind === "site" ? address.path : null);
      onAddressRef.current?.(address);
    },
    [],
  );

  const look = useCallback(() => {
    const frame = frameRef.current;
    const win = frame?.contentWindow;
    // A link to another site has to be heard on the click: once the frame
    // is there, where it went cannot be read. The page is the Studio's own
    // origin, so the listener can be put on it directly, Val's page or not.
    try {
      const document = win?.document;
      if (document && !listenedTo.current.has(document)) {
        listenedTo.current.add(document);
        document.addEventListener(
          "click",
          (event) => {
            const href = externalLinkOfClick(event, window.origin);
            if (href !== null) leavingTo.current = href;
          },
          { capture: true, signal: listening.current.signal },
        );
      }
    } catch {
      // Another origin already: nothing to listen to.
    }
    const location = readFrameLocation(win);
    if (location !== null) sayAt(location);
  }, [frameRef, sayAt]);

  useEffect(() => {
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [look]);

  const observe = useCallback(
    (path: string) => sayAt({ kind: "site", path }),
    [sayAt],
  );

  return { observe, onFrameLoad: look, observedPath };
}
