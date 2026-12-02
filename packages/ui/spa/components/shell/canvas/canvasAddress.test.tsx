/**
 * @jest-environment jsdom
 */
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  VAL_CANVAS_MESSAGE,
  type ValCanvasPageMessage,
} from "@valbuild/shared/internal";
import { CanvasFrame } from "./CanvasFrame";
import type { CanvasAddress } from "./frameAddress";
import { SitePreview, SitePreviewViewport } from "./SitePreview";

/**
 * The canvas's address bar says where the page really is, and its Back,
 * Forward and reload act on that -- not on where the Studio last asked the
 * page to be.
 */

function frameOf(container: HTMLElement): HTMLIFrameElement {
  const frame = container.querySelector("iframe");
  if (frame === null) throw new Error("the frame did not render");
  return frame;
}

function sayAt(frame: HTMLIFrameElement, path: string) {
  const message: ValCanvasPageMessage = {
    val: VAL_CANVAS_MESSAGE,
    type: "location",
    path,
    scrollX: 0,
    scrollY: 0,
  };
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        data: message,
      }),
    );
  });
}

describe("CanvasFrame: where the page went", () => {
  function Canvas(props: {
    url: string;
    reloadKey?: number;
    onAddress?: (address: CanvasAddress) => void;
  }) {
    return (
      <CanvasFrame
        width={800}
        height={600}
        reloadKey={0}
        isPicking={false}
        highlightedPath={null}
        {...props}
      />
    );
  }

  test("a link followed on the page is reported, and catching up with it does not load it again", () => {
    const onAddress = jest.fn();
    const rendered = render(<Canvas url="/" onAddress={onAddress} />);
    const frame = frameOf(rendered.container);
    sayAt(frame, "/");
    sayAt(frame, "/blog");
    expect(onAddress).toHaveBeenLastCalledWith({
      kind: "site",
      path: "/blog",
      redirected: false,
    });

    // The Studio follows it: the same frame, the same document.
    rendered.rerender(<Canvas url="/blog" onAddress={onAddress} />);
    expect(frameOf(rendered.container)).toBe(frame);
    expect(frame.getAttribute("src")).toBe("/?val_canvas=1");

    // A reload is of where the page is now.
    rendered.rerender(
      <Canvas url="/blog" reloadKey={1} onAddress={onAddress} />,
    );
    expect(frameOf(rendered.container).getAttribute("src")).toBe(
      "/blog?val_canvas=1",
    );
  });

  /**
   * The frame follows its props after a render that still has the last ones:
   * that render must not load the frame at the route it is leaving.
   */
  test("a reload loads the page once, where it is", () => {
    const rendered = render(<Canvas url="/" />);
    const frame = frameOf(rendered.container);
    sayAt(frame, "/");
    sayAt(frame, "/blog");
    rendered.rerender(<Canvas url="/blog" />);

    const mounted = new MutationObserver(() => {});
    mounted.observe(rendered.container, { childList: true, subtree: true });
    rendered.rerender(<Canvas url="/blog" reloadKey={1} />);
    const loadedAt = mounted
      .takeRecords()
      .flatMap((record) => Array.from(record.addedNodes))
      .flatMap((node) =>
        node instanceof HTMLIFrameElement
          ? [node]
          : node instanceof Element
            ? Array.from(node.querySelectorAll("iframe"))
            : [],
      )
      .map((added) => added.getAttribute("src"));
    mounted.disconnect();
    expect(loadedAt).toEqual(["/blog?val_canvas=1"]);
  });

  test("somewhere the page did not go is loaded", () => {
    const rendered = render(<Canvas url="/" />);
    const frame = frameOf(rendered.container);
    sayAt(frame, "/");
    sayAt(frame, "/blog");
    rendered.rerender(<Canvas url="/about" />);
    expect(frameOf(rendered.container).getAttribute("src")).toBe(
      "/about?val_canvas=1",
    );
  });

  /**
   * After a link, the frame's `src` is still the route it was loaded at, so
   * going back to that route changes nothing about the `src` -- and must load
   * the page all the same.
   */
  test("back to the route it was loaded at, after a link, loads it", () => {
    const rendered = render(<Canvas url="/" />);
    const frame = frameOf(rendered.container);
    sayAt(frame, "/");
    sayAt(frame, "/not-val");
    rendered.rerender(<Canvas url="/not-val" />);
    expect(frameOf(rendered.container)).toBe(frame);

    rendered.rerender(<Canvas url="/" />);
    const after = frameOf(rendered.container);
    expect(after).not.toBe(frame);
    expect(after.getAttribute("src")).toBe("/?val_canvas=1");
  });

  test("a page that is somewhere else before it said anything was redirected", () => {
    const onAddress = jest.fn();
    const rendered = render(<Canvas url="/" onAddress={onAddress} />);
    sayAt(frameOf(rendered.container), "/en");
    expect(onAddress).toHaveBeenLastCalledWith({
      kind: "site",
      path: "/en",
      redirected: true,
    });
  });
});

