/**
 * @jest-environment jsdom
 */
import { useRef } from "react";
import { act, render } from "@testing-library/react";
import { useFrameAddress } from "./useFrameAddress";
import { readFrameLocation } from "./frameAddress";
import type { CanvasAddress } from "./frameAddress";

/*
 * Where the frame is, as the browser answers it. jsdom cannot put a frame on
 * another origin, so this one read is in the test's hands; everything the
 * hook does with the answer is the hook's own.
 */
jest.mock("./frameAddress", () => {
  const actual: typeof import("./frameAddress") =
    jest.requireActual("./frameAddress");
  return { ...actual, readFrameLocation: jest.fn(actual.readFrameLocation) };
});
const readLocation = jest.mocked(readFrameLocation);

/**
 * The click listener goes on the frame's own document, which the Studio does
 * not own: it is taken off again when the frame is loaded anew, and when the
 * canvas goes, rather than left for the document to take with it.
 */
describe("useFrameAddress's click listener", () => {
  function Frame({ frameKey }: { frameKey: string }) {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const { onFrameLoad } = useFrameAddress({
      frameRef,
      frameKey,
      askedPath: "/",
    });
    return <iframe ref={frameRef} title="page" onLoad={onFrameLoad} />;
  }

  function listenerSignals(frame: HTMLIFrameElement) {
    const document = frame.contentWindow?.document;
    if (!document) throw new Error("the frame has no document");
    const signals: AbortSignal[] = [];
    const add = document.addEventListener.bind(document);
    jest
      .spyOn(document, "addEventListener")
      .mockImplementation((type, listener, options) => {
        if (
          type === "click" &&
          typeof options === "object" &&
          options.signal !== undefined
        ) {
          signals.push(options.signal);
        }
        add(type, listener, options);
      });
    return signals;
  }

  test("is removed when the frame is loaded again", () => {
    const rendered = render(<Frame frameKey="a" />);
    const frame = rendered.container.querySelector("iframe");
    if (frame === null) throw new Error("no frame");
    const signals = listenerSignals(frame);
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    rendered.rerender(<Frame frameKey="b" />);
    expect(signals[0].aborted).toBe(true);
  });

  test("is removed when the canvas goes", () => {
    const rendered = render(<Frame frameKey="a" />);
    const frame = rendered.container.querySelector("iframe");
    if (frame === null) throw new Error("no frame");
    const signals = listenerSignals(frame);
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    rendered.unmount();
    expect(signals[0].aborted).toBe(true);
  });
});

/**
 * The frame keeps the page a link was clicked on until the other site
 * answers, which can take a while: a look in between still reads that page,
 * and must not forget where the link was going.
 */
describe("useFrameAddress and a link to another site", () => {
  afterEach(() => {
    readLocation.mockReset();
    readLocation.mockImplementation(
      jest.requireActual<typeof import("./frameAddress")>("./frameAddress")
        .readFrameLocation,
    );
  });

  function Frame({ onAddress }: { onAddress: (a: CanvasAddress) => void }) {
    const frameRef = useRef<HTMLIFrameElement>(null);
    const { onFrameLoad } = useFrameAddress({
      frameRef,
      frameKey: "a",
      askedPath: "/blogs/blog1",
      onAddress,
    });
    return <iframe ref={frameRef} title="page" onLoad={onFrameLoad} />;
  }

  test("is still known when the frame gets there slowly", () => {
    const onAddress = jest.fn();
    const rendered = render(<Frame onAddress={onAddress} />);
    const frame = rendered.container.querySelector("iframe");
    const document = frame?.contentWindow?.document;
    if (!frame || !document) throw new Error("no frame");

    readLocation.mockReturnValue({ kind: "site", path: "/blogs/blog1" });
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });

    const link = document.createElement("a");
    link.href = "https://example.com/about?from=val";
    document.body.appendChild(link);
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));

    // Still on the page the link was clicked on: the other site has not
    // answered yet.
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });
    readLocation.mockReturnValue({ kind: "external" });
    act(() => {
      frame.dispatchEvent(new Event("load"));
    });

    expect(onAddress).toHaveBeenLastCalledWith({
      kind: "external",
      href: "https://example.com/about?from=val",
    });
  });
});