describe("SitePreview: the address bar, Back and Forward", () => {
  beforeAll(() => {
    // jsdom has no layout, and the preview measures itself.
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  /**
   * The preview as the Studio holds it: the route is the caller's, and a
   * route the page went to by itself becomes the route.
   */
  function setup(initial = "/") {
    const onRouteChange = jest.fn();
    const viewport: { current: SitePreviewViewport | null } = {
      current: null,
    };
    function Harness() {
      const [route, setRoute] = useState(initial);
      return (
        <SitePreview
          route={route}
          routes={["/", "/a", "/b"]}
          onRouteChange={(next) => {
            onRouteChange(next);
            setRoute(next);
          }}
          onRouteFollowed={(next) => setRoute(next)}
          renderPage={(given) => {
            viewport.current = given;
            return <div />;
          }}
        />
      );
    }
    render(<Harness />);
    const page = () => {
      if (viewport.current === null) throw new Error("no page rendered");
      return viewport.current;
    };
    const input = () => screen.getByLabelText<HTMLInputElement>("Canvas route");
    const pick = (route: string) => {
      fireEvent.change(input(), { target: { value: route } });
      fireEvent.keyDown(input(), { key: "Enter" });
    };
    const back = () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Back",
      });
    const forward = () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: "Forward",
      });
    const goTo = (address: CanvasAddress) =>
      act(() => page().onAddress(address));
    return { onRouteChange, page, input, pick, back, forward, goTo };
  }

  test("picking the route already shown loads it again", () => {
    const { onRouteChange, page, pick } = setup("/a");
    expect(page().reloadKey).toBe(0);
    pick("/a");
    expect(page().reloadKey).toBe(1);
    expect(onRouteChange).not.toHaveBeenCalled();
  });

  test("Back and Forward step through the routes shown", () => {
    const { onRouteChange, input, pick, back, forward } = setup("/");
    expect(back().disabled).toBe(true);
    pick("/a");
    pick("/b");
    expect(input().value).toBe("/b");

    fireEvent.click(back());
    expect(onRouteChange).toHaveBeenLastCalledWith("/a");
    expect(input().value).toBe("/a");
    expect(forward().disabled).toBe(false);

    fireEvent.click(back());
    expect(input().value).toBe("/");
    expect(back().disabled).toBe(true);

    fireEvent.click(forward());
    fireEvent.click(forward());
    expect(input().value).toBe("/b");
    expect(forward().disabled).toBe(true);
  });

  test("a link followed on the page is in the bar, and Back returns from it", () => {
    const { input, back, goTo } = setup("/");
    goTo({ kind: "site", path: "/not-val", redirected: false });
    expect(input().value).toBe("/not-val");
    fireEvent.click(back());
    expect(input().value).toBe("/");
  });

  test("a redirect is not somewhere Back goes", () => {
    const { input, back, goTo } = setup("/");
    goTo({ kind: "site", path: "/en", redirected: true });
    expect(input().value).toBe("/en");
    expect(back().disabled).toBe(true);
  });

  test("another site is shown in full, and Back loads the page that was left", () => {
    const { page, input, back, forward, goTo } = setup("/a");
    goTo({ kind: "external", href: "https://example.com/about" });
    expect(input().value).toBe("https://example.com/about");
    expect(back().disabled).toBe(false);
    expect(forward().disabled).toBe(true);

    fireEvent.click(back());
    expect(page().reloadKey).toBe(1);
    expect(input().value).toBe("/a");
  });
});
